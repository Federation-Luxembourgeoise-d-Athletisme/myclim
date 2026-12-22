/**
 * Animation › En direct : pour l'épreuve en cours, ce qui peut tomber et, pour
 * un athlète, seulement les records qui le concernent (son âge, son pays, son
 * continent). Fonctions pures.
 */
import { findNation, normalizeNoc } from "./record-nations.js";
import { ageCategories, setLabel, sortSets } from "./record-sets.js";
import { formatMark, markValue } from "./statistics-levels.js";
import { formatPersonName } from "./statistics-compute.js";

// « Peut tomber » : PB meilleur que la marque, ou à moins de 1 % (courses) / 2 % (concours).
const REACH = { track: 0.01, field: 0.02 };

const plain = (text) => String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z]/gi, "").toLowerCase();

function applies(set, athlete, year) {
  const nation = findNation(athlete.nationality);
  const ageOk = set.category === "senior" || !set.category || ageCategories(athlete.birthYear, year).includes(set.category);
  if (!ageOk) return false;
  if (set.kind === "world") return true;
  if (set.kind === "area") return nation?.area === set.area;
  if (set.kind === "nation") return set.nation === normalizeNoc(athlete.nationality);
  // Minima d'un championnat continental : athlètes de ce continent seulement.
  return !set.area || nation?.area === set.area;
}

/**
 * Records de l'athlète dans l'épreuve, du plus proche au plus lointain :
 * gap > 0 = ce qu'il manque au PB, gap <= 0 = PB déjà aussi bon ou meilleur ;
 * status : "holder" | "better" | "close" | "far" | "unknown" (pas de PB).
 */
export function athleteTargets(entry, sheet, sets, year, language = "fr") {
  const fr = language === "fr";
  const { athlete, pbValue } = entry;
  const candidates = [
    sheet.record && { id: "meeting", label: fr ? "Record du meeting" : "Meeting record", kind: "meeting", mark: sheet.record.mark, holder: formatPersonName(sheet.record), noc: sheet.record.noc, when: String(sheet.record.year || "") },
    ...sortSets(sets).filter((set) => set.records?.[sheet.key]?.mark && applies(set, athlete, year)).map((set) => {
      const record = set.records[sheet.key];
      const name = (!fr && set.nameEn) || setLabel(set, language);
      return { id: set.id, label: set.kind === "standard" ? name : `Record ${name}`, kind: set.kind, mark: record.mark, holder: record.athlete || "", noc: record.nation || "", when: String(record.date || "").slice(0, 4) };
    }),
  ].filter(Boolean);
  return candidates.map((target) => {
    const value = markValue(target.mark);
    if (value == null) return null;
    const gap = pbValue == null ? null : Math.round((sheet.field ? value - pbValue : pbValue - value) * 100) / 100;
    const holds = Boolean(target.holder) && plain(target.holder) === plain(formatPersonName(athlete));
    const limit = value * (sheet.field ? REACH.field : REACH.track);
    const status = holds ? "holder" : gap == null ? "unknown" : gap <= 0 ? "better" : gap <= limit ? "close" : "far";
    return { ...target, value, mark: formatMark(value, sheet.field), gap, status };
  }).filter(Boolean).sort((a, b) => (a.gap ?? Infinity) - (b.gap ?? Infinity) || a.value - b.value);
}

/** Marques à portée dans l'épreuve, avec les athlètes concernés ; records d'abord, minima ensuite. */
export function eventThreats(sheet, sets, year, language = "fr") {
  const threats = new Map();
  for (const entry of sheet.entries) {
    if (entry.pacer) continue;
    for (const target of athleteTargets(entry, sheet, sets, year, language)) {
      if (!["holder", "better", "close"].includes(target.status)) continue;
      if (!threats.has(target.id)) threats.set(target.id, { ...target, athletes: [] });
      threats.get(target.id).athletes.push({ entry, gap: target.gap, status: target.status });
    }
  }
  return [...threats.values()]
    // Le détenteur seul, loin de sa marque, n'est pas une menace.
    .map((threat) => ({ ...threat, athletes: threat.athletes.filter((a) => a.gap != null && a.gap <= threat.value * (sheet.field ? REACH.field : REACH.track)).sort((a, b) => a.gap - b.gap) }))
    .filter((threat) => threat.athletes.length)
    .sort((a, b) => Number(a.kind === "standard") - Number(b.kind === "standard") || a.athletes[0].gap - b.athletes[0].gap);
}

/** « 0.12 s » ou « 4 cm » (toujours positif). */
export function gapText(gap, field, language = "fr") {
  if (gap == null) return "";
  const abs = Math.abs(gap);
  if (field) return `${Math.round(abs * 100)} cm`;
  return `${language === "fr" ? abs.toFixed(2).replace(".", ",") : abs.toFixed(2)} s`;
}

const minutes = (time) => {
  const match = String(time || "").match(/^(\d{1,2})[:h.](\d{2})/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

/** Épreuve en cours le jour du meeting (dernière commencée, sinon la première à venir), sinon null. */
export function currentSheetKey(sheets, meetingDay, now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Luxembourg", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now).map((part) => [part.type, part.value]));
  if (!meetingDay || `${parts.year}-${parts.month}-${parts.day}` !== meetingDay) return null;
  const clock = Number(parts.hour) * 60 + Number(parts.minute);
  const slots = sheets.flatMap((sheet) => sheet.slots.map((slot) => ({ key: sheet.key, at: minutes(slot.time) }))).filter((slot) => slot.at != null).sort((a, b) => a.at - b.at);
  return (slots.filter((slot) => slot.at <= clock).pop() || slots[0])?.key || null;
}
