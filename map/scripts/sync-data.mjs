// Собирает данные карты из ../data в public/data и раздаёт странам узоры. Править нужно только ../data.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { assignPatterns } from "./patterns.mjs";

const from = fileURLToPath(new URL("../../data/", import.meta.url));
const to = fileURLToPath(new URL("../public/data/", import.meta.url));
const read = (p) => JSON.parse(readFileSync(from + p, "utf8"));
const write = (p, data) => writeFileSync(to + p, JSON.stringify(data));

rmSync(to, { recursive: true, force: true });
mkdirSync(to + "geo", { recursive: true });
for (const f of ["countries-50m.json", "de-facto-osm.geojson"]) cpSync(from + "geo/" + f, to + "geo/" + f);

const places = read("places.json");
const patterns = assignPatterns(read("geo/countries-50m.json"), places);
places.forEach((p, i) => (p.pattern = patterns[i]));

const passports = read("passports.json");
write("index.json", { categories: read("categories.json"), places, passports: passports.map(({ file, page, ...p }) => ({ ...p, aliases: places.find((x) => x.country === p.country)?.aliases })) });
// Правила каждого паспорта в своём файле: браузер скачивает только выбранный
for (const { id, file = `wiki/${id}.json` } of passports) write(`visa-${id}.json`, read("visa/" + file));
