"use client";

import { geoArea, geoBounds, geoCentroid, geoContains, geoNaturalEarth1, geoPath } from "d3-geo";
import { geoStitch } from "d3-geo-projection";
import { interpolateZoom } from "d3-interpolate";
import { select } from "d3-selection";
import { zoom as d3zoom, zoomIdentity, type ZoomBehavior } from "d3-zoom";
import type { Feature, FeatureCollection, Geometry, Polygon } from "geojson";
import { feature } from "topojson-client";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { BASE_OPACITY, makeTile, readPalette, type Palette } from "@/components/Patterns";
import { ANTARCTICA_ID, ZONE_NAME, type Categories, type Category, type Lookup, type VisaEntry } from "@/lib/data";

/** Середина кадра в единицах проекции и приближение */
export interface View {
  x: number;
  y: number;
  zoom: number;
}
export type Selected = VisaEntry | "zone" | null;
/** Контуры по полю country, нужны поиску, чтобы навести карту */
export type Shapes = Map<string, Feature<Geometry>>;

export const WIDTH = 800;
export const MAX_ZOOM = 140;
const FADED = 0.16;
const FADE_MS = 300;
const TAU = Math.PI * 2;
const LABEL_FONT = '600 15px "IBM Plex Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const FILES = ["data/geo/countries-50m.json", "data/geo/de-facto-osm.geojson"];
// Вблизи название ставим рядом с узкой страной, а не поверх неё
const LABEL_AT: Record<string, [number, number]> = { Transnistria: [30.15, 47.1], Georgia: [43.7, 41.95] };
const LABEL_SHIFT: Record<string, number> = { Abkhazia: -40 };

type Geo = Feature<Geometry>;
type Box = [[number, number], [number, number]];

// Крупнейший полигон, чтобы архипелаг не центрировался посреди моря
function largest(geo: Feature<Geometry>): Feature<Geometry> {
  if (geo.geometry.type !== "MultiPolygon") return geo;
  return geo.geometry.coordinates
    .map((coordinates): Feature<Polygon> => ({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates } }))
    .reduce((a, b) => (geoArea(b) > geoArea(a) ? b : a));
}

// Порядок слоёв: зона, страны, спорные территории. Верхние перекрывают нижние своим просветом
const layerOf = (zone: boolean, entry: VisaEntry | null) => (zone ? 0 : entry?.recognition ? 2 : 1);

// Размер контура на карте мира в единицах viewBox
// Поворот на 11° ставит край карты в Берингов пролив, чтобы Чукотка не отрывалась от материка
export const project = geoNaturalEarth1().rotate([-11, 0]).scale(145).translate([0, 0]);
const worldPath = geoPath(project);
function sizeOf(shape: Feature<Geometry>): number {
  const [[x0, y0], [x1, y1]] = worldPath.bounds(shape);
  return Math.max(x1 - x0, y1 - y0);
}

export function viewOf(geo: Feature<Geometry>): { at: [number, number]; zoom: number } {
  const shape = largest(geo);
  const [[w, s], [e, n]] = geoBounds(shape);
  const width = e >= w ? e - w : e + 360 - w;
  const span = Math.max(width / 2, n - s, 0.5);
  return { at: geoCentroid(shape) as [number, number], zoom: Math.min(60, Math.max(1.5, 50 / span)) };
}

// Данные: world-atlas разрезан по 180-му меридиану, сшиваем обратно. Загружаем один раз на всех
interface GeoData {
  world: Geo[];
  deFacto: Geo[];
}
let loading: Promise<GeoData> | undefined;
function loadGeo(): Promise<GeoData> {
  loading ??= Promise.all([
    fetch(FILES[0]).then((r) => r.json()),
    fetch(FILES[1]).then((r) => r.json() as Promise<FeatureCollection<Geometry>>),
  ]).then(([topo, deFacto]) => {
    const object = topo.objects[Object.keys(topo.objects)[0]];
    const world = (feature(topo, object) as FeatureCollection<Geometry>).features.map((f) => geoStitch(f));
    return { world, deFacto: deFacto.features };
  });
  return loading;
}

interface Land {
  key: string;
  geo: Geo;
  path: Path2D;
  box: Box;
  zone: boolean;
  entry: VisaEntry | null;
  layer: number;
}

interface Spot {
  entry: VisaEntry;
  at: [number, number];
  p: [number, number];
  size: number;
}

interface Label {
  entry: VisaEntry;
  p: [number, number];
  dx: number;
  dy: number;
}

// Издали подписываем только спорные территории, вблизи все страны. Подпись, которой нет места, пропускаем
function placeLabels(spots: Spot[], px: number, selected: Selected): Label[] {
  const close = px < 0.05;
  if (px > 0.26) return [];
  const rank = (e: VisaEntry) => (e === selected ? 0 : e.recognition ? 1 : 2);
  const taken: { x: number; y: number; half: number }[] = [];
  return spots
    .filter(({ entry: e }) => !e.zone && (close || e.recognition))
    .sort((a, b) => rank(a.entry) - rank(b.entry) || b.size - a.size)
    .flatMap(({ entry, at, size }) => {
      const beside = close ? LABEL_AT[entry.country] : undefined;
      const dx = close ? 0 : (LABEL_SHIFT[entry.country] ?? 0);
      const dy = beside ? 0 : close ? (size / px > 6 ? 0 : -11) : -(size * 0.35) / px - 11;
      const anchor = project(beside ?? at)!;
      const [x, y] = anchor.map((v) => v / px);
      const box = { x: x + dx, y: y + dy, half: entry.name.length * 4.4 };
      if (taken.some((t) => Math.abs(t.x - box.x) < t.half + box.half && Math.abs(t.y - box.y) < 17)) return [];
      taken.push(box);
      return [{ entry, p: anchor, dx, dy }];
    });
}

// Положение карты на экране: единицы viewBox вписаны в холст так же, как это делает SVG (meet)
interface Layout {
  s: number;
  ox: number;
  oy: number;
}
function layoutOf(w: number, h: number, height: number): Layout {
  const s = Math.min(w / WIDTH, h / height);
  return { s, ox: (w - WIDTH * s) / 2, oy: (h - height * s) / 2 };
}
// Проекция → пиксели на экране (CSS)
function place(L: Layout, height: number, v: View, p: [number, number]): [number, number] {
  return [L.ox + L.s * (WIDTH / 2 + v.zoom * (p[0] - v.x)), L.oy + L.s * (height / 2 + v.zoom * (p[1] - v.y))];
}

const same = (a: View, b: View) => a.x === b.x && a.y === b.y && a.zoom === b.zoom;
const fadeOf = (e: VisaEntry, filter: Category | null) => (filter && e.category !== filter ? FADED : 1);
// Радиус значка в пикселях. Особые территории крупнее
const markerR = (e: VisaEntry, selected: Selected, dot: number) => (e.territory_of ? 3.8 : 3.2) * (e === selected ? 1.5 : 1) * dot;
// Издали крупные страны значка не имеют, им хватает контура
const markerShown = (sp: Spot, px: number) => !sp.entry.zone && (!!sp.entry.territory_of || !(sp.size / px > 6));
const inBox = (b: Box, [lon, lat]: [number, number]) =>
  lat >= b[0][1] && lat <= b[1][1] && (b[0][0] <= b[1][0] ? lon >= b[0][0] && lon <= b[1][0] : lon >= b[0][0] || lon <= b[1][0]);

interface Scene {
  categories: Categories;
  lands: Land[];
  spots: Spot[];
  labels: Label[];
  selected: Selected;
  filter: Category | null;
  pin: [number, number] | null;
  height: number;
  px: number;
  scale: number;
  gap: number;
  dot: number;
}

interface Store {
  owner: Categories | null;
  palette: Palette | null;
  sets: Map<number, Map<string, CanvasPattern | null>>;
}

export interface LayerProps {
  entries: VisaEntry[];
  categories: Categories;
  lookup: Lookup;
  shapes: Shapes;
  /** Ширина карты на экране в пикселях */
  pixels: number;
  selected: Selected;
  filter: Category | null;
  pin: [number, number] | null;
  onSelect: (s: Selected) => void;
  onHover: (s: Selected, ev?: MouseEvent) => void;
}
interface Props extends LayerProps {
  height: number;
  /** Куда смотреть. Новое значение запускает плавный перелёт */
  view: View;
  minZoom: number;
  /** Человек сам сдвинул или приблизил карту */
  onMove: (v: View) => void;
}

function WorldMap({ height, view, minZoom, onMove, entries, categories, lookup, shapes, pixels, selected, filter, pin, onSelect, onHover }: Props) {
  const overlay = useRef<SVGSVGElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const zoomer = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const live = useRef(view);
  const flight = useRef(0);
  // Карта движется: подписи прячем, холст рисуем в один пиксель на пиксель, как на обычном экране
  const moving = useRef(false);
  // Карта сейчас двигается или летит: тогда рисуем в низком разрешении
  const busy = useRef(false);
  const raf = useRef(0);
  const frame = useRef<() => void>(() => undefined);
  const focus = useRef<string | null>(null);
  const hovering = useRef<Selected | undefined>(undefined);
  const fade = useRef<{ from: number; start: number } | null>(null);
  /** Слой с новыми узорами, пока он проявляется поверх старых */
  const layer = useRef<HTMLCanvasElement | null>(null);
  const store = useRef<Store>({ owner: null, palette: null, sets: new Map() });
  const scene = useRef<Scene | null>(null);
  // Приближение, под которое нарисованы узоры и подписи. Обновляется, когда карта остановилась
  const [settled, setSettled] = useState(view.zoom);
  const settledRef = useRef(settled);
  const moved = useRef(onMove);
  moved.current = onMove;
  const [data, setData] = useState<GeoData | null>(null);

  useEffect(() => {
    loadGeo().then(setData, () => undefined);
  }, []);

  const schedule = useCallback(() => {
    if (!raf.current) {
      raf.current = requestAnimationFrame(() => {
        raf.current = 0;
        frame.current();
      });
    }
  }, []);

  const settle = () => {
    settledRef.current = live.current.zoom;
    moving.current = false;
    busy.current = false;
    setSettled(live.current.zoom);
    schedule();
  };

  // Рисуем весь холст одним проходом в координатах карты: масштаб и сдвиг кладём в матрицу
  const draw = useCallback(() => {
    const c = canvas.current;
    const s = scene.current;
    if (!c || !s) return;
    const dpr = busy.current ? 1 : window.devicePixelRatio || 1;
    const box = c.getBoundingClientRect();
    const bw = Math.round(box.width * dpr);
    const bh = Math.round(box.height * dpr);
    if (c.width !== bw) c.width = bw;
    if (c.height !== bh) c.height = bh;
    const ctx = c.getContext("2d");
    if (!ctx) return;

    const st = store.current;
    if (st.owner !== s.categories || !st.palette) {
      st.owner = s.categories;
      st.palette = readPalette(document.documentElement);
      st.sets.clear();
    }
    const pal = st.palette;
    const L = layoutOf(box.width, box.height, s.height);
    const v = live.current;
    const k = v.zoom;

    const f = fade.current;
    let t = 1;
    if (f) {
      t = Math.min(1, (performance.now() - f.start) / FADE_MS);
      if (t >= 1) fade.current = null;
      else schedule();
    }
    for (const key of st.sets.keys()) if (key !== s.scale && key !== f?.from) st.sets.delete(key);
    // Плитки создаём по требованию и помним для текущего масштаба узоров
    const tiles = (scale: number) => {
      let m = st.sets.get(scale);
      if (!m) {
        m = new Map();
        st.sets.set(scale, m);
      }
      return m;
    };

    // Слой с узорами. Подложка нужна только спорным территориям: там просвет вокруг них.
    const paint = (g: CanvasRenderingContext2D, scale: number) => {
      const cache = tiles(scale);
      for (const land of s.lands) {
        const { entry, zone } = land;
        const category = entry?.category ?? "none";
        const pattern = entry?.pattern ?? 0;
        const active = zone ? s.selected === "zone" : entry !== null && entry === s.selected;
        const group = s.filter && entry?.category !== s.filter ? FADED : 1;
        if (entry?.recognition) {
          g.globalAlpha = 1;
          g.fillStyle = pal.sea;
          g.fill(land.path);
          // Просвет вокруг спорной территории: ширина в пикселях экрана
          g.strokeStyle = pal.sea;
          g.lineWidth = s.gap / (L.s * k);
          g.lineJoin = "round";
          g.stroke(land.path);
        }
        const opacity = zone ? 1 : active || category === "home" ? 0.66 : BASE_OPACITY[pattern];
        const key = zone ? "zone" : `${category}-${pattern}-${opacity}`;
        let tile = cache.get(key);
        if (tile === undefined) {
          const color = zone ? pal.zone : s.categories[category].color;
          tile = zone
            ? makeTile(ctx, "zone", color, 1, pal.zoneFigure, scale)
            : makeTile(ctx, pattern, color, opacity, color, scale);
          cache.set(key, tile);
        }
        g.globalAlpha = group;
        g.fillStyle = tile ?? "transparent";
        g.fill(land.path);
      }
    };

    const unit = dpr * L.s * k;
    const toMap = (g: CanvasRenderingContext2D) =>
      g.setTransform(unit, 0, 0, unit, dpr * (L.ox + L.s * (WIDTH / 2 - k * v.x)), dpr * (L.oy + L.s * (s.height / 2 - k * v.y)));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    toMap(ctx);
    paint(ctx, f && t < 1 ? f.from : s.scale);
    if (f && t < 1) {
      // Новый слой непрозрачный, с морем: накладываем его целиком, и старые узоры уходят плавно, без вспышки
      layer.current ??= document.createElement("canvas");
      const top = layer.current;
      if (top.width !== bw) top.width = bw;
      if (top.height !== bh) top.height = bh;
      const g = top.getContext("2d");
      if (g) {
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.globalAlpha = 1;
        g.fillStyle = pal.sea;
        g.fillRect(0, 0, bw, bh);
        toMap(g);
        paint(g, s.scale);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = t;
        ctx.drawImage(top, 0, 0);
        toMap(ctx);
      }
    }

    // Обводка выбранной страны и кольцо фокуса с клавиатуры
    ctx.globalAlpha = 1;
    ctx.lineJoin = "round";
    for (const land of s.lands) {
      const key = land.zone ? "zone" : land.entry?.country;
      const on = land.zone ? s.selected === "zone" : land.entry !== null && land.entry === s.selected;
      if (on) {
        ctx.strokeStyle = pal.ink;
        ctx.lineWidth = 2.2 / (L.s * k);
        ctx.stroke(land.path);
      }
      if (key !== undefined && focus.current === key) {
        ctx.strokeStyle = pal.focus;
        ctx.lineWidth = 3 / (L.s * k);
        ctx.stroke(land.path);
      }
    }

    // Значки и подписи считаем в пикселях экрана, поэтому они не растут вместе с картой
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const sp of s.spots) {
      if (!markerShown(sp, s.px)) continue;
      const e = sp.entry;
      const [x, y] = place(L, s.height, v, sp.p);
      const r = markerR(e, s.selected, s.dot);
      const color = s.categories[e.category].color;
      ctx.globalAlpha = fadeOf(e, s.filter);
      ctx.strokeStyle = pal.mark;
      ctx.lineWidth = 0.9;
      ctx.fillStyle = color;
      ctx.beginPath();
      if (e.recognition) {
        ctx.arc(x, y, r * 1.45, 0, TAU);
        ctx.fillStyle = pal.sea;
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, y, r * 0.85, 0, TAU);
        ctx.strokeStyle = color;
        ctx.lineWidth = r * 0.55;
        ctx.stroke();
      } else if (e.territory_of) {
        ctx.moveTo(x, y - r);
        ctx.lineTo(x + r, y);
        ctx.lineTo(x, y + r);
        ctx.lineTo(x - r, y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.arc(x, y, r, 0, TAU);
        ctx.fill();
        ctx.stroke();
      }
      if (focus.current === e.country) {
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(x, y, 9, 0, TAU);
        ctx.strokeStyle = pal.focus;
        ctx.lineWidth = 3;
        ctx.stroke();
      }
    }

    if (s.pin) {
      const [x, y] = place(L, s.height, v, project(s.pin)!);
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(x, y, 14, 0, TAU);
      ctx.strokeStyle = pal.panel;
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    if (!moving.current) {
      ctx.font = LABEL_FONT;
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      ctx.lineJoin = "round";
      ctx.lineWidth = 4;
      ctx.strokeStyle = pal.panel;
      ctx.fillStyle = pal.ink;
      for (const lb of s.labels) {
        const [x, y] = place(L, s.height, v, lb.p);
        ctx.globalAlpha = fadeOf(lb.entry, s.filter);
        ctx.strokeText(lb.entry.name, x + lb.dx, y + lb.dy);
        ctx.fillText(lb.entry.name, x + lb.dx, y + lb.dy);
      }
    }
    ctx.globalAlpha = 1;
  }, [schedule]);
  frame.current = draw;

  // Точка под курсором: сначала значки (их область нажатия шире), потом страны сверху вниз
  const hitAt = (clientX: number, clientY: number): Selected | undefined => {
    const s = scene.current;
    const el = overlay.current;
    if (!s || !el) return undefined;
    const box = el.getBoundingClientRect();
    const x = clientX - box.left;
    const y = clientY - box.top;
    const L = layoutOf(box.width, box.height, s.height);
    const v = live.current;
    let best: { entry: VisaEntry; d: number } | undefined;
    for (const sp of s.spots) {
      if (!markerShown(sp, s.px)) continue;
      const [mx, my] = place(L, s.height, v, sp.p);
      const reach = Math.max(12, markerR(sp.entry, s.selected, s.dot) * 1.5 + 6);
      const d = Math.hypot(x - mx, y - my);
      if (d <= reach && (!best || d < best.d)) best = { entry: sp.entry, d };
    }
    if (best) return best.entry;
    // Из пикселей обратно в единицы карты, а оттуда в долготу и широту
    const ux = (x - L.ox) / L.s;
    const uy = (y - L.oy) / L.s;
    const ll = project.invert?.([v.x + (ux - WIDTH / 2) / v.zoom, v.y + (uy - s.height / 2) / v.zoom]);
    if (!ll) return undefined;
    for (let i = s.lands.length - 1; i >= 0; i--) {
      const land = s.lands[i];
      if (!inBox(land.box, ll) || !geoContains(land.geo, ll)) continue;
      return land.zone ? "zone" : (land.entry ?? undefined);
    }
    return undefined;
  };

  // Карту двигаем d3-zoom, React на каждом кадре ничего не перерисовывает
  const show = (v: View) => {
    const el = overlay.current;
    if (!el) return;
    zoomer.current?.transform(select(el), zoomIdentity.translate(WIDTH / 2 - v.x * v.zoom, height / 2 - v.y * v.zoom).scale(v.zoom));
  };

  useEffect(() => {
    const el = overlay.current!;
    const behavior = d3zoom<SVGSVGElement, unknown>()
      .extent([[0, 0], [WIDTH, height]])
      .translateExtent([[-WIDTH, -height], [WIDTH, height]])
      .scaleExtent([minZoom, MAX_ZOOM])
      .on("start", (ev) => {
        if (!ev.sourceEvent) return;
        cancelAnimationFrame(flight.current);
        flight.current = 0;
      })
      .on("zoom", ({ transform: t }) => {
        live.current = { x: (WIDTH / 2 - t.x) / t.k, y: (height / 2 - t.y) / t.k, zoom: t.k };
        if (Math.abs(Math.log(t.k / settledRef.current)) > 0.2) moving.current = true;
        busy.current = true;
        schedule();
      })
      .on("end", (ev) => {
        if (!ev.sourceEvent) return;
        settle();
        moved.current(live.current);
      });
    zoomer.current = behavior;
    select(el).call(behavior).on("dblclick.zoom", null);
    show(live.current);
    return () => void select(el).on(".zoom", null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [height, pixels, minZoom]);

  // Перелёт: карта немного отдаляется, переезжает и приближается
  useEffect(() => {
    const from = live.current;
    if (same(from, view)) return;
    cancelAnimationFrame(flight.current);
    const path = interpolateZoom([from.x, from.y, WIDTH / from.zoom], [view.x, view.y, WIDTH / view.zoom]);
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const duration = calm ? 0 : Math.min(1200, Math.max(400, path.duration * 0.6));
    let start = 0;
    const step = (now: number) => {
      busy.current = true;
      start ||= now;
      const t = duration ? Math.min(1, (now - start) / duration) : 1;
      if (t === 1) {
        show(view);
        live.current = view;
        flight.current = 0;
        settle();
        return;
      }
      const [x, y, w] = path(t * t * (3 - 2 * t));
      show({ x, y, zoom: WIDTH / w });
      flight.current = requestAnimationFrame(step);
    };
    flight.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(flight.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, height, pixels, minZoom]);

  // Холст должен совпадать по размеру с картой, иначе изображение растянется
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const watch = new ResizeObserver(() => schedule());
    watch.observe(el);
    return () => watch.disconnect();
  }, [schedule]);

  const lands = useMemo<Land[]>(() => {
    if (!data) return [];
    const all = [
      ...data.world.map((geo, i) => ({ geo, key: `atlas-${i}` })),
      ...data.deFacto.map((geo, i) => ({ geo, key: `osm-${i}` })),
    ];
    return all
      .flatMap(({ geo, key }): Land[] => {
        if (String(geo.id) === ANTARCTICA_ID) return [];
        const d = worldPath(geo);
        if (!d) return [];
        const zone = geo.properties?.name === ZONE_NAME;
        const entry = zone ? null : lookup(geo);
        return [{ key, geo, path: new Path2D(d), box: geoBounds(geo) as Box, zone, entry, layer: layerOf(zone, entry) }];
      })
      .sort((a, b) => a.layer - b.layer);
  }, [data, lookup]);

  // Место значка и подписи. Если у записи два контура (Австралия), берём больший
  const spots = useMemo<Spot[]>(() => {
    const best = new Map<VisaEntry, { at: [number, number]; size: number; area: number }>();
    for (const land of lands) {
      if (!land.entry) continue;
      const area = geoArea(land.geo);
      if ((best.get(land.entry)?.area ?? -1) >= area) continue;
      const shape = largest(land.geo);
      best.set(land.entry, { at: geoCentroid(shape) as [number, number], size: sizeOf(shape), area });
      shapes.set(land.entry.country, land.geo);
    }
    for (const e of entries) if (e.point) best.set(e, { at: e.point, size: 0, area: 0 });
    return [...best].map(([entry, spot]) => ({ entry, at: spot.at, p: project(spot.at)!, size: spot.size }));
  }, [lands, entries, shapes]);

  const px = WIDTH / pixels / settled;
  const scale = px * (settled < 2.2 ? 0.8 : 1.15);
  const gap = 2 * Math.min(3, 1 + settled * 0.35);
  const dot = pixels < 600 && settled < 2 ? 0.75 : 1; // на телефоне карта мира мелкая
  const labels = useMemo(() => placeLabels(spots, px, selected), [spots, px, selected]);

  // Новый масштаб узоров проявляется поверх старого, поэтому размер меняется без мигания
  const prevScale = useRef(scale);
  useLayoutEffect(() => {
    if (prevScale.current !== scale) fade.current = { from: prevScale.current, start: performance.now() };
    prevScale.current = scale;
    schedule();
  }, [scale, schedule]);

  scene.current = { categories, lands, spots, labels, selected, filter, pin, height, px, scale, gap, dot };
  useEffect(() => {
    schedule();
  });

  // Всё, что можно выбрать с клавиатуры: читает программа чтения с экрана, фокус рисуем на холсте
  const focusables = useMemo(
    () => [
      { key: "zone", label: "Россия и Украина, зона войны", target: "zone" as const },
      ...spots.map((sp) => ({
        key: sp.entry.country,
        label: `${sp.entry.name}: ${categories[sp.entry.category].label}`,
        target: sp.entry,
      })),
    ],
    [spots, categories],
  );

  const onPointer = (ev: MouseEvent<SVGSVGElement>) => {
    const hit = hitAt(ev.clientX, ev.clientY);
    ev.currentTarget.classList.toggle("over", hit !== undefined);
    if (hit !== undefined) {
      hovering.current = hit;
      onHover(hit, ev);
    } else if (hovering.current !== undefined) {
      hovering.current = undefined;
      onHover(null);
    }
  };
  const onTap = (ev: MouseEvent<SVGSVGElement>) => {
    const hit = hitAt(ev.clientX, ev.clientY);
    if (hit !== undefined) onSelect(hit);
  };

  return (
    <>
      <canvas ref={canvas} className="map-canvas" aria-hidden="true" />
      <svg
        ref={overlay}
        className="map"
        viewBox={`0 0 ${WIDTH} ${height}`}
        role="group"
        aria-label="Карта мира, страны закрашены по сложности въезда"
        onMouseMove={onPointer}
        onMouseLeave={() => {
          hovering.current = undefined;
          onHover(null);
        }}
        onClick={onTap}
      >
        <rect width={WIDTH} height={height} fill="transparent" />
      </svg>
      <div className="hidden" role="group" aria-label="Страны на карте">
        {focusables.map(({ key, label, target }) => (
          <button
            key={key}
            type="button"
            aria-label={label}
            onClick={() => onSelect(target)}
            onFocus={() => {
              focus.current = key;
              schedule();
            }}
            onBlur={() => {
              focus.current = null;
              schedule();
            }}
          />
        ))}
      </div>
    </>
  );
}
export default memo(WorldMap);
