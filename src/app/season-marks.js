/**
 * Animation › En direct : repères de la saison en salle (listes World Athletics)
 * dans le monde, en Europe et au Luxembourg. Fonctions pures.
 */
import { findNation, normalizeNoc } from "./record-nations.js";
import { markValue } from "./statistics-levels.js";
import { formatPersonName } from "./statistics-compute.js";
import { TOPLIST_EVENTS } from "./wa-toplist-config.js";

export const SEASON_ZONES = [
  { id: "world", kind: "season", rank: { fr: "monde", en: "world" }, title: { fr: "mondiale", en: "World" }, min: 10 },
  { id: "europe", kind: "season", area: "europe", rank: { fr: "Europe", en: "Europe" }, title: { fr: "européenne", en: "European" }, min: 10 },
  { id: "lux", kind: "season", nation: "LUX", rank: { fr: "Luxembourg", en: "Luxembourg" }, title: { fr: "luxembourgeoise", en: "Luxembourg" }, min: 1 },
];
const TOP = 10;

const plain = (text) => String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z]/gi, "").toLowerCase();

export function toplistEventOf(sheetKey) {
  const canonical = String(sheetKey).split("|")[0];
  return TOPLIST_EVENTS.find((event) => event.canonical === canonical) || null;
}

/** L'athlète compte-t-il dans cette zone ? */
export function inZone(athlete, zone) {
  if (zone.nation) return normalizeNoc(athlete.nationality) === zone.nation;
  return !zone.area || findNation(athlete.nationality)?.area === zone.area;
}

function isAthlete(row, athlete) {
  if (row.waid && Number(athlete.waid)) return Number(row.waid) === Number(athlete.waid);
  return plain(row.name) === plain(formatPersonName(athlete)) && normalizeNoc(row.country) === normalizeNoc(athlete.nationality);
}

/** Listes sans les marques du jour du meeting : le résultat tapé ne se compare pas à lui-même. */
export function withoutDay(rows, day) {
  return day ? (rows || []).filter((row) => row.date !== day) : rows || [];
}

/**
 * Tables « meilleure marque de l'année », au format des records (record-sets.js) :
 * elles suivent alors les mêmes règles (à portée, battue, égalée).
 * Moins de 10 marques = saison pas encore lancée : pas de repère monde ni Europe.
 * lists : { [sheetKey]: { world, europe, lux } }
 */
export function seasonSets(lists, year, day) {
  return SEASON_ZONES.map((zone) => {
    const records = {};
    for (const [key, zones] of Object.entries(lists)) {
      const rows = withoutDay(zones[zone.id], day);
      if (rows.length < zone.min) continue;
      records[key] = { mark: rows[0].mark, athlete: rows[0].name, nation: rows[0].country, date: rows[0].date || String(year) };
    }
    return {
      id: `season-${zone.id}`, kind: "season", zone: zone.id, area: zone.area, nation: zone.nation, category: "senior", year,
      name: `Meilleure perf ${zone.title.fr} ${year}`, nameEn: `${zone.title.en} lead ${year}`, records,
    };
  }).filter((set) => Object.keys(set.records).length);
}

/** Places de l'athlète dans les listes : [{ zone, rank, mark }]. */
export function listRanks(athlete, zones) {
  return SEASON_ZONES.filter((zone) => inZone(athlete, zone)).map((zone) => {
    const row = (zones?.[zone.id] || []).find((r) => isAthlete(r, athlete));
    return row ? { zone, rank: row.rank, mark: row.mark } : null;
  }).filter(Boolean);
}

/**
 * Place d'un résultat tapé dans les listes de l'année, si elle est entre 2 et 10
 * (la 1re place passe par seasonSets). `others` = autres résultats tapés de l'épreuve.
 * Rien si l'athlète avait déjà fait aussi bien cette saison.
 */
export function resultRanks(value, athlete, field, zones, day, others = []) {
  const better = (a, b) => (field ? a > b : a < b);
  const own = SEASON_ZONES.map((zone) => markValue(withoutDay(zones?.[zone.id], day).find((row) => isAthlete(row, athlete))?.mark)).find((mark) => mark != null);
  if (own != null && !better(value, own)) return [];
  return SEASON_ZONES.filter((zone) => inZone(athlete, zone)).map((zone) => {
    const rows = withoutDay(zones?.[zone.id], day);
    if (rows.length < TOP && zone.min > 1) return null;
    const typed = others.filter((other) => other.entry.athlete.id !== athlete.id && inZone(other.entry.athlete, zone));
    const listed = rows.filter((row) => !isAthlete(row, athlete) && better(markValue(row.mark), value));
    // Un athlète mieux classé qui court aussi aujourd'hui ne compte qu'une fois.
    const today = typed.filter((other) => better(other.value, value) && !listed.some((row) => isAthlete(row, other.entry.athlete)));
    const rank = 1 + listed.length + today.length;
    return rank > 1 && rank <= TOP ? { zone, rank } : null;
  }).filter(Boolean);
}

/** Place par SB parmi les engagés, sans les lièvres ; null si moins de deux SB. */
export function entryRank(entry, sheet) {
  const ranked = sheet.entries.filter((e) => !e.pacer && e.sbValue != null);
  if (entry.pacer || entry.sbValue == null || ranked.length < 2) return null;
  return { rank: 1 + ranked.filter((e) => (sheet.field ? e.sbValue > entry.sbValue : e.sbValue < entry.sbValue)).length, total: ranked.length };
}

/** « 1re », « 3e » ou « 1st », « 3rd ». */
export function ordinal(rank, language = "fr") {
  if (language === "fr") return rank === 1 ? "1re" : `${rank}e`;
  const tens = rank % 100;
  return `${rank}${tens > 10 && tens < 14 ? "th" : { 1: "st", 2: "nd", 3: "rd" }[rank % 10] || "th"}`;
}
