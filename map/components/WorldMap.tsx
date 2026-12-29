"use client";

import { geoArea, geoBounds, geoCentroid, geoNaturalEarth1, geoPath } from "d3-geo";
import type { Feature, Geometry, Polygon } from "geojson";
import { memo, useMemo, type KeyboardEvent, type MouseEvent } from "react";
import { ComposableMap, Marker, ZoomableGroup, useGeographies } from "react-simple-maps";
import { BASE_OPACITY, PatternDefs, ZONE_PATTERN, patternUrl } from "@/components/Patterns";
import {
  ANTARCTICA_ID,
  ZONE_COLOR,
  ZONE_NAME,
  type Category,
  type CategoryInfo,
  type Lookup,
  type VisaEntry,
} from "@/lib/data";

export interface View {
  center: [number, number];
  zoom: number;
}
export type Selected = VisaEntry | "zone" | null;
/** Контур страны, нужен поиску, чтобы навести на неё карту */
export type Shapes = Map<VisaEntry, Feature<Geometry>>;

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

// Порядок слоёв: зона, страны, спорные территории. Верхние перекрывают нижние своим просветом
const layer = (l: { zone: boolean; entry: VisaEntry | null }) => (l.zone ? 0 : l.entry?.recognition ? 2 : 1);

// Размер контура на карте мира в единицах viewBox
const project = geoNaturalEarth1().scale(145);
const worldPath = geoPath(project);
function sizeOf(shape: Feature<Geometry>): number {
  const [[x0, y0], [x1, y1]] = worldPath.bounds(shape);
  return Math.max(x1 - x0, y1 - y0);
}

export function viewOf(geo: Feature<Geometry>): View {
  const shape = largest(geo);
  const [[w, s], [e, n]] = geoBounds(shape);
  const width = e >= w ? e - w : e + 360 - w;
  const span = Math.max(width / 2, n - s, 0.5);
  return { center: geoCentroid(shape) as [number, number], zoom: Math.min(60, Math.max(1.5, 50 / span)) };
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

interface Props {
  entries: VisaEntry[];
  categories: Record<Category, CategoryInfo>;
  lookup: Lookup;
  shapes: Shapes;
  height: number;
  /** Ширина карты на экране в пикселях */
  pixels: number;
  view: View;
  selected: Selected;
  filter: Category | null;
  pin: [number, number] | null;
  onSelect: (s: Selected) => void;
  onHover: (s: Selected, ev?: MouseEvent) => void;
  onView: (v: View) => void;
}

function WorldMap({ height, view, onView, ...rest }: Props) {
  return (
    <ComposableMap
      projection="geoNaturalEarth1"
      projectionConfig={{ scale: 145, center: [0, 12] }}
      width={WIDTH}
      height={height}
      className="map"
      role="group"
      aria-label="Карта мира, страны закрашены по сложности въезда"
    >
      <ZoomableGroup
        center={view.center}
        zoom={view.zoom}
        minZoom={1}
        maxZoom={MAX_ZOOM}
        translateExtent={[
          [0, 0],
          [WIDTH, height],
        ]}
        onMoveEnd={(p) => p.coordinates && p.zoom && onView({ center: p.coordinates, zoom: p.zoom })}
      >
        <Layers {...rest} zoom={view.zoom} />
      </ZoomableGroup>
    </ComposableMap>
  );
}
export default memo(WorldMap);

function Layers({
  entries, categories, lookup, shapes, pixels, zoom, selected, filter, pin, onSelect, onHover,
}: Omit<Props, "height" | "view" | "onView"> & { zoom: number }) {
  const { geographies: world } = useGeographies({ geography: FILES[0] });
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
      shapes.set(entry, geo);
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
  const labels = placeLabels(spots, px, selected);
  const gap = 2 * px * Math.min(3, 1 + zoom * 0.35); // половина уходит под саму территорию
  const dot = pixels < 600 && zoom < 2 ? 0.75 : 1; // на телефоне карта мира мелкая
  return (
    <>
      <PatternDefs categories={categories} scale={px * (zoom < 2.2 ? 0.8 : 1.15)} />
      {lands.map(({ key, geo, zone, entry }) => {
        const d = geo.svgPath!;
        const active = zone ? selected === "zone" : entry !== null && entry === selected;
        const category = entry?.category ?? "none";
        const { color } = categories[category];
        const name = zone ? "Россия и Украина, зона войны" : `${entry?.name ?? geo.properties?.name}: ${categories[category].label}`;
        return (
          <g key={key}>
            {/* Спорную территорию отделяет от соседей просвет */}
            {entry?.recognition && <path d={d} fill={SEA} stroke={SEA} strokeWidth={gap} strokeLinejoin="round" />}
            {!entry?.recognition && active && <path d={d} fill={SEA} />}
            <g opacity={zone && filter ? FADED : zone ? 1 : fade(entry)}>
              <path d={d} fill={zone ? ZONE_COLOR : color} fillOpacity={zone ? 1 : active ? 0.66 : BASE_OPACITY[entry?.pattern ?? 0]} />
              <path d={d} fill={zone ? ZONE_PATTERN : patternUrl(category, entry?.pattern ?? 0)} />
            </g>
            <path
              d={d}
              className="land"
              data-name={zone ? ZONE_NAME : entry?.country}
              {...events(zone ? "zone" : entry, name)}
            />
          </g>
        );
      })}

      {lands.map(({ key, geo, zone, entry }) =>
        (zone ? selected === "zone" : entry && entry === selected) ? (
          <path key={key} d={geo.svgPath!} className="outline" />
        ) : null,
      )}

      {/* Мелкие страны рисуем кружком, пока не виден контур, территории с особым статусом всегда ромбом */}
      {spots.map(({ entry: e, at, size }) => {
        if (e.zone || (!e.territory_of && isLarge(size))) return null;
        const r = (e.territory_of ? 3.8 : 3.2) * (e === selected ? 1.5 : 1) * dot * px;
        const look = { fill: categories[e.category].color, stroke: "var(--mark)", strokeWidth: 0.9 * px };
        return (
          <Marker key={e.country} coordinates={at} opacity={fade(e)}>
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
              r={9 * px}
              className="land"
              data-spot={e.country}
              {...events(e, `${e.name}: ${categories[e.category].label}`)}
              tabIndex={shapes.has(e) ? -1 : 0}
            />
          </Marker>
        );
      })}

      {pin && (
        <Marker coordinates={pin}>
          <circle r={14 * px} fill="none" stroke="var(--panel)" strokeWidth={6 * px} />
          <circle r={14 * px} fill="none" stroke={INK} strokeWidth={2 * px} />
        </Marker>
      )}

      <g pointerEvents="none" aria-hidden>
        {labels.map(({ entry: e, at, dx, dy }) => (
          <Marker key={e.country} coordinates={at} opacity={fade(e)}>
            <text x={dx * px} y={dy * px} fontSize={15 * px} strokeWidth={4 * px} className="label">
              {e.name}
            </text>
          </Marker>
        ))}
      </g>
    </>
  );
}
