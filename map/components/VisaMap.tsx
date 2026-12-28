"use client";

import { geoArea, geoBounds, geoCentroid } from "d3-geo";
import type { Feature, Geometry, Polygon } from "geojson";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ComposableMap, Geographies, Geography, Marker, ZoomableGroup } from "react-simple-maps";
import {
  ANTARCTICA_ID,
  RUSSIA_COLOR,
  RUSSIA_ID,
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
const HOME: View = { center: [10, 12], zoom: 1 };
const MAX_ZOOM = 40;
// Контура Тувалу в world-atlas нет
const NO_SHAPE: Record<string, [number, number]> = { "798": [179.2, -8.52] };

const stripes = (color: string) =>
  `repeating-linear-gradient(135deg, ${color} 0 2px, ${DISPUTED_COLOR} 2px 5px)`;

interface View {
  center: [number, number];
  zoom: number;
}
type Selected = VisaEntry | "russia" | null;

// Крупнейший полигон, чтобы Франция не центрировалась по Гвиане
function viewOf(geo: Feature<Geometry>): View {
  let shape: Feature<Geometry> = geo;
  if (geo.geometry.type === "MultiPolygon") {
    const parts = geo.geometry.coordinates.map(
      (coordinates): Feature<Polygon> => ({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates } }),
    );
    shape = parts.reduce((a, b) => (geoArea(b) > geoArea(a) ? b : a));
  }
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
  const shapes = useRef(new Map<VisaEntry, Feature<Geometry>>());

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
    const point = NO_SHAPE[e.iso_numeric ?? ""];
    const next = shape ? viewOf(shape) : point ? { center: point, zoom: 8 } : HOME;
    setSelected(e);
    setView(next);
    setPin(next.zoom >= 8 ? next.center : null);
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
            const isRussia = String(geo.id) === RUSSIA_ID;
            const entry = isRussia ? null : lookup(geo);
            // У Австралии с одним кодом два контура, оставляем больший
            if (entry) {
              const known = shapes.current.get(entry);
              if (!known || geoArea(geo) > geoArea(known)) shapes.current.set(entry, geo);
            }
            const target: Selected = isRussia ? "russia" : entry;
            const name = isRussia ? "Россия" : (entry?.name ?? geo.properties?.name ?? "");
            const active = target !== null && target === selected;
            return (
              <Geography
                key={geo.rsmKey}
                geography={geo}
                fill={isRussia ? RUSSIA_COLOR : entry?.disputed ? "url(#disputed)" : cats[entry?.category ?? "none"].color}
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
                    <span className="swatch" style={{ background: e.disputed ? stripes(cats[e.category].color) : cats[e.category].color }} />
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
                <defs>
                  {/* Делим на масштаб, чтобы полоски не росли при приближении */}
                  <pattern
                    id="disputed"
                    width={5}
                    height={5}
                    patternUnits="userSpaceOnUse"
                    patternTransform={`rotate(45) scale(${1 / view.zoom})`}
                  >
                    <rect width={5} height={5} fill={DISPUTED_COLOR} />
                    <rect width={1.7} height={5} fill={cats.visa_free.color} />
                  </pattern>
                </defs>
                {shapesOf("data/geo/countries-50m.json")}
                {shapesOf("data/geo/de-facto-osm.geojson")}
                {pin && (
                  <Marker coordinates={pin}>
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
              <span className="swatch" style={{ background: stripes(cats.visa_free.color) }} />
              Спорная территория, полоски: режим на деле
            </li>
          </ul>
          <p className="caption">{CAPTION}</p>
        </section>

        <aside className={`card ${selected ? "open" : ""}`} aria-live="polite">
          {selected ? (
            <>
              <button type="button" className="close" onClick={close} aria-label="Закрыть">×</button>
              {selected === "russia" ? (
                <>
                  <h2>Россия</h2>
                  <p>Страна вашего гражданства, виза не нужна.</p>
                </>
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
