"use client";

import { geoArea, geoBounds, geoCentroid, geoNaturalEarth1, geoPath } from "d3-geo";
import { geoStitch } from "d3-geo-projection";
import { interpolateZoom } from "d3-interpolate";
import { select, type Selection } from "d3-selection";
import { zoom as d3zoom, zoomIdentity, type ZoomBehavior } from "d3-zoom";
import type { Feature, Geometry, Polygon } from "geojson";
import { memo, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { ComposableMap, Marker, useGeographies } from "react-simple-maps";
import { BASE_OPACITY, PatternDefs, patternUrl, zoneUrl } from "@/components/Patterns";
import {
  ANTARCTICA_ID,
  ZONE_COLOR,
  ZONE_NAME,
  type Categories,
  type Category,
  type Lookup,
  type VisaEntry,
} from "@/lib/data";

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
const SEA = "var(--sea)";
const INK = "var(--ink)";
const FADED = 0.16;
const FILES = ["data/geo/countries-50m.json", "data/geo/de-facto-osm.geojson"];
// Вблизи название ставим рядом с узкой страной, а не поверх неё
const LABEL_AT: Record<string, [number, number]> = { Transnistria: [30.15, 47.1], Georgia: [43.7, 41.95] };
const LABEL_SHIFT: Record<string, number> = { Abkhazia: -40 };

// Крупнейший полигон, чтобы архипелаг не центрировался посреди моря
function largest(geo: Feature<Geometry>): Feature<Geometry> {
  if (geo.geometry.type !== "MultiPolygon") return geo;
  return geo.geometry.coordinates
    .map((coordinates): Feature<Polygon> => ({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates } }))
    .reduce((a, b) => (geoArea(b) > geoArea(a) ? b : a));
}

// Данные разрезаны по 180-му меридиану, сшиваем их обратно
const stitch = (shapes: Feature<Geometry>[]) => shapes.map((s) => geoStitch(s));

// Порядок слоёв: зона, страны, спорные территории. Верхние перекрывают нижние своим просветом
const layer = (l: { zone: boolean; entry: VisaEntry | null }) => (l.zone ? 0 : l.entry?.recognition ? 2 : 1);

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

interface Spot {
  entry: VisaEntry;
  at: [number, number];
  size: number;
}

// Издали подписываем только спорные территории, вблизи все страны. Подпись, которой нет места, пропускаем
function placeLabels(spots: Spot[], px: number, selected: Selected) {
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
      const [x, y] = project(beside ?? at)!.map((v) => v / px);
      const box = { x: x + dx, y: y + dy, half: entry.name.length * 4.4 };
      if (taken.some((t) => Math.abs(t.x - box.x) < t.half + box.half && Math.abs(t.y - box.y) < 17)) return [];
      taken.push(box);
      return [{ entry, at: beside ?? at, dx, dy }];
    });
}

interface LayerProps {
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

const same = (a: View, b: View) => a.x === b.x && a.y === b.y && a.zoom === b.zoom;

function WorldMap({ height, view, minZoom, onMove, ...rest }: Props) {
  const { pixels } = rest;
  const frame = useRef<SVGGElement>(null);
  const layer = useRef<SVGGElement>(null);
  const zoomer = useRef<ZoomBehavior<SVGGElement, unknown> | null>(null);
  const live = useRef(view);
  const flight = useRef(0);
  // Приближение, под которое нарисованы узоры и подписи. Обновляется, когда карта остановилась
  const [settled, setSettled] = useState(view.zoom);
  const settledRef = useRef(settled);
  const moved = useRef(onMove);
  moved.current = onMove;

  const settle = () => {
    settledRef.current = live.current.zoom;
    setSettled(live.current.zoom);
    frame.current?.classList.remove("moving");
  };
  const show = (g: Selection<SVGGElement, unknown, null, undefined>, v: View) =>
    zoomer.current?.transform(g, zoomIdentity.translate(WIDTH / 2 - v.x * v.zoom, height / 2 - v.y * v.zoom).scale(v.zoom));

  // Карту двигаем напрямую, без перерисовки React на каждом кадре
  useEffect(() => {
    const g = select(frame.current!);
    const behavior = d3zoom<SVGGElement, unknown>()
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
        layer.current?.setAttribute("transform", t.toString());
        layer.current?.style.setProperty("--px", String(WIDTH / pixels / t.k));
        if (Math.abs(Math.log(t.k / settledRef.current)) > 0.2) frame.current?.classList.add("moving");
      })
      .on("end", (ev) => {
        if (!ev.sourceEvent) return;
        settle();
        moved.current(live.current);
      });
    zoomer.current = behavior;
    g.call(behavior).on("dblclick.zoom", null);
    show(g, live.current);
    return () => void g.on(".zoom", null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [height, pixels, minZoom]);

  // Перелёт: карта немного отдаляется, переезжает и приближается
  useEffect(() => {
    const from = live.current;
    if (same(from, view)) return;
    const g = select(frame.current!);
    cancelAnimationFrame(flight.current);
    const path = interpolateZoom([from.x, from.y, WIDTH / from.zoom], [view.x, view.y, WIDTH / view.zoom]);
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const duration = calm ? 0 : Math.min(1200, Math.max(400, path.duration * 0.6));
    let start = 0;
    const step = (now: number) => {
      start ||= now;
      const t = duration ? Math.min(1, (now - start) / duration) : 1;
      if (t === 1) {
        show(g, view);
        live.current = view;
        flight.current = 0;
        settle();
        return;
      }
      const [x, y, w] = path(t * t * (3 - 2 * t));
      show(g, { x, y, zoom: WIDTH / w });
      flight.current = requestAnimationFrame(step);
    };
    flight.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(flight.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, height, pixels, minZoom]);

  return (
    <ComposableMap
      projection={project}
      width={WIDTH}
      height={height}
      className="map"
      role="group"
      aria-label="Карта мира, страны закрашены по сложности въезда"
    >
      <g ref={frame}>
        <rect width={WIDTH} height={height} fill="transparent" />
        <g ref={layer}>
          <Layers {...rest} zoom={settled} />
        </g>
      </g>
    </ComposableMap>
  );
}
export default memo(WorldMap);

const Layers = memo(function Layers({
  entries, categories, lookup, shapes, pixels, zoom, selected, filter, pin, onSelect, onHover,
}: LayerProps & { zoom: number }) {
  const { geographies: world } = useGeographies({ geography: FILES[0], parseGeographies: stitch });
  const { geographies: deFacto } = useGeographies({ geography: FILES[1] });
  const px = WIDTH / pixels / zoom; // один пиксель экрана в единицах карты

  const lands = useMemo(
    () =>
      [...world, ...deFacto]
        .filter((geo) => String(geo.id) !== ANTARCTICA_ID && geo.svgPath)
        .map((geo) => {
          const zone = geo.properties?.name === ZONE_NAME;
          // В обоих файлах rsmKey начинается с geo-0, поэтому добавляем источник
          const key = (deFacto.includes(geo) ? "osm-" : "atlas-") + geo.rsmKey;
          return { key, geo, zone, entry: zone ? null : lookup(geo) };
        })
        .sort((a, b) => layer(a) - layer(b)),
    [world, deFacto, lookup],
  );

  // Место значка и подписи. Если у записи два контура (Австралия), берём больший
  const spots = useMemo(() => {
    const best = new Map<VisaEntry, { at: [number, number]; size: number; area: number }>();
    for (const { geo, entry } of lands) {
      if (!entry) continue;
      const area = geoArea(geo);
      if ((best.get(entry)?.area ?? -1) >= area) continue;
      const shape = largest(geo);
      best.set(entry, { at: geoCentroid(shape) as [number, number], size: sizeOf(shape), area });
      shapes.set(entry.country, geo);
    }
    for (const e of entries) if (e.point) best.set(e, { at: e.point, size: 0, area: 0 });
    return [...best].map(([entry, spot]) => ({ entry, ...spot }));
  }, [lands, entries, shapes]);

  const fade = (e: VisaEntry | null) => (filter && e?.category !== filter ? FADED : 1);
  const events = (target: Selected, label: string) => ({
    role: "button",
    tabIndex: 0,
    "aria-label": label,
    onClick: () => onSelect(target),
    onKeyDown: (ev: KeyboardEvent) => {
      if (ev.key !== "Enter" && ev.key !== " ") return;
      ev.preventDefault();
      onSelect(target);
    },
    onMouseMove: (ev: MouseEvent) => onHover(target, ev),
    onMouseLeave: () => onHover(null),
  });

  const isLarge = (size: number) => size / px > 6;
  const scale = px * (zoom < 2.2 ? 0.8 : 1.15);
  /** Размер узоров прежнего слоя, пока новый проявляется */
  const [before, setBefore] = useState(scale);
  const labels = placeLabels(spots, px, selected);
  const gap = 2 * Math.min(3, 1 + zoom * 0.35); // половина уходит под саму территорию
  const dot = pixels < 600 && zoom < 2 ? 0.75 : 1; // на телефоне карта мира мелкая
  return (
    <>
      {/* Новый слой проявляется поверх прежнего, поэтому узоры меняют размер без мигания */}
      {(before === scale ? [scale] : [before, scale]).map((value, i) => (
        <g key={value} className={i ? "appear" : undefined} onAnimationEnd={() => setBefore(scale)}>
          <Paint lands={lands} categories={categories} selected={selected} filter={filter} gap={gap} scale={value} />
        </g>
      ))}

      {lands.map(({ key, geo, zone, entry }) => (
        <path
          key={key}
          d={geo.svgPath!}
          className="land"
          data-name={zone ? ZONE_NAME : entry?.country}
          {...events(
            zone ? "zone" : entry,
            zone
              ? "Россия и Украина, зона войны"
              : `${entry?.name ?? geo.properties?.name}: ${categories[entry?.category ?? "none"].label}`,
          )}
        />
      ))}

      {lands.map(({ key, geo, zone, entry }) =>
        (zone ? selected === "zone" : entry && entry === selected) ? (
          <path key={key} d={geo.svgPath!} className="outline" />
        ) : null,
      )}

      {/* Мелкие страны рисуем кружком, пока не виден контур, территории с особым статусом всегда ромбом */}
      {spots.map(({ entry: e, at, size }) => {
        if (e.zone || (!e.territory_of && isLarge(size))) return null;
        const r = (e.territory_of ? 3.8 : 3.2) * (e === selected ? 1.5 : 1) * dot;
        const look = { fill: categories[e.category].color, stroke: "var(--mark)", strokeWidth: 0.9 };
        return (
          <Marker key={e.country} coordinates={at} opacity={fade(e)}>
            <g className="fixed">
            {e.recognition ? (
              <>
                <circle r={r * 1.45} {...look} fill={SEA} />
                <circle r={r * 0.85} fill="none" stroke={look.fill} strokeWidth={r * 0.55} />
              </>
            ) : e.territory_of ? (
              <path d={`M0 ${-r}L${r} 0L0 ${r}L${-r} 0Z`} {...look} />
            ) : (
              <circle r={r} {...look} />
            )}
            <circle
              r={9}
              className="land"
              data-spot={e.country}
              {...events(e, `${e.name}: ${categories[e.category].label}`)}
              tabIndex={shapes.has(e.country) ? -1 : 0}
            />
            </g>
          </Marker>
        );
      })}

      {pin && (
        <Marker coordinates={pin}>
          <g className="fixed" fill="none">
            <circle r={14} stroke="var(--panel)" strokeWidth={6} />
            <circle r={14} stroke={INK} strokeWidth={2} />
          </g>
        </Marker>
      )}

      <g className="labels" pointerEvents="none" aria-hidden>
        {labels.map(({ entry: e, at, dx, dy }) => (
          <Marker key={e.country} coordinates={at} opacity={fade(e)}>
            <text x={dx} y={dy} className="fixed label">
              {e.name}
            </text>
          </Marker>
        ))}
      </g>
    </>
  );
});

interface Land {
  key: string;
  geo: Feature<Geometry> & { svgPath: string | null };
  zone: boolean;
  entry: VisaEntry | null;
}

/** Заливка всех стран с узором заданного размера */
const Paint = memo(function Paint({ lands, categories, selected, filter, gap, scale }: {
  lands: Land[];
  categories: Categories;
  selected: Selected;
  filter: Category | null;
  gap: number;
  scale: number;
}) {
  const id = useId();
  return (
    <>
      <PatternDefs id={id} categories={categories} scale={scale} />
      {lands.map(({ key, geo, zone, entry }) => {
        const d = geo.svgPath!;
        const active = zone ? selected === "zone" : entry !== null && entry === selected;
        const category = entry?.category ?? "none";
        const pattern = entry?.pattern ?? 0;
        const opacity = zone ? 1 : active || category === "home" ? 0.66 : BASE_OPACITY[pattern];
        return (
          <g key={key}>
            {/* Непрозрачная подложка закрывает прежний слой. У спорной территории она шире и отделяет её от соседей */}
            <path
              d={d}
              fill={SEA}
              {...(entry?.recognition && { stroke: SEA, strokeWidth: gap, strokeLinejoin: "round", vectorEffect: "non-scaling-stroke" })}
            />
            <g opacity={filter && entry?.category !== filter ? FADED : undefined}>
              <path d={d} fill={zone ? ZONE_COLOR : categories[category].color} fillOpacity={opacity} />
              <path d={d} fill={zone ? zoneUrl(id) : patternUrl(id, category, pattern)} />
            </g>
          </g>
        );
      })}
    </>
  );
});
