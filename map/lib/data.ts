import isoCountries from "i18n-iso-countries";
import ruLocale from "i18n-iso-countries/langs/ru.json";

isoCountries.registerLocale(ruLocale);

export type Category =
  | "visa_free"
  | "free_movement"
  | "visa_consulate"
  | "visa_strict"
  | "refused"
  | "none";

export interface Perk {
  text: string;
  source: string;
  status: string;
}

export interface VisaEntry {
  kind: "country" | "territory";
  country: string;
  iso_numeric: string | null;
  atlas_name: string | null;
  geo_source: string | null;
  category: Category;
  color: string;
  label: string;
  requirement: string;
  stay: string | null;
  explanation: string | null;
  link: string;
  checked: string;
  status: string;
  perks?: Perk[];
}

export interface VisaData {
  _meta: { retrieved_at: string; citizenship: string; note: string };
  entries: VisaEntry[];
}

export const RUSSIA_ID = "643";
export const RUSSIA_COLOR = "#1e3a8a";
export const ANTARCTICA_ID = "010";
export const NONE_COLOR = "#cbd5e1";

const RU_OVERRIDES: Record<string, string> = {
  "People's Republic of China": "Китай",
  Palestine: "Палестина",
  Abkhazia: "Абхазия",
  "South Ossetia": "Южная Осетия",
  Transnistria: "Приднестровье",
  Kosovo: "Косово",
  "Northern Cyprus": "Северный Кипр",
  Somaliland: "Сомалиленд",
  "Sahrawi Arab Democratic Republic": "Западная Сахара (САДР)",
  Tuvalu: "Тувалу",
};

export function ruName(e: VisaEntry): string {
  if (RU_OVERRIDES[e.country]) return RU_OVERRIDES[e.country];
  if (e.iso_numeric) {
    const n = isoCountries.getName(e.iso_numeric, "ru");
    if (n) return n;
  }
  return e.country;
}

export interface Index {
  byIso: Map<string, VisaEntry>;
  byAtlas: Map<string, VisaEntry>;
  all: VisaEntry[];
}

export function buildIndex(data: VisaData): Index {
  const byIso = new Map<string, VisaEntry>();
  const byAtlas = new Map<string, VisaEntry>();
  for (const e of data.entries) {
    if (e.iso_numeric && !byIso.has(e.iso_numeric)) byIso.set(e.iso_numeric, e);
    if (e.atlas_name) byAtlas.set(e.atlas_name, e);
  }
  return { byIso, byAtlas, all: data.entries };
}

interface GeoLike {
  id?: string | number;
  properties?: { name?: string } | null;
}

// Сначала по ISO-коду, потом по имени: у Косова, Северного Кипра и Сомалиленда кода нет
export function entryForGeo(geo: GeoLike, idx: Index): VisaEntry | null {
  const id = geo.id != null ? String(geo.id) : null;
  const name = geo.properties?.name ?? null;
  return (id && idx.byIso.get(id)) || (name && idx.byAtlas.get(name)) || null;
}
