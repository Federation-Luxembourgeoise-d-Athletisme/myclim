/**
 * Animation › Records : tables de records et de minima (collection
 * referenceRecords, un document par table) et comparaison avec ce que la
 * recherche a trouvé (/api/records). Fonctions pures.
 *
 * Table : { id, kind: "world"|"area"|"nation"|"standard", category:
 *   "senior"|"u23"|"u20"|"u18", area?, nation?, name?, source, sourceUrl,
 *   sourceDate, records: { "60m|W": { mark, athlete, nation, date, place, … } } }
 */
import { canonicalDiscipline } from "./statistics-levels.js";
import { findNation, normalizeNoc } from "./record-nations.js";

export const RECORD_EVENTS = [
  { key: "60m", fr: "60 m", en: "60 m" },
  { key: "60mhurdles", fr: "60 m haies", en: "60 m hurdles" },
  { key: "200m", fr: "200 m", en: "200 m" },
  { key: "400m", fr: "400 m", en: "400 m" },
  { key: "800m", fr: "800 m", en: "800 m" },
  { key: "1000m", fr: "1000 m", en: "1000 m" },
  { key: "1500m", fr: "1500 m", en: "1500 m" },
  { key: "mile", fr: "Mile", en: "Mile" },
  { key: "3000m", fr: "3000 m", en: "3000 m" },
  { key: "highjump", fr: "Hauteur", en: "High jump", field: true },
  { key: "polevault", fr: "Perche", en: "Pole vault", field: true },
  { key: "longjump", fr: "Longueur", en: "Long jump", field: true },
  { key: "triplejump", fr: "Triple saut", en: "Triple jump", field: true },
  { key: "shotput", fr: "Poids", en: "Shot put", field: true },
];
const EVENTS_BY_KEY = new Map(RECORD_EVENTS.map((event) => [event.key, event]));

export const RECORD_CATEGORIES = [
  { value: "senior", fr: "Senior", en: "Senior" },
  { value: "u23", fr: "U23", en: "U23" },
  { value: "u20", fr: "U20", en: "U20" },
  { value: "u18", fr: "U18", en: "U18" },
];

export const RECORD_AREAS = [
  { value: "europe", fr: "Europe", en: "Europe", short: "ER" },
  { value: "africa", fr: "Afrique", en: "Africa", short: "AfR" },
  { value: "asia", fr: "Asie", en: "Asia", short: "AsR" },
  { value: "nacac", fr: "Amérique du Nord, centrale et Caraïbes", en: "North, Central America & Caribbean", short: "NACAC" },
  { value: "southamerica", fr: "Amérique du Sud", en: "South America", short: "SAmR" },
  { value: "oceania", fr: "Océanie", en: "Oceania", short: "OcR" },
];

/** « 1 Mile », « 400 m sh », « 60 m Hürden »… → clé d'épreuve suivie ici, sinon "". */
export function recordEventKey(label) {
  const text = String(label || "").replace(/\(indoor\)|\bsh\b|short track/gi, "").trim();
  if (/walk|marche/i.test(text)) return "";
  if (/^(1 |one )?mile\b/i.test(text)) return "mile";
  const key = canonicalDiscipline(text);
  return EVENTS_BY_KEY.has(key) ? key : "";
}

export function isFieldKey(key) {
  return Boolean(EVENTS_BY_KEY.get(String(key).split("|")[0])?.field);
}

/** « 1:42.67 » → 102.67 ; « 8,95 » → 8.95 ; illisible → null. */
export function recordValue(mark) {
  const match = String(mark || "").replace(",", ".").trim().match(/^\d+(?::\d+)*(?:\.\d+)?/);
  if (!match) return null;
  const value = match[0].split(":").reduce((total, part) => total * 60 + Number(part), 0);
  return value > 0 ? value : null;
}

export function isBetterMark(a, b, field) {
  const x = recordValue(a);
  const y = recordValue(b);
  if (x == null || y == null) return false;
  return field ? x > y : x < y;
}

export function setLabel(set, language = "fr") {
  const fr = language === "fr";
  const category = set.category && set.category !== "senior" ? ` ${set.category.toUpperCase()}` : "";
  if (set.kind === "world") return `${fr ? "Monde" : "World"}${category}`;
  if (set.kind === "area") {
    const area = RECORD_AREAS.find((a) => a.value === set.area);
    return `${area ? (fr ? area.fr : area.en) : set.area}${category}`;
  }
  if (set.kind === "nation") return `${nationName(set.nation, language)}${category}`;
  return set.name || (fr ? "Minima" : "Standards");
}

export function nationName(code, language = "fr") {
  const nation = findNation(code);
  if (!nation) return code || "";
  const iso = ISO2[nation.code];
  if (language === "fr" && iso) {
    try { return new Intl.DisplayNames(["fr"], { type: "region" }).of(iso) || nation.name; } catch { /* nom anglais */ }
  }
  return nation.name;
}

// Code sportif → code ISO à deux lettres, pour le nom français du pays.
const ISO2 = Object.fromEntries(("ALB:AL ALG:DZ AND:AD ARG:AR ARM:AM AUS:AU AUT:AT AZE:AZ BAH:BS BAR:BB BDI:BI BEL:BE BEN:BJ BER:BM BIH:BA BLR:BY BOT:BW BRA:BR BRN:BH BUL:BG BUR:BF CAN:CA CHI:CL CHN:CN CIV:CI CMR:CM COD:CD COL:CO CPV:CV CRO:HR CUB:CU CYP:CY CZE:CZ DEN:DK DJI:DJ DOM:DO ECU:EC EGY:EG ERI:ER ESP:ES EST:EE ETH:ET FIN:FI FRA:FR GAB:GA GAM:GM GBR:GB GEO:GE GER:DE GHA:GH GRE:GR GRN:GD HAI:HT HUN:HU INA:ID IND:IN IRI:IR IRL:IE ISL:IS ISR:IL ITA:IT JAM:JM JPN:JP KAZ:KZ KEN:KE KOS:XK KSA:SA KUW:KW LAT:LV LBA:LY LBR:LR LIE:LI LTU:LT LUX:LU MAR:MA MDA:MD MEX:MX MKD:MK MLI:ML MLT:MT MNE:ME MON:MC MRI:MU NAM:NA NED:NL NGR:NG NOR:NO NZL:NZ PER:PE POL:PL POR:PT PUR:PR QAT:QA ROU:RO RSA:ZA RUS:RU RWA:RW SEN:SN SKN:KN SLO:SI SMR:SM SOM:SO SRB:RS SRI:LK SUD:SD SUI:CH SVK:SK SWE:SE TAN:TZ TOG:TG TTO:TT TUN:TN TUR:TR UGA:UG UKR:UA URU:UY USA:US UZB:UZ VEN:VE ZAM:ZM ZIM:ZW").split(" ").map((pair) => pair.split(":")));

/** Drapeau en émoji (« LUX » ou « DEU » → 🇱🇺, 🇩🇪), "" si le pays n'est pas connu. */
export function nationFlag(code) {
  const iso = ISO2[findNation(code)?.code];
  return iso ? String.fromCodePoint(...[...iso].map((letter) => 0x1F1E6 + letter.charCodeAt(0) - 65)) : "";
}

/** Pays connus des engagés (codes sportifs), le Luxembourg toujours compris. */
export function entryNations(athletes) {
  const codes = new Set(["LUX"]);
  for (const athlete of athletes || []) {
    if (athlete.staffRole || String(athlete.status || "").toLowerCase() === "out") continue;
    const nation = findNation(athlete.nationality);
    if (nation) codes.add(nation.code);
  }
  return [...codes].sort();
}

const SAME_FIELDS = ["mark", "athlete", "date"];

/**
 * Ce que la recherche changerait : nouvelles lignes et lignes différentes.
 * `checked` : cochée d'avance, sauf si la ligne a été corrigée à la main ou si
 * la marque trouvée est moins bonne que l'actuelle (source en retard).
 */
export function diffRecordSets(currentSets, foundSets) {
  const current = new Map(currentSets.map((set) => [set.id, set]));
  const changes = [];
  for (const found of foundSets) {
    const known = current.get(found.id)?.records || {};
    for (const [key, next] of Object.entries(found.records)) {
      const previous = known[key] || null;
      if (previous && SAME_FIELDS.every((field) => (previous[field] || "") === (next[field] || ""))) continue;
      const worse = Boolean(previous) && isBetterMark(previous.mark, next.mark, isFieldKey(key));
      const manual = Boolean(previous?.manual);
      changes.push({ id: `${found.id}|${key}`, set: found, key, previous, next, worse, manual, checked: !worse && !manual });
    }
  }
  return changes;
}

/** Tables à enregistrer, avec seulement les changements acceptés. */
export function applyRecordChanges(currentSets, foundSets, accepted) {
  const current = new Map(currentSets.map((set) => [set.id, set]));
  return foundSets.map((found) => {
    const records = { ...(current.get(found.id)?.records || {}) };
    for (const change of accepted) if (change.set.id === found.id) records[change.key] = change.next;
    return { ...found, records };
  }).filter((set) => Object.keys(set.records).length);
}

/** Catégories d'âge World Athletics de la saison : U18, U20, U23 (âge au 31/12). */
export function ageCategories(birthYear, year) {
  const age = Number(year) - Number(birthYear);
  if (!Number(birthYear) || !(age > 0)) return [];
  return [age <= 17 && "u18", age <= 19 && "u20", age <= 22 && "u23"].filter(Boolean);
}

/** Lignes d'une épreuve pour une fiche speaker, du monde aux minima. */
export function recordsForSheet(sets, sheet, year) {
  const competitors = sheet.entries.filter((entry) => !entry.pacer).map((entry) => entry.athlete);
  const nations = competitors.map((athlete) => findNation(athlete.nationality)).filter(Boolean);
  const areas = new Set(["europe", ...nations.map((nation) => nation.area)]);
  const ages = new Set(competitors.flatMap((athlete) => ageCategories(athlete.birthYear, year)));
  const luxAges = new Set(competitors.filter((athlete) => normalizeNoc(athlete.nationality) === "LUX").flatMap((athlete) => ageCategories(athlete.birthYear, year)));
  return sortSets(sets)
    .filter((set) => {
      if (set.kind === "world") return set.category === "senior" || ages.has(set.category);
      if (set.kind === "area") return areas.has(set.area);
      if (set.kind === "nation") return set.nation === "LUX" && (set.category === "senior" || luxAges.has(set.category));
      return true;
    })
    .map((set) => ({ set, record: set.records?.[sheet.key] || null }))
    .filter((row) => row.record?.mark);
}

const KIND_ORDER = ["world", "area", "nation", "season", "standard"];
const CATEGORY_ORDER = RECORD_CATEGORIES.map((category) => category.value);

export function sortSets(sets) {
  return [...sets].sort((a, b) =>
    KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)
    || RECORD_AREAS.findIndex((area) => area.value === a.area) - RECORD_AREAS.findIndex((area) => area.value === b.area)
    || Number(b.nation === "LUX") - Number(a.nation === "LUX")
    || String(a.nation || a.name || "").localeCompare(String(b.nation || b.name || ""))
    || CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category));
}
