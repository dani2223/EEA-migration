// Раздаёт странам узоры так, чтобы у соседей по суше они не совпадали.
// Цвет на карте занят визовыми правилами, поэтому страны разделяет узор.
import { geoArea, geoCentroid, geoNaturalEarth1 } from "d3-geo";
import { feature, neighbors } from "topojson-client";

/** Узоры обычных стран: точки, полоски, шашечки, волны, треугольники */
export const PATTERNS = 5;
/** Кольца, только для непризнанных и частично признанных государств */
export const DISPUTED_PATTERN = 5;

const project = geoNaturalEarth1();

function centerOf(shape) {
  const { type, coordinates } = shape.geometry;
  const parts = type === "MultiPolygon" ? coordinates.map((c) => ({ type: "Polygon", coordinates: c })) : [shape.geometry];
  return project(geoCentroid(parts.reduce((a, b) => (geoArea(b) > geoArea(a) ? b : a))));
}

/** Пары соседей: номер записи → номера записей, с которыми она граничит */
export function borders(topology, entries) {
  const byIso = new Map(entries.flatMap((e, i) => (e.iso_numeric ? [[e.iso_numeric, i]] : [])));
  const byName = new Map(entries.map((e, i) => [e.atlas_name ?? e.country, i]));
  const shapes = topology.objects.countries.geometries;
  const owner = shapes.map((g) => byIso.get(g.id) ?? byName.get(g.properties.name));
  const near = entries.map(() => new Set());
  neighbors(shapes).forEach((list, k) =>
    list.forEach((j) => {
      const [a, b] = [owner[k], owner[j]];
      if (a == null || b == null || a === b) return;
      near[a].add(b);
      near[b].add(a);
    }),
  );
  return { near, owner };
}

export function assignPatterns(topology, entries) {
  const { near, owner } = borders(topology, entries);
  // Страны по обе стороны спорной территории видны рядом, поэтому их тоже разводим
  const apart = near.map((s) => new Set(s));
  entries.forEach((e, i) => {
    if (e.recognition) for (const a of near[i]) for (const b of near[i]) if (a !== b) apart[a].add(b);
  });

  const at = entries.map((e) => (e.point ? project(e.point) : null));
  topology.objects.countries.geometries.forEach((g, k) => {
    if (owner[k] != null) at[owner[k]] ??= centerOf(feature(topology, g));
  });

  const result = entries.map((e) => (e.recognition ? DISPUTED_PATTERN : -1));
  const used = Array(PATTERNS).fill(0);
  const taken = (i) => new Set([...apart[i]].map((j) => result[j]).filter((p) => p >= 0 && p < PATTERNS));
  const queue = new Set([...entries.keys()].filter((i) => result[i] < 0));
  while (queue.size) {
    // Первой красим страну, у которой осталось меньше всего вариантов
    const i = [...queue].reduce((a, b) => {
      const d = taken(b).size - taken(a).size || apart[b].size - apart[a].size;
      return d > 0 ? b : a;
    });
    queue.delete(i);
    const busy = taken(i);
    const close = (p) =>
      at.filter((c, j) => c && at[i] && result[j] === p && Math.hypot(c[0] - at[i][0], c[1] - at[i][1]) < 25).length;
    const [best] = [...Array(PATTERNS).keys()]
      .filter((p) => !busy.has(p))
      .sort((a, b) => close(a) - close(b) || used[a] - used[b]);
    if (best == null) throw new Error(`Не хватило узоров: ${entries[i].name}`);
    result[i] = best;
    used[best]++;
  }
  return result;
}
