// Domain labels the UI needs even when /api/meta is older than the vocabulary.
// Source of truth: spec §2 and backend mhs/vocab.py; data/entities.yaml for names.
import type { ActorKind, Layer, Meta } from "./types";

export const LAYER_LABELS: Record<Layer, string> = {
  gemeinden: "Gemeinden",
  landkreis: "Landkreis & Dienste",
  wohlfahrt: "Wohlfahrt & Zivilgesellschaft",
  kirche: "Kirche",
  bezirk: "Bezirk Oberbayern",
  freistaat: "Freistaat Bayern",
  bund: "Bund",
  medien: "Medien & Forschung",
  vergleich: "Vergleichsfälle",
};

export function layerLabel(layer: string | null | undefined, meta: Meta | null): string {
  if (!layer) return "";
  return meta?.layers?.[layer as Layer]?.de ?? LAYER_LABELS[layer as Layer] ?? layer;
}

export const FAMILY_LABELS: Record<string, string> = {
  struktur: "Struktur",
  personal: "Personal",
  bedarf: "Bedarf & Angebot",
  geld: "Geld",
  regeln: "Regeln",
  stimmung: "Stimmung",
};

export function topicLabel(code: string, meta: Meta | null): string {
  return meta?.topics?.[code]?.de ?? code;
}

/** Topic codes grouped by family, if the backend tells us the family; otherwise one group. */
export function topicGroups(meta: Meta | null): { family: string | null; label: string; codes: string[] }[] {
  const topics = meta?.topics ?? {};
  const fam = (code: string): string | null => topics[code]?.family ?? meta?.topic_family?.[code] ?? null;
  const groups = new Map<string | null, string[]>();
  for (const code of Object.keys(topics)) {
    const f = fam(code);
    groups.set(f, [...(groups.get(f) ?? []), code]);
  }
  const order = ["struktur", "personal", "bedarf", "geld", "regeln", "stimmung"];
  return [...groups.entries()]
    .sort(([a], [b]) => (a === null ? 99 : order.indexOf(a)) - (b === null ? 99 : order.indexOf(b)))
    .map(([family, codes]) => ({
      family,
      label: family ? (meta?.families?.[family]?.de ?? FAMILY_LABELS[family] ?? family) : "",
      codes,
    }));
}

export const RELATION_LABELS: Record<string, string> = {
  funding: "Förderung",
  commissioning: "Beauftragung",
  membership: "Mitgliedschaft",
  coordination: "Koordination",
  supervision: "Aufsicht",
  cooperation: "Kooperation",
  consultation: "Beratung",
  transfer: "Übergabe",
};

export function relationLabel(rel: string, meta: Meta | null): string {
  return meta?.relations?.[rel]?.de ?? RELATION_LABELS[rel] ?? rel;
}

export const ACTOR_LABELS: Record<ActorKind, string> = {
  authority: "Behörde",
  provider: "Träger & Dienste",
  forum: "Gremium",
  church: "Kirche",
  funder: "Fördergeber",
  programme: "Programm",
  media: "Medien",
  peer: "Vergleichsfall",
  other: "Sonstige",
};

export function actorLabel(k: string | null | undefined): string {
  if (!k) return ACTOR_LABELS.other;
  return ACTOR_LABELS[k as ActorKind] ?? k;
}

export const ENTITY_KIND_LABELS: Record<string, string> = {
  place: "Ort",
  organisation: "Organisation",
  forum: "Gremium",
  programme: "Programm",
  office: "Amt",
};

export const METHOD_LABELS: Record<string, string> = {
  rss: "RSS",
  page: "Seite",
  query: "Suche",
  diff: "Änderung",
  pdf: "PDF",
  newsletter: "Newsletter",
  api: "API",
  social: "Social Media",
  upload: "Upload",
};

export const COLLECTED_METHODS = ["rss", "page", "query", "diff", "pdf"];

/** The 17 municipalities (closed set), with the spellings sources use for them. */
export const MUNICIPALITIES: { slug: string; name: string; aliases: string[] }[] = [
  { slug: "bad-wiessee", name: "Bad Wiessee", aliases: [] },
  { slug: "bayrischzell", name: "Bayrischzell", aliases: [] },
  { slug: "fischbachau", name: "Fischbachau", aliases: [] },
  { slug: "gmund", name: "Gmund a. Tegernsee", aliases: ["Gmund", "Gmund am Tegernsee"] },
  { slug: "hausham", name: "Hausham", aliases: [] },
  { slug: "holzkirchen", name: "Holzkirchen", aliases: ["Markt Holzkirchen"] },
  { slug: "irschenberg", name: "Irschenberg", aliases: [] },
  { slug: "kreuth", name: "Kreuth", aliases: [] },
  { slug: "miesbach", name: "Miesbach", aliases: ["Stadt Miesbach"] },
  { slug: "otterfing", name: "Otterfing", aliases: [] },
  { slug: "rottach-egern", name: "Rottach-Egern", aliases: [] },
  { slug: "schliersee", name: "Schliersee", aliases: ["Markt Schliersee"] },
  { slug: "tegernsee", name: "Tegernsee", aliases: ["Stadt Tegernsee"] },
  { slug: "valley", name: "Valley", aliases: [] },
  { slug: "waakirchen", name: "Waakirchen", aliases: [] },
  { slug: "warngau", name: "Warngau", aliases: [] },
  { slug: "weyarn", name: "Weyarn", aliases: [] },
];

const norm = (s: string) => s.normalize("NFC").toLocaleLowerCase("de").replace(/\s+/g, " ").trim();

/** Does a source's `places` entry name this municipality (by slug, name or alias)? */
export function placeMatches(place: string, m: (typeof MUNICIPALITIES)[number]): boolean {
  const p = norm(place);
  return p === m.slug || p === norm(m.name) || m.aliases.some((a) => norm(a) === p);
}

/** Display names for place and programme slugs that the calendar carries. */
const SLUG_NAMES: Record<string, string> = {
  ...Object.fromEntries(MUNICIPALITIES.map((m) => [m.slug, m.name])),
  "landkreis-miesbach": "Landkreis Miesbach",
  "tegernseer-tal": "Tegernseer Tal",
  leitzachtal: "Leitzachtal",
  oberland: "Oberland",
  "region-17": "Region 17",
  oberbayern: "Oberbayern",
  bayern: "Bayern",
  "rheinland-pfalz": "Rheinland-Pfalz",
  oesterreich: "Österreich",
  sozialraumlotsen: "Interkommunale Sozialraumlotsen",
  sela: "SeLA",
  pflegesonah: "PflegesoNah",
  leader: "LEADER",
  "esf-plus": "ESF Plus",
  "mobilitaetskonzept-miesbach": "Mobilitätskonzept",
  bergbus: "BergBus",
  grundsicherungsgeld: "Grundsicherungsgeld (SGB II)",
};

export function slugName(slug: string | null | undefined): string {
  if (!slug) return "";
  return SLUG_NAMES[slug] ?? slug;
}

/** Short labels for long seeded actor names in the graph (full name stays in the panel). */
const SHORT: Record<string, string> = {
  "caritas-zentrum-miesbach": "Caritas-Zentrum Miesbach",
  "caritasverband-muenchen-freising": "Caritas München-Freising",
  "fachstelle-soziales-senioren": "Fachstelle Soziales & Senioren",
  "jugendamt-miesbach": "Jugendamt",
  "jobcenter-miesbach": "Jobcenter",
  "pflegestuetzpunkt-miesbach": "Pflegestützpunkt",
  "freistaat-bayern": "Freistaat Bayern",
  stmas: "StMAS",
  stmgp: "StMGP",
  stmfh: "StMFH",
  bmas: "BMAS",
  bmbfsfj: "BMBFSFJ",
  bmg: "BMG",
  "diakonie-rosenheim": "Diakonie Rosenheim",
  "diakonie-jugendhilfe-miesbach": "Diakonie Jugendhilfe",
  "awo-seniorenzentrum-miesbach": "AWO-Seniorenzentrum",
  "hospizkreis-miesbach": "Hospizkreis",
  "erzbistum-muenchen-freising": "Erzbistum München und Freising",
  "pfarrverbaende-dekanat-miesbach": "Pfarrverbände",
  "dekanat-bad-toelz": "Evang. Dekanat Bad Tölz",
  "evang-gemeinden-miesbach": "Evang. Kirchengemeinden",
  "regionalentwicklung-oberland": "Regionalentwicklung Oberland",
  "lokale-projekttraeger": "LEADER-Projektträger",
  mvv: "MVV",
  "statistik-bayern": "Landesamt für Statistik",
  sozialbeirat: "Sozialbeirat",
  "verbund-psychische-gesundheit": "Verbund Psychische Gesundheit",
  jugendhilfeausschuss: "Jugendhilfeausschuss",
  gesundheitsregionplus: "GesundheitsregionPlus",
  "gsv-gremium": "GSV-Gremium (Bezirk)",
  "kreistag-miesbach": "Kreistag",
  "bezirkstag-oberbayern": "Bezirkstag",
  sozialraumlotsen: "Sozialraumlotsen",
  sela: "SeLA",
  pflegesonah: "PflegesoNah",
  "mobilitaetskonzept-miesbach": "Mobilitätskonzept",
  bergbus: "BergBus",
  "gemeindeschwester-plus": "Gemeindeschwester plus",
  "community-nursing": "Community Nursing",
  praeventionsketten: "Präventionsketten",
};

export function shortName(slug: string, name: string): string {
  if (SHORT[slug]) return SHORT[slug];
  const plain = name.replace(/\s*\([^)]*\)\s*/g, " ").trim();
  return plain.length > 30 ? plain.slice(0, 28).trimEnd() + "…" : plain;
}

/**
 * Catalogue and calendar names are written "Publisher — Section". The interface sets such parts
 * apart with a colon, never with a dash.
 */
export function plainName(name: string | null | undefined): string {
  return (name ?? "").replace(/\s+[—–]\s+/g, ": ");
}

/** Only absolute http(s) URLs become links. Feed items, model output and catalogue entries
 * are all outside text; a `javascript:` URL in an href would run on click. */
export function safeUrl(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  // An uploaded PDF is served by this backend, under a path of its own.
  if (/^\/api\/documents\/[0-9a-f-]+\/file$/.test(url)) return url;
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : undefined;
  } catch {
    return undefined;
  }
}
