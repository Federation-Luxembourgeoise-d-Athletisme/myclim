/**
 * Toplists × athletes entered at the meeting (collection "athletes", active edition).
 * Match by WA id first, then by first name + last name (accents ignored),
 * checked against the country when both sides have one.
 */

import { canonicalDiscipline, parseEntryEvent } from "./statistics-levels.js";

const norm = (v) => String(v || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z]/gi, "").toLowerCase();

function nameKey(firstName, lastName) {
  return `${norm(lastName)}|${norm(firstName)}`;
}

// Entry lists use short codes (« PV W », « LJ M »).
const SHORT_CODES = { hj: "highjump", pv: "polevault", lj: "longjump", tj: "triplejump", sp: "shotput" };

function entryCanonical(discipline) {
  const canonical = canonicalDiscipline(discipline);
  return SHORT_CODES[canonical] || canonical;
}

function isEntered(athlete) {
  if (athlete.staffRole) return false;
  if (String(athlete.status || "").toLowerCase() === "out") return false;
  return Boolean(athlete.lastName);
}

/** Entered athletes, each with their meeting event as { canonical, gender, label }. */
export function buildRosterIndex(athletes) {
  const byWaid = new Map();
  const byName = new Map();
  const entries = [];
  for (const athlete of athletes || []) {
    if (!isEntered(athlete)) continue;
    const { discipline, gender } = parseEntryEvent(athlete.event);
    const entry = {
      athlete,
      waid: athlete.waid ? Number(athlete.waid) : null,
      nameKey: nameKey(athlete.firstName, athlete.lastName),
      country: String(athlete.nationality || "").trim().toUpperCase(),
      canonical: entryCanonical(discipline),
      gender,
      eventLabel: athlete.event || "",
    };
    entries.push(entry);
    if (entry.waid) byWaid.set(entry.waid, [...(byWaid.get(entry.waid) || []), entry]);
    byName.set(entry.nameKey, [...(byName.get(entry.nameKey) || []), entry]);
  }
  return { entries, byWaid, byName };
}

/** The meeting entries (one athlete can be in two events) matching a toplist row, or []. */
export function matchToplistRow(row, index) {
  if (row.waid && index.byWaid.has(Number(row.waid))) return index.byWaid.get(Number(row.waid));
  const candidates = index.byName.get(nameKey(row.firstName, row.lastName)) || [];
  return candidates.filter((entry) => !entry.waid && (!entry.country || !row.country || entry.country === row.country));
}

/** Adds `meeting` (entries) to each row. */
export function annotateToplist(rows, index) {
  return rows.map((row) => ({ ...row, meeting: matchToplistRow(row, index) }));
}

/** Athletes entered in this event (canonical + gender "M"/"W") who are not in the rows. */
export function enteredNotListed(rows, index, canonical, gender) {
  const listed = new Set(rows.flatMap((row) => (row.meeting || []).map((entry) => entry.athlete.id)));
  return index.entries.filter((entry) => entry.canonical === canonical && entry.gender === gender && !listed.has(entry.athlete.id));
}
