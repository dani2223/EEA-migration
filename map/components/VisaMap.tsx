"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import Ticket from "@/components/Ticket";
import WorldMap, { MAX_ZOOM, WIDTH, viewOf, type Selected, type Shapes, type View } from "@/components/WorldMap";
import { ZONE_COLOR, buildLookup, ruDate, search, type Category, type VisaData, type VisaEntry } from "@/lib/data";

const CHIPS: Category[] = ["free_movement", "visa_free", "visa_consulate", "visa_strict", "refused"];
const HOME: View = { center: [0, 12], zoom: 1 };
const REGIONS: [string, View][] = [
  ["Весь мир", HOME],
  ["Европа", { center: [15, 53], zoom: 5.2 }],
  ["Азия", { center: [92, 30], zoom: 2.3 }],
  ["Африка", { center: [18, 3], zoom: 2.3 }],
  ["Америка", { center: [-85, 15], zoom: 1.8 }],
  ["Карибы", { center: [-70, 18], zoom: 7.7 }],
  ["Океания", { center: [155, -18], zoom: 3 }],
];
// Украина и Крым входят в чёрную зону, своих контуров у них нет
const NO_SHAPE: Record<string, View> = {
  Ukraine: { center: [31.2, 49], zoom: 5 },
  Crimea: { center: [34.2, 45.3], zoom: 8 },
};

export default function VisaMap() {
  const [data, setData] = useState<VisaData | null>(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<Selected>(null);
  const [filter, setFilter] = useState<Category | null>(null);
  const [pin, setPin] = useState<[number, number] | null>(null);
  const [tip, setTip] = useState<{ target: Exclude<Selected, null>; x: number; y: number } | null>(null);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<View>(HOME);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [dark, setDark] = useState(false);
  const shapes = useRef<Shapes>(new Map());
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("data/visa.json")
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json() as Promise<VisaData>;
      })
      .then(setData)
      .catch(() => setFailed(true));
  }, []);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new ResizeObserver(([{ contentRect: r }]) => setSize({ w: r.width, h: r.height }));
    watch.observe(el);
    return () => watch.disconnect();
  }, [data]);

  // Тему до первой отрисовки ставит скрипт в layout.tsx
  useEffect(() => setDark(document.documentElement.dataset.theme === "dark"), []);
  const switchTheme = () => {
    const next = dark ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("theme", next);
    } catch {
      // Хранилище может быть запрещено, тогда тема не запомнится
    }
    setDark(!dark);
  };

  const cats = useMemo(() => {
    if (!data) return null;
    const all = Object.entries(data._meta.categories);
    return Object.fromEntries(
      all.map(([id, c]) => [id, dark ? { ...c, color: c.color_dark, ink: c.ink_dark } : c]),
    ) as VisaData["_meta"]["categories"];
  }, [data, dark]);
  const lookup = useMemo(() => (data ? buildLookup(data.entries) : null), [data]);
  const matches = useMemo(() => (data ? search(data.entries, query) : []), [data, query]);
  const select = useCallback((s: Selected) => {
    setSelected(s);
    setPin(null);
  }, []);
  const hover = useCallback((target: Selected, ev?: MouseEvent) => {
    const r = box.current?.getBoundingClientRect();
    setTip(target && ev && r ? { target, x: ev.clientX - r.left, y: ev.clientY - r.top } : null);
  }, []);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => ev.key === "Escape" && select(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [select]);

  if (failed) return <div className="status">Не удалось загрузить данные о визах</div>;
  if (!data || !lookup || !cats) return <div className="status">Загрузка карты…</div>;

  const find = (e: VisaEntry) => {
    const shape = shapes.current.get(e);
    const point = NO_SHAPE[e.country] ?? (e.point && { center: e.point, zoom: 8 });
    const next = shape ? viewOf(shape) : (point ?? HOME);
    setSelected(e);
    setView(next);
    setPin(point ? next.center : null);
    setFilter(null);
    setQuery("");
  };
  const zoomBy = (k: number) => setView((v) => ({ ...v, zoom: Math.min(MAX_ZOOM, Math.max(1, v.zoom * k)) }));
  const colorOf = (e: VisaEntry) => (e.zone ? ZONE_COLOR : cats[e.category].color);

  return (
    <div className="app">
      <header className="top">
        <div>
          <h1>Вылет с российским паспортом</h1>
          <p className="muted">Туризм. Данные на {ruDate(data._meta.retrieved_at)}</p>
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
            placeholder="Найти страну"
            autoComplete="off"
            value={query}
            onChange={(ev) => setQuery(ev.target.value)}
            aria-label="Поиск страны"
          />
          {query.trim().length >= 2 && (
            <ul className="results">
              {matches.map((e) => (
                <li key={e.country}>
                  <button type="button" className="row" onClick={() => find(e)}>
                    <span className="dot" style={{ background: colorOf(e) }} />
                    {e.name}
                  </button>
                </li>
              ))}
              {matches.length === 0 && (
                <li className="empty">
                  {"россия".startsWith(query.trim().toLowerCase())
                    ? "Это страна вашего гражданства"
                    : "Такой страны не нашлось. Проверьте название."}
                </li>
              )}
            </ul>
          )}
        </form>
        <button type="button" role="switch" aria-checked={dark} className="theme" onClick={switchTheme}>
          <svg aria-hidden width="18" height="18" viewBox="0 0 18 18" fill="currentColor">
            <path d="M7 1.5A7.8 7.8 0 1 0 16.5 11A6.6 6.6 0 0 1 7 1.5Z" />
          </svg>
          <span className="themeText">Тёмная тема</span>
          <span className="track"><span className="knob" /></span>
        </button>
      </header>

      <main className="layout">
        <div className="chips" role="group" aria-label="Показать страны по сложности въезда">
          {CHIPS.map((id) => (
            <button
              key={id}
              type="button"
              className="chip"
              aria-pressed={filter === id}
              onClick={() => setFilter(filter === id ? null : id)}
            >
              <span className="bar" style={{ background: cats[id].color }} />
              <span className="chipText">
                <b>{cats[id].label}</b>
                <small>{cats[id].sub}</small>
              </span>
              <span className="count">{data.entries.filter((e) => e.category === id && !e.zone).length}</span>
            </button>
          ))}
        </div>

        <section className="mapArea" aria-label="Интерактивная карта">
          <a className="skip" href="#after-map">Пропустить карту</a>
          <div className="canvas" ref={box}>
            {size.w > 0 && (
              <WorldMap
                entries={data.entries}
                categories={cats}
                lookup={lookup}
                shapes={shapes.current}
                height={Math.round((WIDTH * size.h) / size.w)}
                pixels={size.w}
                view={view}
                selected={selected}
                filter={filter}
                pin={pin}
                onSelect={select}
                onHover={hover}
                onView={setView}
              />
            )}
            {tip && (
              <div
                className="tip"
                style={{
                  left: Math.min(size.w - 100, Math.max(100, tip.x)),
                  top: tip.y,
                  transform: `translate(-50%, ${tip.y < 80 ? "18px" : "calc(-100% - 14px)"})`,
                }}
              >
                <b>{tip.target === "zone" ? "Россия и Украина" : tip.target.name}</b>
                <span>
                  <span className="dot" style={{ background: tip.target === "zone" ? ZONE_COLOR : colorOf(tip.target) }} />
                  {tip.target === "zone" ? "Зона войны" : cats[tip.target.category].label}
                </span>
              </div>
            )}
          </div>
          <div className="controls" id="after-map">
            <div className="regions" role="group" aria-label="Перейти к части света">
              {REGIONS.map(([name, v]) => (
                <button key={name} type="button" aria-pressed={view === v} onClick={() => setView(v)}>{name}</button>
              ))}
            </div>
            <div className="zoom">
              <button type="button" onClick={() => zoomBy(1.8)} aria-label="Приблизить">+</button>
              <button type="button" onClick={() => zoomBy(1 / 1.8)} aria-label="Отдалить">−</button>
            </div>
          </div>
        </section>

        <Ticket
          selected={selected}
          entries={data.entries}
          category={selected && selected !== "zone" ? cats[selected.category] : null}
          onFind={find}
          onClose={() => select(null)}
        />
      </main>

      <footer>
        <ul className="signs">
          <li><svg aria-hidden width="14" height="14"><circle cx="7" cy="7" r="5" className="sign" /></svg>Маленькая страна</li>
          <li><svg aria-hidden width="14" height="14"><path d="M7 1L13 7L7 13L1 7Z" className="sign" /></svg>Особый статус</li>
          <li>
            <svg aria-hidden width="32" height="14">
              {[5, 16, 27].map((x) => <circle key={x} cx={x} cy="7" r="3.2" className="sign" />)}
            </svg>
            Спорная территория, кольца и просвет вокруг
          </li>
          <li><span className="square" style={{ background: ZONE_COLOR }} />Зона войны, границы не показаны</li>
          <li><span className="square" style={{ background: cats.none.color }} />{cats.none.label}</li>
        </ul>
        <p>
          Цвет показывает правила въезда. Узор ничего не значит, он только отделяет страну от соседей. Правила в основном по
          Википедии, с официальными сайтами почти не сверены, перед поездкой уточняйте в посольстве. Карта показывает
          визовые правила, а не позицию по границам.
        </p>
        <p>
          Визовые правила: <a href="https://en.wikipedia.org/wiki/Visa_requirements_for_Russian_citizens">Википедия</a>{" "}
          (CC BY-SA 4.0), изменено. Контуры стран: world-atlas (ISC), Natural Earth. Границы Абхазии, Южной Осетии и
          Приднестровья: © <a href="https://www.openstreetmap.org/copyright">участники OpenStreetMap</a> (ODbL).
        </p>
      </footer>
    </div>
  );
}
