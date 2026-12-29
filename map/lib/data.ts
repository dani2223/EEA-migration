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
  name: string;
  aliases?: string[];
  iso_numeric: string | null;
  atlas_name: string | null;
  geo_source: string | null;
  category: Category;
  disputed?: boolean;
  /** Государство, которое не признают (none) или признают не все (partial) */
  recognition?: "none" | "partial" | "disputed";
  /** Входит в чёрную зону без своего контура */
  zone?: boolean;
  /** Страна, которой принадлежит территория с особым статусом */
  territory_of?: string;
  /** Выдают ли россиянам обычные туристические визы */
  tourist_visa?: "issued" | "not_issued";
  /** Координаты, если своего контура нет */
  point?: [number, number];
  requirement: string;
  stay: string | null;
  explanation: string | null;
  perks?: Perk[];
  sources: { title: string; url: string }[];
  checked: string;
  status: string;
  /** Номер узора, его раздаёт scripts/patterns.mjs */
  pattern: number;
}

export interface CategoryInfo {
  color: string;
  /** Цвет текста на фоне color */
  ink: string;
  /** Те же цвета для тёмной темы */
  color_dark: string;
  ink_dark: string;
  label: string;
  sub: string;
  verdict: string;
}

export interface VisaData {
  _meta: {
    retrieved_at: string;
    categories: Record<Category, CategoryInfo>;
  };
  entries: VisaEntry[];
}

/** Общий контур России и Украины без границы между ними */
export const ZONE_NAME = "Russia and Ukraine";
export const ZONE_COLOR = "var(--zone)"; // задан в globals.css для обеих тем
export const ANTARCTICA_ID = "010";

export interface GeoLike {
  id?: string | number;
  properties?: { name?: string } | null;
}

export type Lookup = (geo: GeoLike) => VisaEntry | null;

// Сначала по ISO-коду, потом по имени: у Косова, Северного Кипра и Сомалиленда кода нет
export function buildLookup(entries: VisaEntry[]): Lookup {
  const byIso = new Map<string, VisaEntry>();
  const byName = new Map<string, VisaEntry>();
  for (const e of entries) {
    if (e.iso_numeric) byIso.set(e.iso_numeric, e);
    byName.set(e.atlas_name ?? e.country, e);
  }
  return (geo) => {
    const name = geo.properties?.name;
    return (geo.id != null && byIso.get(String(geo.id))) || (name && byName.get(name)) || null;
  };
}

const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е").replace(/[-—\s]+/g, " ").trim();

// Сначала названия, которые начинаются с запроса, потом остальные совпадения
export function search(entries: VisaEntry[], query: string, limit = 8): VisaEntry[] {
  const q = norm(query);
  if (q.length < 2) return [];
  const hits: { e: VisaEntry; rank: number }[] = [];
  for (const e of entries) {
    const names = [e.name, e.country, ...(e.aliases ?? [])].map(norm);
    if (names.some((n) => n.startsWith(q))) hits.push({ e, rank: 0 });
    else if (names.some((n) => n.includes(q))) hits.push({ e, rank: 1 });
  }
  return hits
    .sort((a, b) => a.rank - b.rank || a.e.name.localeCompare(b.e.name, "ru"))
    .slice(0, limit)
    .map((h) => h.e);
}

export const ruDate = (iso: string) => iso.split("-").reverse().join(".");
