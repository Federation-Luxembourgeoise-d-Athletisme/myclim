/**
 * World records (senior, U20, U18) and area records from World Athletics.
 * Pure parsing, no fetch.
 *
 * WA lists the short track separately (« 800sh »), but since 2023 it keeps one
 * record per field event, indoors or out: an indoor mark only appears there when
 * it is the overall record. Those gaps are filled by Wikipedia (mergeSources).
 */
import { RECORD_EVENTS, isBetterMark, isFieldKey } from "../../../src/app/record-sets.js";
import { formatPersonName } from "../../../src/app/statistics-compute.js";
import { WA_SITE } from "../_wa/action.mjs";

export const WA_RECORDS_PAGE = `${WA_SITE}/en/stats/records`;

const TYPES = [
  { type: 1, id: "world-senior", kind: "world", category: "senior" },
  { type: 2, id: "world-u20", kind: "world", category: "u20" },
  { type: 3, id: "world-u18", kind: "world", category: "u18" },
  { type: 12, areaCode: "EUR", id: "area-europe", kind: "area", category: "senior", area: "europe" },
  { type: 10, areaCode: "AFR", id: "area-africa", kind: "area", category: "senior", area: "africa" },
  { type: 11, areaCode: "ASI", id: "area-asia", kind: "area", category: "senior", area: "asia" },
  { type: 13, areaCode: "NAM", id: "area-nacac", kind: "area", category: "senior", area: "nacac" },
  { type: 15, areaCode: "SAM", id: "area-southamerica", kind: "area", category: "senior", area: "southamerica" },
  { type: 14, areaCode: "OCE", id: "area-oceania", kind: "area", category: "senior", area: "oceania" },
];
const CODES = {
  60: "60m", "60H": "60mhurdles", "200sh": "200m", "400sh": "400m", "800sh": "800m", "1000sh": "1000m", "1500sh": "1500m", MILEsh: "mile", "3000sh": "3000m",
  HJ: "highjump", PV: "polevault", LJ: "longjump", TJ: "triplejump", SP: "shotput",
};

export function waTypesForScopes(scopes) {
  return TYPES.filter((type) => scopes.includes(type.kind === "world" ? "world" : "areas"));
}

export const waTargets = (types) => ({ targets: types.map(({ type, areaCode }) => ({ id: type, areaCode: areaCode || null })) });

/** Answer of WA → one table per type; ties go to `others`, marks not ratified yet are flagged. */
export function parseWaRecords(payload, types, today) {
  return types.map(({ type, areaCode: _areaCode, ...set }) => {
    const records = {};
    for (const row of payload?.rows || []) {
      const event = Object.hasOwn(CODES, row.disciplineCode) ? CODES[row.disciplineCode] : null;
      if (row.recordTypeId !== type || row.environment !== "indoor" || !event || !row.athlete) continue;
      const key = `${event}|${row.genderCode === "w" ? "W" : "M"}`;
      const athlete = formatPersonName(row.athlete);
      const record = {
        mark: String(row.resultRaw || row.result || "").replace("*", ""), athlete, nation: row.athlete.nationalityCode || "",
        date: String(row.dateIso || "").slice(0, 10), place: String(row.venueDisplayName || "").replace(/\s*\(i\)\s*$/, ""), note: row.pending ? "en attente de ratification" : "",
      };
      const known = records[key];
      if (!known || isBetterMark(record.mark, known.mark, isFieldKey(key))) records[key] = record;
      else if (known.mark === record.mark && known.athlete !== athlete && !known.others?.includes(athlete)) known.others = [...(known.others || []), athlete];
    }
    return { ...set, source: "World Athletics", sourceUrl: WA_RECORDS_PAGE, sourceDate: today, records };
  });
}

/**
 * WA first, Wikipedia for the events WA does not list indoors. A row keeps the name
 * of its own source when it is not the table's. Without WA (site down), Wikipedia alone.
 */
export function mergeSources(waSets, wikiSets) {
  const wiki = new Map(wikiSets.map((set) => [set.id, set]));
  const merged = waSets.filter((set) => Object.keys(set.records).length).map((set) => {
    const other = wiki.get(set.id);
    wiki.delete(set.id);
    const records = { ...set.records };
    for (const { key: event } of RECORD_EVENTS) {
      for (const gender of ["W", "M"]) {
        const key = `${event}|${gender}`;
        const filled = other?.records[key];
        if (!records[key] && filled) records[key] = { ...filled, source: other.source, sourceUrl: other.sourceUrl };
      }
    }
    return { ...set, records };
  });
  return [...merged, ...wiki.values()];
}
