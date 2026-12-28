// Копирует данные из ../data в public/data. Править нужно только ../data.
import { cpSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const from = fileURLToPath(new URL("../../data/", import.meta.url));
const to = fileURLToPath(new URL("../public/data/", import.meta.url));
mkdirSync(to + "geo", { recursive: true });
cpSync(from + "visa/ru-tourist.json", to + "visa.json");
for (const f of ["countries-50m.json", "de-facto-osm.geojson"]) cpSync(from + "geo/" + f, to + "geo/" + f);
