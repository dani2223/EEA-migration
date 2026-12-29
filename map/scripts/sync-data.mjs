// Копирует данные из ../data в public/data и раздаёт странам узоры. Править нужно только ../data.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { assignPatterns } from "./patterns.mjs";

const from = fileURLToPath(new URL("../../data/", import.meta.url));
const to = fileURLToPath(new URL("../public/data/", import.meta.url));
const read = (p) => JSON.parse(readFileSync(from + p, "utf8"));

mkdirSync(to + "geo", { recursive: true });
for (const f of ["countries-50m.json", "de-facto-osm.geojson"]) cpSync(from + "geo/" + f, to + "geo/" + f);

const visa = read("visa/ru-tourist.json");
const patterns = assignPatterns(read("geo/countries-50m.json"), visa.entries);
visa.entries.forEach((e, i) => (e.pattern = patterns[i]));
writeFileSync(to + "visa.json", JSON.stringify(visa));
