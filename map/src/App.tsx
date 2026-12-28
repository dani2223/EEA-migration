import { useEffect, useMemo, useState } from "react";
import { ComposableMap, Geographies, Geography, ZoomableGroup } from "react-simple-maps";
import {
  ANTARCTICA_ID,
  CATEGORY,
  NONE_COLOR,
  RUSSIA_COLOR,
  RUSSIA_ID,
  buildIndex,
  colorForEntry,
  entryForGeo,
  ruName,
  type Index,
  type VisaData,
  type VisaEntry,
} from "./data";

const BASE = import.meta.env.BASE_URL;
const SOURCE_URL = "https://en.wikipedia.org/wiki/Visa_requirements_for_Russian_citizens";

interface Selected {
  name: string;
  entry: VisaEntry | null;
  isRussia: boolean;
}

const LEGEND_ORDER = [
  "visa_free",
  "evisa_or_on_arrival",
  "free_movement",
  "visa_required_conditional",
  "visa_required",
  "entry_refused",
] as const;

function selectionFor(name: string, entry: VisaEntry | null, isRussia = false): Selected {
  return { name: entry ? ruName(entry) : name, entry, isRussia };
}

export default function App() {
  const [data, setData] = useState<VisaData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Selected | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    fetch(`${BASE}data/visa.json`)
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
    setSelected(selectionFor(e.country, e));
    setQuery("");
  };

  return (
    <div className="app">
      <header className="top">
        <div>
          <h1>Карта виз</h1>
          <p className="sub">Гражданство: Россия · туризм, обычный паспорт · данные на {data ? data._meta.retrieved_at.split("-").reverse().join(".") : ""}</p>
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
                    <span className="dot" style={{ background: colorForEntry(e) }} />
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
              <Geographies geography={`${BASE}data/geo/countries-50m.json`}>
                {({ geographies }) =>
                  geographies
                    .filter((geo) => String(geo.id) !== ANTARCTICA_ID)
                    .map((geo) => {
                      const id = geo.id != null ? String(geo.id) : null;
                      const name = geo.properties?.name ?? "";
                      const isRussia = id === RUSSIA_ID;
                      const entry = isRussia ? null : entryForGeo(geo, idx);
                      const fill = isRussia ? RUSSIA_COLOR : colorForEntry(entry);
                      return (
                        <Geography
                          key={geo.rsmKey}
                          geography={geo}
                          fill={fill}
                          className="country"
                          onClick={() => setSelected(selectionFor(name, entry, isRussia))}
                          onMouseEnter={() => setHovered(entry ? ruName(entry) : name)}
                          onMouseLeave={() => setHovered(null)}
                        />
                      );
                    })
                }
              </Geographies>

              <Geographies geography={`${BASE}data/geo/de-facto-osm.geojson`}>
                {({ geographies }) =>
                  geographies.map((geo) => {
                    const name = geo.properties?.name ?? "";
                    const entry = idx.byName.get(name) ?? null;
                    return (
                      <Geography
                        key={geo.rsmKey}
                        geography={geo}
                        fill={colorForEntry(entry)}
                        stroke="#1f2937"
                        strokeWidth={0.6}
                        className="country de-facto"
                        onClick={() => setSelected(selectionFor(name, entry))}
                        onMouseEnter={() => setHovered(entry ? ruName(entry) : name)}
                        onMouseLeave={() => setHovered(null)}
                      />
                    );
                  })
                }
              </Geographies>
            </ZoomableGroup>
          </ComposableMap>

          <div className="hover" aria-live="polite">{hovered ?? "Нажмите на страну"}</div>

          <ul className="legend">
            {LEGEND_ORDER.map((c) => (
              <li key={c}>
                <span className="swatch" style={{ background: CATEGORY[c].color }} />
                {CATEGORY[c].label}
              </li>
            ))}
            <li>
              <span className="swatch" style={{ background: NONE_COLOR }} />
              Нет проверенных данных
            </li>
            <li>
              <span className="swatch" style={{ background: RUSSIA_COLOR }} />
              Гражданство
            </li>
          </ul>
        </section>

        <aside className="card" aria-live="polite">
          {!selected && <p className="hint">Выберите страну на карте или через поиск. Цвет показывает, насколько легко получить въезд.</p>}
          {selected && <CountryCard sel={selected} />}
        </aside>
      </main>

      <footer className="foot">
        <p>
          Карта показывает визовые правила, а не позицию по границам. Перед поездкой проверяйте актуальность в официальных источниках.
        </p>
        <p>
          Визовые правила: <a href={SOURCE_URL}>Википедия</a> (CC BY-SA 4.0). Контуры стран: world-atlas (ISC), Natural Earth.
          Границы Абхазии, Южной Осетии и Приднестровья: © OpenStreetMap contributors (ODbL).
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
        <span className="badge" style={{ background: NONE_COLOR, color: "#1f2937" }}>Нет проверенных данных</span>
        <p className="muted">Для этой страны в источнике нет визового режима для граждан РФ.</p>
      </article>
    );
  }
  const cat = CATEGORY[e.category];
  const isTerritory = e.geo_source === "osm-de-facto" || e.group != null;
  return (
    <article>
      <h2>{sel.name}</h2>
      <span className="badge" style={{ background: cat.color, color: e.category === "visa_required_conditional" || e.category === "undefined" ? "#1f2937" : "#fff" }}>
        {cat.label}
      </span>
      <dl>
        <dt>Требование в источнике</dt>
        <dd>{e.requirement || "не указано"}</dd>
        <dt>Срок пребывания</dt>
        <dd>{e.stay ?? "не указан в источнике"}</dd>
        <dt>Программы миграции</dt>
        <dd className="muted">Уточняется по официальным источникам</dd>
      </dl>
      {e.notes && <p className="notes">{e.notes}</p>}
      {isTerritory && <p className="muted">Территория может быть непризнанной или частично признанной. Цвет отражает визовый режим, а не статус границ.</p>}
      <p className="muted small">
        Источник: <a href={SOURCE_URL}>Википедия, визы для граждан РФ</a>, проверено 28.12.2026.
      </p>
    </article>
  );
}
