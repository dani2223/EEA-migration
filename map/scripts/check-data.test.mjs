import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { DISPUTED_PATTERN, assignPatterns, borders } from "./patterns.mjs";

const read = (p) => JSON.parse(readFileSync(new URL("../../data/" + p, import.meta.url), "utf8"));
const places = read("places.json");
const categories = read("categories.json");
const passports = read("passports.json");
const fileOf = (p) => p.file ?? `wiki/${p.id}.json`;
const rulesOf = (file) => {
  const { entries, _meta } = read("visa/" + file);
  const byCountry = new Map(entries.map((e) => [e.country, { ..._meta.defaults, ...e }]));
  return places.map((p) => ({ ...p, ...byCountry.get(p.country) }));
};
// Общие проверки идут по всем паспортам, проверки содержания по паспорту РФ
const all = passports.map((p) => ({ ...p, entries: rulesOf(fileOf(p)) }));
const entries = all.find((p) => p.id === "ru").entries;
const topology = read("geo/countries-50m.json");
const shapes = topology.objects.countries.geometries;
const deFacto = read("geo/de-facto-osm.geojson").features;
const get = (country) => entries.find((e) => e.country === country);

for (const { name, country, entries, ...passport } of all) {
  test(`${name}: правила есть для каждого места и ни для чего лишнего`, () => {
    const listed = read("visa/" + fileOf(passport)).entries.map((e) => e.country);
    assert.deepEqual([...listed].sort(), places.map((p) => p.country).sort());
  });

  test(`${name}: у записей есть русское имя, режим, категория и источник`, () => {
    for (const e of entries) {
      assert.match(e.name, /[А-Яа-яЁё]/, e.country);
      assert.match(e.requirement, /[А-Яа-яЁё]/, e.country);
      assert.ok(categories[e.category], `${e.country}: ${e.category}`);
      assert.match(e.checked, /^\d{4}-\d\d-\d\d$/, e.country);
      if (e.category === "home") continue;
      assert.ok(e.sources.length > 0 && e.sources.every((s) => s.url.startsWith("https://")), e.country);
      assert.equal(new Set(e.sources.map((x) => x.url)).size, e.sources.length, e.country);
    }
  });

  test(`${name}: своя страна одна`, () => {
    assert.deepEqual(entries.filter((e) => e.category === "home").map((e) => e.country), [country]);
  });

  test(`${name}: строгие категории объяснены, срок от года тёмно-зелёный`, () => {
    for (const e of entries) {
      if (["visa_strict", "refused"].includes(e.category)) assert.ok(e.explanation, e.country);
      // Без визы на год и дольше. Электронная виза на год сюда не входит
      if (e.stay === "1 год" && e.requirement === "Виза не нужна") assert.equal(e.category, "free_movement", e.country);
    }
  });
}

test("паспорта не повторяются, у каждой страны мира он есть", () => {
  assert.equal(new Set(passports.map((p) => p.id)).size, passports.length);
  assert.equal(new Set(passports.map((p) => p.country)).size, passports.length);
  const have = new Set(passports.map((p) => p.country));
  assert.deepEqual(places.filter((p) => p.kind === "country" && !p.recognition && !have.has(p.country)).map((p) => p.country), []);
});

test("правила для признанных стран известны каждому паспорту", () => {
  for (const { id, entries } of all) {
    const lost = entries.filter((e) => e.kind === "country" && !e.recognition && e.category === "none");
    assert.deepEqual(lost.map((e) => `${id}: ${e.country}`), []);
  }
});

test("Крым закрыт во всех собранных файлах", () => {
  for (const { id, entries } of all.filter((p) => p.page)) assert.equal(entries.find((e) => e.country === "Crimea").category, "refused", id);
});

test("граждане ЕЭЗ и Швейцарии свободно передвигаются друг к другу", () => {
  const eea = "Austria Belgium Bulgaria Croatia Cyprus Czech Republic|Denmark Estonia Finland France Germany Greece Hungary Ireland Italy Latvia Liechtenstein Lithuania Luxembourg Malta Netherlands Norway Poland Portugal Romania Slovakia Slovenia Spain Sweden Switzerland";
  const names = [...eea.replace("Czech Republic|", "Czech_Republic ").split(" ").map((c) => c.replace("_", " ")), "Iceland"];
  for (const { country, entries } of all.filter((p) => names.includes(p.country))) {
    const free = new Set(entries.filter((e) => ["free_movement", "home"].includes(e.category)).map((e) => e.country));
    for (const c of names) assert.ok(free.has(c), `${country}: ${c}`);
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
  assert.deepEqual(entries.filter((e) => e.zone).map((e) => e.country), ["Russia", "Ukraine", "Crimea"]);
});

test("спорные территории отмечены, Израиль нет", () => {
  const marked = entries.filter((e) => e.recognition);
  assert.equal(marked.length, 10);
  const names = new Set([...shapes, ...deFacto].map((g) => g.properties.name));
  for (const e of marked) assert.ok(names.has(e.atlas_name ?? e.country), e.country);
  assert.equal(get("Israel").recognition, undefined);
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
  const patterns = assignPatterns(topology, places);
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
  for (const [id, c] of Object.entries(categories)) {
    for (const pair of [[c.color, c.ink], [c.color_dark, c.ink_dark]]) {
      const [a, b] = pair.map(light).sort((x, y) => y - x);
      assert.ok((a + 0.05) / (b + 0.05) >= 4.5, `${id}: ${pair}`);
    }
  }
});
