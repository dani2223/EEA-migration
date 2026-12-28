"use client";

import { useEffect, useMemo, useState } from "react";
import { ComposableMap, Geographies, Geography, ZoomableGroup } from "react-simple-maps";
import {
  ANTARCTICA_ID,
  NONE_COLOR,
  RUSSIA_COLOR,
  RUSSIA_ID,
  buildIndex,
  entryForGeo,
  ruName,
  type Index,
  type VisaData,
  type VisaEntry,
} from "@/lib/data";

const LEGEND: { color: string; label: string }[] = [
  { color: "#22c55e", label: "Безвиз, электронная виза или виза по прибытии" },
  { color: "#15803d", label: "Особые льготы на пребывание" },
  { color: "#facc15", label: "Виза через посольство, есть особые ограничения или стандартная практика" },
  { color: "#ef4444", label: "Виза нужна, есть ужесточения" },
  { color: "#991b1b", label: "Въезд запрещён или виза недоступна" },
  { color: NONE_COLOR, label: "Нет надёжных данных" },
  { color: RUSSIA_COLOR, label: "Гражданство" },
];

const CAPTION = "Карта показывает визовые правила, а не позицию по границам.";

interface Selected {
  name: string;
  entry: VisaEntry | null;
  isRussia: boolean;
}

function colorOf(entry: VisaEntry | null): string {
  return entry ? entry.color : NONE_COLOR;
}

export default function VisaMap() {
  const [data, setData] = useState<VisaData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Selected | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    fetch("data/visa.json")
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json() as Promise<VisaData>;
      })
      .then(setData)
      .catch(() => setError("Не удалось загрузить данные о визах"));
  }, []);

  const idx: Index | null = useMemo(() => (data ? buildIndex(data) : null), [data]);

  const matches = useMemo(() => {
    if (!idx || query.trim().length < 2) return [];
    const q = query.trim().toLowerCase();
    return idx.all
      .filter((e) => e.country.toLowerCase().includes(q) || ruName(e).toLowerCase().includes(q))
      .slice(0, 8);
  }, [idx, query]);

  if (error) return <div className="status">{error}</div>;
  if (!idx) return <div className="status">Загрузка карты…</div>;

  const pick = (e: VisaEntry) => {
    setSelected({ name: ruName(e), entry: e, isRussia: false });
    setQuery("");
  };

  return (
    <div className="app">
      <header className="top">
        <div>
          <h1>Карта виз</h1>
          <p className="sub">
            Гражданство: Россия · туризм, въездные визы · данные на{" "}
            {data ? data._meta.retrieved_at.split("-").reverse().join(".") : ""}
          </p>
        </div>
        <div className="search">
          <input
            type="search"
            placeholder="Страна или территория"
            value={query}
            onChange={(ev) => setQuery(ev.target.value)}
            aria-label="Поиск страны"
          />
          {matches.length > 0 && (
            <ul className="results">
              {matches.map((e) => (
                <li key={`${e.country}-${e.iso_numeric}`}>
                  <button type="button" onClick={() => pick(e)}>
                    <span className="dot" style={{ background: e.color }} />
                    {ruName(e)}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </header>

      <main className="layout">
        <section className="mapWrap" aria-label="Интерактивная карта">
          <ComposableMap projection="geoNaturalEarth1" projectionConfig={{ scale: 165 }} className="map">
            <ZoomableGroup maxZoom={8}>
              <Geographies geography="data/geo/countries-50m.json">
                {({ geographies }) =>
                  geographies
                    .filter((geo) => String(geo.id) !== ANTARCTICA_ID)
                    .map((geo) => {
                      const id = geo.id != null ? String(geo.id) : null;
                      const name = geo.properties?.name ?? "";
                      const isRussia = id === RUSSIA_ID;
                      const entry = isRussia ? null : entryForGeo(geo, idx);
                      const fill = isRussia ? RUSSIA_COLOR : colorOf(entry);
                      return (
                        <Geography
                          key={geo.rsmKey}
                          geography={geo}
                          fill={fill}
                          className="country"
                          onClick={() =>
                            setSelected({
                              name: entry ? ruName(entry) : name,
                              entry,
                              isRussia,
                            })
                          }
                          onMouseEnter={() => setHovered(entry ? ruName(entry) : name)}
                          onMouseLeave={() => setHovered(null)}
                        />
                      );
                    })
                }
              </Geographies>

              <Geographies geography="data/geo/de-facto-osm.geojson">
                {({ geographies }) =>
                  geographies.map((geo) => {
                    const name = geo.properties?.name ?? "";
                    const entry = idx.all.find((e) => e.country === name) ?? null;
                    return (
                      <Geography
                        key={geo.rsmKey}
                        geography={geo}
                        fill={colorOf(entry)}
                        stroke="#1f2937"
                        strokeWidth={0.6}
                        className="country de-facto"
                        onClick={() => setSelected({ name: entry ? ruName(entry) : name, entry, isRussia: false })}
                        onMouseEnter={() => setHovered(entry ? ruName(entry) : name)}
                        onMouseLeave={() => setHovered(null)}
                      />
                    );
                  })
                }
              </Geographies>
            </ZoomableGroup>
          </ComposableMap>

          <div className="hover" aria-live="polite">
            {hovered ?? "Нажмите на страну"}
          </div>

          <ul className="legend">
            {LEGEND.map((l) => (
              <li key={l.label}>
                <span className="swatch" style={{ background: l.color }} />
                {l.label}
              </li>
            ))}
          </ul>
          <p className="caption">{CAPTION}</p>
        </section>

        <aside className="card" aria-live="polite">
          {!selected && (
            <p className="hint">Выберите страну на карте или через поиск. Цвет показывает, насколько легко получить въезд.</p>
          )}
          {selected && <CountryCard sel={selected} />}
        </aside>
      </main>

      <footer className="foot">
        <p>{CAPTION} Перед поездкой проверяйте актуальность в официальных источниках.</p>
        <p>
          Визовые правила: <a href="https://en.wikipedia.org/wiki/Visa_requirements_for_Russian_citizens">Википедия</a>{" "}
          (CC BY-SA 4.0). Контуры стран: world-atlas (ISC), Natural Earth.
        </p>
      </footer>
    </div>
  );
}

function CountryCard({ sel }: { sel: Selected }) {
  if (sel.isRussia) {
    return (
      <article>
        <h2>{sel.name}</h2>
        <p>Это страна вашего гражданства: визовые требования к ней не применяются.</p>
      </article>
    );
  }
  const e = sel.entry;
  if (!e) {
    return (
      <article>
        <h2>{sel.name}</h2>
        <span className="badge" style={{ background: NONE_COLOR, color: "#1f2937" }}>
          Нет надёжных данных
        </span>
        <p className="muted">В источнике нет визового режима для граждан РФ по этой территории.</p>
      </article>
    );
  }
  const dark = e.category === "visa_consulate" || e.category === "none";
  return (
    <article>
      <h2>{sel.name}</h2>
      <span className="badge" style={{ background: e.color, color: dark ? "#1f2937" : "#fff" }}>
        {e.label}
      </span>
      <dl>
        <dt>Режим по источнику</dt>
        <dd>{e.requirement || "не указано"}</dd>
        <dt>Срок пребывания</dt>
        <dd>{e.stay ?? "не указан в источнике"}</dd>
      </dl>
      {e.perks && e.perks.length > 0 && (
        <section className="perks">
          <h3>Есть льготы для граждан РФ</h3>
          <ul>
            {e.perks.map((p) => (
              <li key={p.text}>
                {p.text}{" "}
                <a href={p.source}>источник</a>
                <span className="muted small"> — {p.status}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {e.explanation && <p className="notes">{e.explanation}</p>}
      <p className="muted small">
        Источник: <a href={e.link}>Википедия, визы для граждан РФ</a>. Дата проверки: {e.checked.split("-").reverse().join(".")}.
        Статус: {e.status}.
      </p>
    </article>
  );
}
