import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { DISPUTED_PATTERN, assignPatterns, borders } from "./patterns.mjs";

const read = (p) => JSON.parse(readFileSync(new URL("../../data/" + p, import.meta.url), "utf8"));
const { _meta, entries } = read("visa/ru-tourist.json");
const topology = read("geo/countries-50m.json");
const shapes = topology.objects.countries.geometries;
const deFacto = read("geo/de-facto-osm.geojson").features;
const get = (country) => entries.find((e) => e.country === country);

test("у каждой записи есть русское имя, режим, категория и источник", () => {
  for (const e of entries) {
    assert.match(e.name, /[А-Яа-яЁё]/, e.country);
    assert.match(e.requirement, /[А-Яа-яЁё]/, e.country);
    assert.ok(_meta.categories[e.category], `${e.country}: ${e.category}`);
    assert.ok(e.sources.length > 0 && e.sources.every((s) => s.url.startsWith("https://")), e.country);
    assert.equal(new Set(e.sources.map((x) => x.url)).size, e.sources.length, e.country);
    assert.match(e.checked, /^\d{4}-\d\d-\d\d$/, e.country);
  }
});

test("коды и имена не повторяются", () => {
  const codes = entries.map((e) => e.iso_numeric).filter(Boolean);
  assert.equal(new Set(codes).size, codes.length);
  assert.equal(new Set(entries.map((e) => e.name)).size, entries.length);
});

test("у каждого контура, кроме чёрной зоны и Антарктиды, есть запись", () => {
  const codes = new Set(entries.map((e) => e.iso_numeric));
  const atlas = new Set(entries.map((e) => e.atlas_name));
  const lost = shapes.filter((g) => g.id !== "010" && g.properties.name !== "Russia and Ukraine" && !codes.has(g.id) && !atlas.has(g.properties.name));
  assert.deepEqual(lost.map((g) => g.properties.name), []);
  for (const f of deFacto) assert.ok(get(f.properties.name), f.properties.name);
});

test("Россия, Украина и Крым входят в один контур", () => {
  const names = shapes.map((g) => g.properties.name);
  assert.ok(names.includes("Russia and Ukraine"));
  for (const n of ["Russia", "Ukraine", "Crimea"]) assert.ok(!names.includes(n), n);
  assert.deepEqual(entries.filter((e) => e.zone).map((e) => e.country), ["Ukraine", "Crimea"]);
});

test("спорные территории отмечены, Израиль нет", () => {
  const marked = entries.filter((e) => e.recognition);
  assert.equal(marked.length, 10);
  const names = new Set([...shapes, ...deFacto].map((g) => g.properties.name));
  for (const e of marked) assert.ok(names.has(e.atlas_name ?? e.country), e.country);
  assert.equal(get("Israel").recognition, undefined);
});

test("красный и тёмно-красный всегда объяснены", () => {
  for (const e of entries.filter((x) => ["visa_strict", "refused"].includes(x.category))) {
    assert.ok(e.explanation, e.country);
  }
});

test("страны, куда попадают только через Шенген, не мягче Шенгена", () => {
  for (const c of ["Andorra", "Monaco", "San Marino", "Vatican City"]) {
    assert.equal(get(c).category, get("France").category, c);
  }
});

test("территории закрашены по стране, которая выдаёт визу", () => {
  for (const [t, c] of [["Greenland", "Denmark"], ["Faeroe Is.", "Denmark"], ["Fr. Polynesia", "France"], ["Réunion", "France"], ["Gibraltar", "Spain"]]) {
    assert.equal(get(t).category, get(c).category, t);
    assert.ok(get(t).territory_of, t);
  }
});

test("у каждой записи есть место на карте", () => {
  const ids = new Set(shapes.map((g) => g.id).filter(Boolean));
  const names = new Set([...shapes, ...deFacto].map((g) => g.properties.name));
  const lost = entries.filter((e) => !e.zone && !e.point && !ids.has(e.iso_numeric) && !names.has(e.atlas_name ?? e.country));
  assert.deepEqual(lost.map((e) => e.country), []);
});

test("кто не выдаёт туристические визы, тот тёмно-красный", () => {
  for (const e of entries.filter((x) => x.tourist_visa)) {
    assert.equal(e.category, e.tourist_visa === "issued" ? "visa_strict" : "refused", e.country);
  }
});

test("у соседних стран разные узоры, кольца только у спорных территорий", () => {
  const patterns = assignPatterns(topology, entries);
  const { near } = borders(topology, entries);
  let pairs = 0;
  near.forEach((list, i) => {
    for (const j of list) {
      if (j < i) continue;
      pairs++;
      assert.notEqual(patterns[i], patterns[j], `${entries[i].name} и ${entries[j].name}`);
    }
  });
  assert.ok(pairs > 250, `мало соседей: ${pairs}`);
  entries.forEach((e, i) => assert.equal(patterns[i] === DISPUTED_PATTERN, Boolean(e.recognition), e.name));
});

test("текст на цвете категории читается", () => {
  const light = (hex) => {
    const [r, g, b] = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  for (const [id, c] of Object.entries(_meta.categories)) {
    for (const pair of [[c.color, c.ink], [c.color_dark, c.ink_dark]]) {
      const [a, b] = pair.map(light).sort((x, y) => y - x);
      assert.ok((a + 0.05) / (b + 0.05) >= 4.5, `${id}: ${pair}`);
    }
  }
});
