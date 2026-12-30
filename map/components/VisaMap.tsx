"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import PassportPicker from "@/components/PassportPicker";
import Ticket from "@/components/Ticket";
import WorldMap, { MAX_ZOOM, WIDTH, project, viewOf, type Selected, type Shapes, type View } from "@/components/WorldMap";
import {
  ZONE_COLOR, buildLookup, joinRules, ruDate, search,
  type Categories, type Category, type MapIndex, type VisaEntry, type VisaRules,
} from "@/lib/data";

type Spot = { at: [number, number]; zoom: number };
const CHIPS: Category[] = ["free_movement", "visa_free", "visa_consulate", "visa_strict", "refused"];
const WORLD = "Весь мир";
const REGIONS: Record<string, Spot> = {
  Европа: { at: [15, 53], zoom: 5 },
  Азия: { at: [92, 30], zoom: 2.3 },
  Африка: { at: [18, 3], zoom: 2.3 },
  Америка: { at: [-85, 15], zoom: 1.6 },
  Карибы: { at: [-70, 18], zoom: 7.7 },
  Океания: { at: [155, -18], zoom: 3 },
};
// Эти места входят в чёрную зону, своих контуров у них нет
const NO_SHAPE: Record<string, Spot> = {
  Russia: { at: [95, 62], zoom: 2 },
  Ukraine: { at: [31.2, 49], zoom: 5 },
  Crimea: { at: [34.2, 45.3], zoom: 8 },
};
// Крайние точки суши без Антарктиды
const [NORTH, SOUTH] = [project([11, 84])![1], project([11, -56])![1]];
// От Таити до Самоа, левее и правее только вода
const [WEST, EAST] = [-335, 395];

interface Size {
  w: number;
  h: number;
  /** Сколько пикселей сверху и снизу карты заняты панелями */
  top: number;
  bottom: number;
}

/** Ставит точку в середину свободной от панелей части карты */
function frame(x: number, y: number, zoom: number, { w, top, bottom }: Size): View {
  return { x, y: y - ((top - bottom) / 2) * (WIDTH / w) / zoom, zoom };
}
function worldView(size: Size): View {
  const free = (size.h - size.top - size.bottom) * (WIDTH / size.w);
  return frame((WEST + EAST) / 2, (NORTH + SOUTH) / 2, Math.min(WIDTH / (EAST - WEST), free / (SOUTH - NORTH)), size);
}

async function load<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
}
const remember = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Хранилище может быть запрещено, тогда выбор не запомнится
  }
};
const recall = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

export default function VisaMap() {
  const [index, setIndex] = useState<MapIndex | null>(null);
  const [rules, setRules] = useState<Record<string, VisaRules>>({});
  const [failed, setFailed] = useState(false);
  const [passportId, setPassportId] = useState<string | null>(null);
  // Выбранное место храним по имени, чтобы оно осталось после смены паспорта
  const [picked, setPicked] = useState<string | null>(null);
  const [filter, setFilter] = useState<Category | null>(null);
  const [pin, setPin] = useState<[number, number] | null>(null);
  const [tip, setTip] = useState<{ target: Exclude<Selected, null>; x: number; y: number } | null>(null);
  const [query, setQuery] = useState("");
  const [region, setRegion] = useState<string | null>(WORLD);
  const [view, setView] = useState<View | null>(null);
  const [size, setSize] = useState<Size | null>(null);
  const [dark, setDark] = useState(false);
  const shapes = useRef<Shapes>(new Map());
  const box = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  /** Высота последнего нажатия на карту, чтобы билет не закрыл страну */
  const tapY = useRef<number | null>(null);

  useEffect(() => {
    load<MapIndex>("data/index.json").then(
      (all) => {
        const saved = recall("passport");
        setPassportId(all.passports.some((p) => p.id === saved) ? saved! : "ru");
        setIndex(all);
      },
      () => setFailed(true),
    );
    // Тему до первой отрисовки ставит скрипт в layout.tsx
    setDark(document.documentElement.dataset.theme === "dark");
  }, []);

  useEffect(() => {
    if (!passportId || rules[passportId]) return;
    load<VisaRules>(`data/visa-${passportId}.json`).then(
      (r) => setRules((all) => ({ ...all, [passportId]: r })),
      () => setFailed(true),
    );
  }, [passportId, rules]);

  // Пока грузятся правила нового паспорта, на экране остаётся прежний
  const shown = useRef<string>("");
  if (passportId && rules[passportId]) shown.current = passportId;
  const current = rules[shown.current] as VisaRules | undefined;
  const passport = index?.passports.find((p) => p.id === shown.current);
  const entries = useMemo(() => (index && current ? joinRules(index.places, current) : null), [index, current]);
  const ready = entries !== null;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new ResizeObserver(([{ contentRect: r }]) => {
      // На широком экране поиск и билет лежат поверх карты, на узком билет под ней
      const over = getComputedStyle(el).position === "absolute";
      setSize({ w: r.width, h: r.height, top: over ? 18 : 50, bottom: over ? 140 : 4 });
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [ready]);

  const world = useMemo(() => (size ? worldView(size) : null), [size]);
  const camera = region === WORLD || !view ? world : view;

  const cats = useMemo(() => {
    if (!index) return null;
    const all = Object.entries(index.categories);
    return Object.fromEntries(
      all.map(([id, c]) => [id, dark ? { ...c, color: c.color_dark, ink: c.ink_dark } : c]),
    ) as Categories;
  }, [index, dark]);
  const lookup = useMemo(() => (entries ? buildLookup(entries) : null), [entries]);
  const matches = useMemo(() => (entries ? search(entries, query) : []), [entries, query]);
  const selected: Selected = picked === "zone" ? "zone" : (entries?.find((e) => e.country === picked) ?? null);

  const select = useCallback((s: Selected) => {
    setPicked(s === null || s === "zone" ? s : s.country);
    setPin(null);
  }, []);
  const hover = useCallback((target: Selected, ev?: MouseEvent) => {
    const r = box.current?.getBoundingClientRect();
    if (ev && r) tapY.current = ev.clientY - r.top;
    setTip(target && ev && r ? { target, x: ev.clientX - r.left, y: ev.clientY - r.top } : null);
  }, []);
  const onMove = useCallback((v: View) => {
    setView(v);
    setRegion(null);
  }, []);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => ev.key === "Escape" && select(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [select]);

  // Билет лёг поверх нажатой страны: поднимаем карту
  useEffect(() => {
    const y = tapY.current;
    if (!picked || y === null || !size || !camera || !dock.current || size.bottom < 100) return;
    const cover = y - (size.h - dock.current.offsetHeight - 90);
    tapY.current = null;
    if (cover <= 0) return;
    setView({ ...camera, y: camera.y + (cover * (WIDTH / size.w)) / camera.zoom });
    setRegion(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked]);

  if (failed) return <div className="status">Не удалось загрузить данные о визах</div>;
  if (!entries || !lookup || !cats || !index || !current || !passport) return <div className="status">Загрузка карты…</div>;

  const flyTo = ({ at, zoom }: Spot, name: string | null, bottom = size!.bottom) => {
    const [x, y] = project(at)!;
    setView(frame(x, y, zoom, { ...size!, bottom }));
    setRegion(name);
  };
  const find = (e: VisaEntry) => {
    const shape = shapes.current.get(e.country);
    const point = NO_SHAPE[e.country] ?? (e.point && { at: e.point, zoom: 8 });
    const spot = shape ? viewOf(shape) : point;
    tapY.current = null;
    setPicked(e.country);
    setPin(point && e.country !== "Russia" ? point.at : null);
    setFilter(null);
    setQuery("");
    // Открытый билет выше пустого, поэтому поднимаем страну сильнее
    if (spot) flyTo(spot, null, size!.bottom > 100 ? Math.min(280, size!.h * 0.4) : size!.bottom);
  };
  const zoomBy = (k: number) => {
    if (!camera || !world) return;
    setView({ ...camera, zoom: Math.min(MAX_ZOOM, Math.max(world.zoom, camera.zoom * k)) });
    setRegion(null);
  };
  const choose = (id: string) => {
    setPassportId(id);
    remember("passport", id);
  };
  const switchTheme = () => {
    const next = dark ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    remember("theme", next);
    setDark(!dark);
  };
  const colorOf = (e: VisaEntry) => (e.zone && e.category !== "home" ? ZONE_COLOR : cats[e.category].color);

  return (
    <div className="app">
      <aside className="side">
        <div className="who">
          <div className="title">
            <h1>Вылет с паспортом</h1>
            <button type="button" role="switch" aria-checked={dark} aria-label="Тёмная тема" title="Тёмная тема" className="theme" onClick={switchTheme}>
              <svg aria-hidden width="14" height="14" viewBox="0 0 18 18" fill="currentColor">
                <path d="M7 1.5A7.8 7.8 0 1 0 16.5 11A6.6 6.6 0 0 1 7 1.5Z" />
              </svg>
              <span className="track"><span className="knob" /></span>
            </button>
          </div>
          <PassportPicker passports={index.passports} value={passport} onChange={choose} />
          <p className="muted">Туризм. Данные на {ruDate(current._meta.retrieved_at)}</p>
        </div>

        <div className="chips" role="group" aria-label="Показать страны по сложности въезда">
          {CHIPS.map((id) => {
            const count = entries.filter((e) => e.category === id && !e.zone).length;
            return (
              <button
                key={id}
                type="button"
                className="chip"
                aria-pressed={filter === id}
                disabled={count === 0 && filter !== id}
                onClick={() => setFilter(filter === id ? null : id)}
              >
                <span className="bar" style={{ background: cats[id].color }} />
                <span className="chipText">
                  <b>{cats[id].label}</b>
                  <small>{cats[id].sub}</small>
                </span>
                <span className="count">{count}</span>
              </button>
            );
          })}
        </div>

        <details className="about">
          <summary>Обозначения и источники</summary>
          <ul className="signs">
            <li><svg aria-hidden width="14" height="14"><circle cx="7" cy="7" r="5" className="sign" /></svg>Маленькая страна</li>
            <li><svg aria-hidden width="14" height="14"><path d="M7 1L13 7L7 13L1 7Z" className="sign" /></svg>Особый статус</li>
            <li>
              <svg aria-hidden width="32" height="14">
                {[5, 16, 27].map((x) => <circle key={x} cx={x} cy="7" r="3.2" className="sign" />)}
              </svg>
              Спорная территория
            </li>
            <li><span className="square" style={{ background: ZONE_COLOR }} />Зона войны, границы не показаны</li>
            <li><span className="square" style={{ background: cats.home.color }} />{cats.home.label}</li>
            <li><span className="square" style={{ background: cats.none.color }} />{cats.none.label}</li>
          </ul>
          <p>Цвет показывает правила въезда. Узор ничего не значит, он только отделяет страну от соседей.</p>
          <p>
            Правила в основном по Википедии, с официальными сайтами почти не сверены, перед поездкой уточняйте в
            посольстве. Карта показывает визовые правила, а не позицию по границам.
          </p>
          <p>
            Визовые правила: <a href={current._meta.source}>Википедия</a> (CC BY-SA 4.0), изменено. Контуры стран:
            world-atlas (ISC), Natural Earth. Границы Абхазии, Южной Осетии и Приднестровья: ©{" "}
            <a href="https://www.openstreetmap.org/copyright">участники OpenStreetMap</a> (ODbL).
          </p>
        </details>
      </aside>

      <main className="stage">
        <div className="canvas" ref={box}>
          {size && camera && world && (
            <WorldMap
              entries={entries}
              categories={cats}
              lookup={lookup}
              shapes={shapes.current}
              height={Math.round((WIDTH * size.h) / size.w)}
              pixels={size.w}
              view={camera}
              minZoom={world.zoom}
              selected={selected}
              filter={filter}
              pin={pin}
              onSelect={select}
              onHover={hover}
              onMove={onMove}
            />
          )}
          {tip && size && (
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

        <div className="top">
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
                {matches.length === 0 && <li className="empty">Такой страны не нашлось. Проверьте название.</li>}
              </ul>
            )}
          </form>
        </div>

        <div className="dock" ref={dock}>
          <div className="controls">
            <div className="regions" role="group" aria-label="Перейти к части света">
              <button type="button" aria-pressed={region === WORLD} onClick={() => setRegion(WORLD)}>{WORLD}</button>
              {Object.entries(REGIONS).map(([name, spot]) => (
                <button key={name} type="button" aria-pressed={region === name} onClick={() => flyTo(spot, name)}>{name}</button>
              ))}
            </div>
            <div className="zoom">
              <button type="button" onClick={() => zoomBy(1.8)} aria-label="Приблизить">+</button>
              <button type="button" onClick={() => zoomBy(1 / 1.8)} aria-label="Отдалить">−</button>
            </div>
          </div>
          <Ticket
            from={passport.name}
            selected={selected}
            entries={entries}
            category={selected && selected !== "zone" ? cats[selected.category] : null}
            onFind={find}
            onClose={() => select(null)}
          />
        </div>
        <p className="credit">
          Natural Earth, © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>
        </p>
      </main>
    </div>
  );
}
