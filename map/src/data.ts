import isoCountries from "i18n-iso-countries";
import ruLocale from "i18n-iso-countries/langs/ru.json";

isoCountries.registerLocale(ruLocale);

export type Category =
  | "visa_free"
  | "visa_free_conditional"
  | "evisa_or_on_arrival"
  | "visa_required"
  | "visa_required_conditional"
  | "visa_required_privileges"
  | "entry_refused"
  | "free_movement"
  | "undefined";

export interface VisaEntry {
  country: string;
  iso_numeric: string | null;
  atlas_name: string | null;
  geo_source?: string | null;
  category: Category;
  wiki_template: string | null;
  requirement: string;
  stay: string | null;
  notes?: string | null;
  group?: string;
}

export interface VisaData {
  _meta: { retrieved_at: string; source: string; citizenship: string };
  countries: VisaEntry[];
  territories: VisaEntry[];
}

// Цвета: зелёный, тёмно-зелёный, тёмно-жёлтый (виза через посольство с льготами), красный (обычная виза), тёмно-красный (въезд запрещён), серый
export const CATEGORY: Record<Category, { label: string; color: string }> = {
  visa_free: { label: "Безвиз", color: "#22c55e" },
  visa_free_conditional: { label: "Безвиз при условиях", color: "#22c55e" },
  evisa_or_on_arrival: { label: "Электронная виза или виза по прибытии", color: "#22c55e" },
  free_movement: { label: "Свободное передвижение", color: "#15803d" },
  visa_required_privileges: { label: "Виза нужна, есть льготы для граждан РФ", color: "#ca8a04" },
  visa_required_conditional: { label: "Виза нужна (стандартные требования)", color: "#ef4444" },
  visa_required: { label: "Виза нужна", color: "#ef4444" },
  entry_refused: { label: "Въезд запрещён", color: "#991b1b" },
  undefined: { label: "Режим не определён в источнике", color: "#cbd5e1" },
};

export const NONE_COLOR = "#cbd5e1";
export const RUSSIA_ID = "643";
export const RUSSIA_COLOR = "#1e3a8a";
export const ANTARCTICA_ID = "010";

const RU_OVERRIDES: Record<string, string> = {
  "People's Republic of China": "Китай",
  "Palestine": "Палестина",
  "Abkhazia": "Абхазия",
  "South Ossetia": "Южная Осетия",
  "Transnistria": "Приднестровье",
  "Kosovo": "Косово",
  "Northern Cyprus": "Северный Кипр",
  "Somaliland": "Сомалиленд",
  "Sahrawi Arab Democratic Republic": "Западная Сахара (САДР)",
  "Tuvalu": "Тувалу",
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
  byName: Map<string, VisaEntry>;
  all: VisaEntry[];
}

export function buildIndex(data: VisaData): Index {
  const byIso = new Map<string, VisaEntry>();
  const byAtlas = new Map<string, VisaEntry>();
  const byName = new Map<string, VisaEntry>();
  const all = [...data.countries, ...data.territories];
  for (const e of all) {
    if (e.iso_numeric && !byIso.has(e.iso_numeric)) byIso.set(e.iso_numeric, e);
    if (e.atlas_name) byAtlas.set(e.atlas_name, e);
    byName.set(e.country, e);
  }
  return { byIso, byAtlas, byName, all };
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

export function colorForEntry(e: VisaEntry | null): string {
  return e ? CATEGORY[e.category].color : NONE_COLOR;
}
