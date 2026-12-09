// Heures du déroulé du pré-programme (/programme) tirées de la timetable de
// l'édition (Programme horaire) : une ligne sans heure saisie à la main prend
// l'heure des courses qui lui correspondent dans la timetable.
//   « Business Race — relais mixte 4 × 200 m » → 15:38 (« 4×200m Business Relay »)
//   « Courses jeunes — U12 / U14 »             → 14:45–15:15 (première → dernière course)
//   « Début du programme principal »            → première heure du MAIN-PROGRAM
import { buildTimetableSections } from "./timetable-sections";

// Mot-clé du texte de la ligne → courses de la timetable qui lui correspondent.
const LINE_MATCHERS = [
  { line: /\b(youth|jeunes?|u12|u14)\b/i, entry: /\bu1[24]\b/i },
  { line: /\bnationa/i, entry: /\bnational\b/i },
  { line: /special\s*olympics/i, entry: /special\s*olympics/i },
  { line: /business/i, entry: /business/i },
  { line: /influencer/i, entry: /influencer/i },
];

const MAIN_LINE = /(main|principal)/i;

function entryText(entry) {
  return [entry.label, entry.event, entry.gender, entry.round].filter(Boolean).join(" ");
}

function lineText(line) {
  return `${line.labelEn || ""} ${line.labelFr || ""}`;
}

// Heure (« 15:38 ») ou plage (« 14:45–15:15 ») d'une ligne d'après la
// timetable, ou "" si rien ne correspond.
export function timetableTimeForLine(line, sections) {
  const text = lineText(line);
  if (MAIN_LINE.test(text)) {
    const main = sections.find((section) => /^MAIN/i.test(section.label || ""));
    return main?.firstTime || "";
  }
  const matcher = LINE_MATCHERS.find((candidate) => candidate.line.test(text));
  if (!matcher) return "";
  const pre = sections.find((section) => /^PRE/i.test(section.label || "")) || sections[0];
  const times = (pre?.entries || [])
    .filter((entry) => entry.time && matcher.entry.test(entryText(entry)))
    .map((entry) => entry.time);
  if (!times.length) return "";
  const first = times[0];
  const last = times[times.length - 1];
  return first === last ? first : `${first}–${last}`;
}

// Quand toutes les lignes ont une heure, elles suivent l'ordre de la journée
// (la Special Olympics à 14:41 passe avant les jeunes) ; sinon l'ordre de l'admin.
export function sortByTimeWhenComplete(lines, getTime) {
  if (!lines.length || !lines.every((line) => getTime(line))) return lines;
  return [...lines].sort((a, b) => getTime(a).slice(0, 5).localeCompare(getTime(b).slice(0, 5)));
}

// Une heure tapée à la main dans l'admin l'emporte ; sinon celle de la timetable.
export function withTimetableTimes(lines, timetable) {
  const sections = buildTimetableSections(Array.isArray(timetable) ? timetable : []);
  return (lines || []).map((line) => {
    const fromTimetable = timetableTimeForLine(line, sections);
    return {
      ...line,
      timetableTime: fromTimetable,
      displayTime: String(line.time || "").trim() || fromTimetable,
    };
  });
}
