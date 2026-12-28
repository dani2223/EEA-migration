"use client";

import { geoArea, geoBounds, geoCentroid, geoNaturalEarth1, geoPath } from "d3-geo";
import type { Feature, Geometry, Polygon } from "geojson";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ComposableMap, Geographies, Geography, Marker, ZoomableGroup } from "react-simple-maps";
import {
  ANTARCTICA_ID,
  ZONE_COLOR,
  ZONE_NAME,
  buildLookup,
  ruDate,
  search,
  type Category,
  type VisaData,
  type VisaEntry,
} from "@/lib/data";

const LEGEND: Category[] = ["free_movement", "visa_free", "visa_consulate", "visa_strict", "refused", "none"];
const CAPTION = "Карта показывает визовые правила, а не позицию по границам.";
const DISPUTED_COLOR = "#cbd5e1";
const HOME: View = { center: [0, 12], zoom: 1 };
const MAX_ZOOM = 40;
// Украина и Крым входят в чёрную зону, своих контуров у них нет
const NO_SHAPE: Record<string, View> = {
  Ukraine: { center: [31.2, 49], zoom: 5 },
  Crimea: { center: [34.2, 45.3], zoom: 8 },
};

interface View {
  center: [number, number];
  zoom: number;
}
type Selected = VisaEntry | "zone" | null;

// Крупнейший полигон, чтобы архипелаг не центрировался посреди моря
function largest(geo: Feature<Geometry>): Feature<Geometry> {
  let shape = geo;
  if (geo.geometry.type === "MultiPolygon") {
    const parts = geo.geometry.coordinates.map(
      (coordinates): Feature<Polygon> => ({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates } }),
    );
    shape = parts.reduce((a, b) => (geoArea(b) > geoArea(a) ? b : a));
  }
  return shape;
}

// Размер контура на карте мира в единицах viewBox
const worldPath = geoPath(geoNaturalEarth1().scale(145));
function sizeOf(shape: Feature<Geometry>): number {
  const [[x0, y0], [x1, y1]] = worldPath.bounds(shape);
  return Math.max(x1 - x0, y1 - y0);
}

function viewOf(geo: Feature<Geometry>): View {
  const shape = largest(geo);
  const [[w, s], [e, n]] = geoBounds(shape);
  const width = e >= w ? e - w : e + 360 - w;
  const span = Math.max(width / 2, n - s, 0.5);
  return { center: geoCentroid(shape) as [number, number], zoom: Math.min(MAX_ZOOM / 2, Math.max(1.5, 50 / span)) };
}

export default function VisaMap() {
  const [data, setData] = useState<VisaData | null>(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<Selected>(null);
  const [pin, setPin] = useState<[number, number] | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<View>(HOME);
  const shapes = useRef(new Map<VisaEntry, Feature<Geometry> & { rsmKey?: string }>());
  const spots = useRef(new Map<VisaEntry, { at: [number, number]; size: number }>());

  useEffect(() => {
    fetch("data/visa.json")
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json() as Promise<VisaData>;
      })
      .then(setData)
      .catch(() => setFailed(true));
  }, []);

  const lookup = useMemo(() => (data ? buildLookup(data.entries) : null), [data]);
  const matches = useMemo(() => (data ? search(data.entries, query) : []), [data, query]);
  const close = useCallback(() => {
    setSelected(null);
    setPin(null);
  }, []);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => ev.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  if (failed) return <div className="status">Не удалось загрузить данные о визах</div>;
  if (!data || !lookup) return <div className="status">Загрузка карты…</div>;

  const cats = data._meta.categories;
  const select = (s: Selected) => {
    setSelected(s);
    setPin(null);
  };
  const find = (e: VisaEntry) => {
    const shape = shapes.current.get(e);
    const point = NO_SHAPE[e.country] ?? (e.point && { center: e.point, zoom: 8 });
    const next = shape ? viewOf(shape) : (point ?? HOME);
    setSelected(e);
    setView(next);
    setPin(point || next.zoom >= 8 ? next.center : null);
    setQuery("");
  };
  const zoomBy = (k: number) =>
    setView((v) => ({ ...v, zoom: Math.min(MAX_ZOOM, Math.max(1, v.zoom * k)) }));

  const shapesOf = (url: string) => (
    <Geographies geography={url}>
      {({ geographies }) =>
        geographies
          .filter((geo) => String(geo.id) !== ANTARCTICA_ID)
          .map((geo) => {
            const isZone = geo.properties?.name === ZONE_NAME;
            const entry = isZone ? null : lookup(geo);
            // У Австралии с одним кодом два контура, оставляем больший
            if (entry) {
              const known = shapes.current.get(entry);
              if (!known || geoArea(geo) > geoArea(known)) shapes.current.set(entry, geo);
            }
            const target: Selected = isZone ? "zone" : entry;
            const name = isZone ? "Россия и Украина" : (entry?.name ?? geo.properties?.name ?? "");
            const active = target !== null && target === selected;
            return (
              <Geography
                key={geo.rsmKey}
                geography={geo}
                fill={isZone ? ZONE_COLOR : cats[entry?.category ?? "none"].color}
                className={active ? "country active" : "country"}
                role="button"
                aria-label={name}
                onClick={() => select(target)}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter" || ev.key === " ") {
                    ev.preventDefault();
                    select(target);
                  }
                }}
                onMouseEnter={() => setHovered(name)}
                onMouseLeave={() => setHovered(null)}
              />
            );
          })
      }
    </Geographies>
  );

  // Мелкие страны на карте мира меньше пикселя, поэтому рисуем точку, пока контур не виден.
  // Территории с особым статусом отмечаем ромбом при любом масштабе.
  const marker = (e: VisaEntry, at: [number, number], size: number) => {
    const seen = size * view.zoom >= 7;
    if (seen && !e.territory_of) return null;
    const r = (e.territory_of ? 3 : 2.5) / view.zoom;
    const props = {
      fill: cats[e.category].color,
      className: `spot ${e === selected ? "active" : ""}`,
      "data-name": e.country,
      onClick: () => select(e),
      onMouseEnter: () => setHovered(e.name),
      onMouseLeave: () => setHovered(null),
    };
    return (
      <Marker key={e.country} coordinates={at}>
        {e.territory_of ? <path d={`M0 ${-r}L${r} 0L0 ${r}L${-r} 0Z`} {...props} /> : <circle r={r} {...props} />}
      </Marker>
    );
  };
  const spotsOf = (url: string) => (
    <Geographies geography={url}>
      {({ geographies }) =>
        geographies.map((geo) => {
          const e = lookup(geo);
          if (!e || shapes.current.get(e)?.rsmKey !== geo.rsmKey) return null;
          let spot = spots.current.get(e);
          if (!spot) {
            const shape = largest(geo);
            spot = { at: geoCentroid(shape) as [number, number], size: sizeOf(shape) };
            spots.current.set(e, spot);
          }
          return marker(e, spot.at, spot.size);
        })
      }
    </Geographies>
  );

  // Две линии: жёлтый пунктир без тёмной подложки не виден на жёлтых странах
  const bordersOf = (url: string) => (
    <Geographies geography={url}>
      {({ geographies }) =>
        geographies
          .filter((geo) => lookup(geo)?.recognition)
          .flatMap((geo) =>
            ["border-base", "border-dash"].map((c) => (
              <Geography
                key={geo.rsmKey + c}
                geography={geo}
                className={`${c} ${view.zoom < 3 ? "far" : ""}`}
                tabIndex={-1}
                aria-hidden
              />
            )),
          )
      }
    </Geographies>
  );

  return (
    <div className="app">
      <header className="top">
        <div>
          <h1>Карта виз</h1>
          <p className="sub">Гражданство: Россия · туризм · данные на {ruDate(data._meta.retrieved_at)}</p>
        </div>
        <form
          className="search"
          onSubmit={(ev) => {
            ev.preventDefault();
            if (matches[0]) find(matches[0]);
          }}
        >
          <input
            type="search"
            placeholder="Страна или территория"
            value={query}
            onChange={(ev) => setQuery(ev.target.value)}
            aria-label="Поиск страны"
          />
          {query.trim().length >= 2 && (
            <ul className="results">
              {matches.map((e) => (
                <li key={e.country}>
                  <button type="button" onClick={() => find(e)}>
                    <span className="swatch" style={{ background: e.zone ? ZONE_COLOR : cats[e.category].color }} />
                    {e.name}
                  </button>
                </li>
              ))}
              {matches.length === 0 && (
                <li className="empty">
                  {"россия".startsWith(query.trim().toLowerCase()) ? "Это страна вашего гражданства" : "Ничего не найдено"}
                </li>
              )}
            </ul>
          )}
        </form>
      </header>

      <p className="warn">
        Правила взяты из Википедии и почти не сверены с официальными сайтами. Перед поездкой уточняйте в посольстве.
      </p>

      <main className="layout">
        <section className="mapWrap" aria-label="Интерактивная карта">
          <div className="canvas">
            <ComposableMap
              projection="geoNaturalEarth1"
              projectionConfig={{ scale: 145, center: [0, 12] }}
              width={800}
              height={400}
              className="map"
            >
              <ZoomableGroup
                center={view.center}
                zoom={view.zoom}
                minZoom={1}
                maxZoom={MAX_ZOOM}
                translateExtent={[
                  [0, 0],
                  [800, 400],
                ]}
                onMoveEnd={(p) => p.coordinates && p.zoom && setView({ center: p.coordinates, zoom: p.zoom })}
              >
                {shapesOf("data/geo/countries-50m.json")}
                {shapesOf("data/geo/de-facto-osm.geojson")}
                {bordersOf("data/geo/countries-50m.json")}
                {bordersOf("data/geo/de-facto-osm.geojson")}
                {spotsOf("data/geo/countries-50m.json")}
                {data.entries.map((e) => e.point && marker(e, e.point, 0))}
                {pin && (
                  <Marker coordinates={pin}>
                    <circle r={14 / view.zoom} className="pin halo" />
                    <circle r={14 / view.zoom} className="pin" />
                  </Marker>
                )}
              </ZoomableGroup>
            </ComposableMap>
            <div className="hover">{hovered ?? "Нажмите на страну"}</div>
            <div className="zoom">
              <button type="button" onClick={() => zoomBy(1.8)} aria-label="Приблизить">+</button>
              <button type="button" onClick={() => zoomBy(1 / 1.8)} aria-label="Отдалить">−</button>
              <button type="button" onClick={() => setView(HOME)} aria-label="Показать весь мир">⤢</button>
            </div>
          </div>

          <ul className="legend">
            {LEGEND.map((c) => (
              <li key={c}>
                <span className="swatch" style={{ background: cats[c].color }} />
                {cats[c].label}
              </li>
            ))}
            <li>
              <span className="swatch" style={{ background: ZONE_COLOR }} />
              Россия и Украина: зона войны, границы не показаны
            </li>
            <li>
              <svg className="dash" viewBox="0 0 22 12" aria-hidden>
                <path d="M1 6h20" className="border-base" />
                <path d="M1 6h20" className="border-dash" />
              </svg>
              Непризнанные и частично признанные государства
            </li>
            <li>
              <svg className="dash" viewBox="0 0 22 12" aria-hidden>
                <path d="M11 1L16 6L11 11L6 6Z" className="spot" fill="#fff" />
              </svg>
              Территория с особым статусом, цвет по её визовым правилам
            </li>
            <li>
              <svg className="dash" viewBox="0 0 22 12" aria-hidden>
                <circle cx="11" cy="6" r="4" className="spot" fill="#fff" />
              </svg>
              Маленькая страна, при приближении виден контур
            </li>
          </ul>
          <p className="caption">{CAPTION}</p>
        </section>

        <aside className={`card ${selected ? "open" : ""}`} aria-live="polite">
          {selected ? (
            <>
              <button type="button" className="close" onClick={close} aria-label="Закрыть">×</button>
              {selected === "zone" ? (
                <article>
                  <h2>Россия и Украина</h2>
                  <span className="badge" style={{ background: ZONE_COLOR, color: "#fff" }}>
                    Зона войны, границы не показаны
                  </span>
                  <p>Россия: страна вашего гражданства, виза не нужна.</p>
                  {data.entries
                    .filter((e) => e.zone)
                    .map((e) => (
                      <p key={e.country}>
                        <button type="button" className="link" onClick={() => find(e)}>{e.name}</button>: {e.requirement[0].toLowerCase() + e.requirement.slice(1)}
                      </p>
                    ))}
                </article>
              ) : (
                <CountryCard entry={selected} category={cats[selected.category]} />
              )}
            </>
          ) : (
            <p className="hint">Выберите страну на карте или через поиск.</p>
          )}
        </aside>
      </main>

      <footer className="foot">
        <p>
          Визовые правила: <a href="https://en.wikipedia.org/wiki/Visa_requirements_for_Russian_citizens">Википедия</a>{" "}
          (CC BY-SA 4.0), изменено. Контуры стран: world-atlas (ISC), Natural Earth. Границы Абхазии, Южной Осетии и
          Приднестровья: © <a href="https://www.openstreetmap.org/copyright">участники OpenStreetMap</a> (ODbL).
        </p>
      </footer>
    </div>
  );
}

function CountryCard({ entry: e, category }: { entry: VisaEntry; category: { color: string; label: string } }) {
  const dark = ["visa_consulate", "visa_free", "none"].includes(e.category);
  return (
    <article>
      <h2>{e.name}</h2>
      {e.disputed ? (
        <span className="badge" style={{ background: DISPUTED_COLOR, color: "#111827" }}>
          Спорная территория
        </span>
      ) : (
        <span className="badge" style={{ background: category.color, color: dark ? "#111827" : "#fff" }}>
          {category.label}
        </span>
      )}
      {e.recognition && (
        <p className="recognition">
          {e.recognition === "none" ? "Непризнанное государство" : "Частично признанное государство"}
        </p>
      )}
      {e.territory_of && <p className="special">Территория с особым статусом: {e.territory_of}</p>}
      {e.tourist_visa && (
        <p className={`tourist ${e.tourist_visa}`}>
          {e.tourist_visa === "issued"
            ? "Туристические визы россиянам выдают"
            : "Туристические визы россиянам в России не выдают"}
        </p>
      )}
      <dl>
        <dt>Режим</dt>
        <dd>{e.requirement}</dd>
        {e.stay && (
          <>
            <dt>Срок пребывания</dt>
            <dd>{e.stay}</dd>
          </>
        )}
      </dl>
      {e.perks && (
        <section className="perks">
          <h3>Есть льготы для россиян</h3>
          <ul>
            {e.perks.map((p) => (
              <li key={p.text}>
                {p.text} <a href={p.source}>Источник</a>
                <span className="muted small"> ({p.status})</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {e.explanation && <p className="notes">{e.explanation}</p>}
      <p className="muted small">
        Источники:{" "}
        {e.sources.map((s, i) => (
          <span key={s.url}>
            {i > 0 && ", "}
            <a href={s.url}>{s.title}</a>
          </span>
        ))}
        . {e.status}. Дата проверки: {ruDate(e.checked)}.
      </p>
    </article>
  );
}
