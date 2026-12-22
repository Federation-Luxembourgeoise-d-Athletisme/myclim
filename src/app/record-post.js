/**
 * Animation › En direct : post prêt à copier quand un record tombe ou que des
 * minima sont réussis. Phrases sans accord (« record battu », jamais « il / elle »).
 */
import { gapText } from "./record-live.js";
import { RECORD_EVENTS, nationFlag } from "./record-sets.js";
import { formatMark } from "./statistics-levels.js";
import { formatPersonName } from "./statistics-compute.js";

const MEETING = "CMCM Luxembourg Indoor Meeting";
const HASHTAGS = "#CMCMLuxembourgIndoorMeeting #Letzmakeithappen #WorldIndoorTour #athletics";

const AREA = {
  europe: { fr: "d'Europe", en: "European" },
  africa: { fr: "d'Afrique", en: "African" },
  asia: { fr: "d'Asie", en: "Asian" },
  nacac: { fr: "d'Amérique du Nord, centrale et Caraïbes", en: "NACAC" },
  southamerica: { fr: "d'Amérique du Sud", en: "South American" },
  oceania: { fr: "d'Océanie", en: "Oceanian" },
};

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** « Record d'Europe U20 en salle » / « European U20 indoor record ». */
export function recordTitle(hit, sets, language = "fr") {
  const fr = language === "fr";
  if (hit.kind === "meeting") return fr ? "Record du meeting" : "Meeting record";
  const set = sets.find((s) => s.id === hit.id) || {};
  const age = set.category && set.category !== "senior" ? `${set.category.toUpperCase()} ` : "";
  if (hit.kind === "standard") {
    return fr ? String(set.name || "").replace(/^minima\s+/i, "") : String(set.nameEn || set.name || "").replace(/^minima\s+/i, "").replace(/\s+(entry\s+)?standards?$/i, "");
  }
  const scope = hit.kind === "world" ? { fr: "du monde", en: "world" } : hit.kind === "area" ? AREA[set.area] || { fr: "continental", en: "area" } : { fr: "national", en: "national" };
  return fr ? `Record ${scope.fr} ${age}en salle` : `${capital(scope.en)} ${age}indoor record`;
}

function eventName(sheet, fr) {
  const [key, gender] = sheet.key.split("|");
  const event = RECORD_EVENTS.find((e) => e.key === key);
  return event ? `${fr ? event.fr : event.en} ${gender === "W" ? (fr ? "femmes" : "women") : (fr ? "hommes" : "men")}` : sheet.label;
}

/** Texte du post, ou "" si le résultat ne bat, n'égale et ne réussit rien. */
export function buildPost(verdict, entry, sheet, sets, language = "fr") {
  const fr = language === "fr";
  const colon = fr ? " : " : ": ";
  const hits = verdict.targets.filter((target) => ["beaten", "equalled"].includes(target.outcome));
  if (!hits.length) return "";
  const records = hits.filter((hit) => hit.kind !== "standard");
  const standards = hits.filter((hit) => hit.kind === "standard");
  const unit = sheet.field ? " m" : "";
  const name = formatPersonName(entry.athlete);
  const flag = nationFlag(entry.athlete.nationality);
  const outcome = (hit) => (hit.outcome === "beaten" ? (fr ? "battu" : "broken") : (fr ? "égalé" : "equalled"));

  const title = records.length
    ? `🚨 ${recordTitle(records[0], sets, language)} ${outcome(records[0])}${fr ? " !" : "!"}`
    : `✅ ${fr ? "Minima réussis" : "Entry standard achieved"}${colon}${standards.map((hit) => recordTitle(hit, sets, language)).join(", ")}`;
  const lines = records.map((hit) => {
    const old = [hit.holder, hit.when].filter(Boolean).join(", ");
    const label = hit.outcome === "beaten" ? (fr ? "ancienne marque" : "previous mark") : (fr ? "égalé," : "equalled,");
    return `🏆 ${recordTitle(hit, sets, language)}${colon}${label} ${hit.mark}${unit}${old ? ` (${old})` : ""}`;
  });
  if (records.length && standards.length) lines.push(`✅ ${fr ? "Minima réussis" : "Entry standard achieved"}${colon}${standards.map((hit) => recordTitle(hit, sets, language)).join(", ")}`);
  if (verdict.pb > 0) {
    const gain = gapText(verdict.pb, sheet.field, language);
    lines.push(`📈 ${fr ? `Record personnel amélioré de ${gain}` : `Personal best improved by ${gain}`}`);
  }
  return [
    title,
    "",
    `${flag ? `${flag} ` : ""}${name}`,
    `${eventName(sheet, fr)} · ${formatMark(verdict.value, sheet.field)}${unit}`,
    ...(lines.length ? ["", ...lines] : []),
    "",
    `📍 ${MEETING}, Coque`,
    HASHTAGS,
  ].join("\n");
}
