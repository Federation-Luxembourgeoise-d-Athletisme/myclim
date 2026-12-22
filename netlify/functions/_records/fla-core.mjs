/**
 * Luxembourg indoor records and MPN (U23, U20, U18) from the FLA's own public
 * database (statistiques.fla.lu, shown on fla.lu › Records & MPN).
 */
import { isBetterMark, isFieldKey, recordEventKey } from "../../../src/app/record-sets.js";
import { formatPersonName } from "../../../src/app/statistics-compute.js";

export const FLA_RECORDS_API = "https://statistiques.fla.lu/api/records";
export const FLA_RECORDS_PAGE = "https://www.fla.lu/fr/records-mpn";

const CATEGORIES = { NR: "senior", "U23 NR": "u23", "U20 NR": "u20", "U18 NR": "u18" };
const GERMAN_EVENTS = { hochsprung: "High Jump", stabhochsprung: "Pole Vault", weitsprung: "Long Jump", dreisprung: "Triple Jump", "kugelstoß": "Shot Put", meile: "Mile", "meile (straße)": "Mile" };

function eventKeyOf(name) {
  const text = String(name || "").trim();
  return recordEventKey(GERMAN_EVENTS[text.toLowerCase()] || text.replace(/hürden/i, "hurdles"));
}

export function parseFlaRecords(payload) {
  const sets = new Map();
  for (const list of payload?.lists || []) {
    const category = CATEGORIES[list.code];
    // Lists « Mixte » are relays; « MPN » is for events outside the meeting.
    if (!category || list.environment !== "indoor" || /mixte/i.test(list.name)) continue;
    const gender = /fem|dames/i.test(`${list.className} ${list.name}`) ? "W" : "M";
    if (!sets.has(category)) {
      sets.set(category, { id: `nation-LUX-${category}`, kind: "nation", category, nation: "LUX", source: "FLA", sourceUrl: FLA_RECORDS_PAGE, sourceDate: String(payload.generatedAt || "").slice(0, 10), records: {} });
    }
    const { records } = sets.get(category);
    for (const row of list.records || []) {
      const event = eventKeyOf(row.event);
      if (!event || !row.lastname || /minim/i.test(row.lastname)) continue;
      const key = `${event}|${gender}`;
      const mark = String(row.result || "").replace(",", ".");
      const date = String(row.date || "").slice(0, 10);
      const athlete = formatPersonName({ firstName: row.firstname || "", lastName: row.lastname });
      if (!records[key] || isBetterMark(mark, records[key].mark, isFieldKey(key))) {
        records[key] = { mark, athlete, nation: "LUX", date, place: [row.town, row.country ? `(${row.country})` : ""].filter(Boolean).join(" "), note: "" };
      } else if (records[key].mark === mark && records[key].athlete !== athlete && records[key].date !== date) {
        // Same mark on the same day under two names is a typing error in the base, not a tie.
        records[key].others = [...(records[key].others || []), athlete];
      }
    }
  }
  return [...sets.values()];
}
