/**
 * World Athletics toplists — filters and rows (see action.mjs for the calls).
 *
 * Indoor: 200 m to 3000 m have their own "short track" list. The 60 m, jumps and
 * shot put share one list with outdoor marks; there, indoor marks are the ones
 * whose venue ends in "(i)" (WA's own "environment" field says "outdoor").
 *
 * Kept free of fetch so tests can run it on saved responses.
 */

export const TOPLISTS_PAGE = "https://www.worldathletics.org/en/stats/top-lists";
export const PAGE_SIZE = 200;

const SEXES = new Set(["men", "women"]);
const AGES = new Set(["senior", "u20", "u18"]);
const REGION_TYPES = new Set(["world", "area", "countries"]);
const AREAS = { africa: "AFR", asia: "ASI", europe: "EUR", nacac: "NAM", oceania: "OCE", southamerica: "SAM" };

// WA discipline ids: [men, women, men short track, women short track].
const DISCIPLINES = {
  "60-metres": [10229683, 10229684],
  "200-metres": [10229605, 10229510, 10229552, 10229575],
  "400-metres": [10229631, 10229511, 10229554, 10229577],
  "800-metres": [10229501, 10229512, 10229556, 10229579],
  "1500-metres": [10229502, 10229513, 10229558, 10229581],
  "one-mile": [10229503, 10229517, 10229559, 10229582],
  "3000-metres": [10229607, 10229519, 10229560, 10229584],
  "high-jump": [10229615, 10229526],
  "pole-vault": [10229616, 10229527],
  "long-jump": [10229617, 10229528],
  "triple-jump": [10229618, 10229529],
  "shot-put": [10229619, 10229530],
};

/** Validates query parameters; throws with a readable message when one is wrong. */
export function readToplistQuery(params) {
  const get = (key) => (params.get(key) || "").trim().toLowerCase();
  const discipline = get("discipline");
  const sex = get("sex") || "men";
  const age = get("age") || "senior";
  const season = Number(get("season") || new Date().getFullYear());
  const regionType = get("regionType") || "world";
  const region = get("region");
  const limit = Math.min(Math.max(Number(get("limit") || 30) || 30, 1), 200);

  if (discipline === "60-metres-hurdles") throw new Error("World Athletics does not offer the 60 m hurdles in its new top lists.");
  if (!Object.hasOwn(DISCIPLINES, discipline)) throw new Error("Unknown discipline (e.g. 60-metres).");
  if (!SEXES.has(sex)) throw new Error("sex must be men or women.");
  if (!AGES.has(age)) throw new Error("age must be senior, u20 or u18.");
  if (!Number.isInteger(season) || season < 2001 || season > 2100) throw new Error("season must be a year.");
  if (!REGION_TYPES.has(regionType)) throw new Error("regionType must be world, area or countries.");
  if (regionType === "area" && !Object.hasOwn(AREAS, region)) throw new Error("region must be an area (e.g. europe).");
  if (regionType === "countries" && !/^[a-z]{3}$/.test(region)) throw new Error("region must be a country code (e.g. lux).");

  return { discipline, sex, age, season, regionType, region: regionType === "world" ? "" : region, limit, indoorOnly: ["1", "true", "yes"].includes(get("indoorOnly")) };
}

const hasShortTrackList = (query) => DISCIPLINES[query.discipline].length > 2;

/** Filters sent to WA, as its own page builds them. */
export function buildToplistFilters(query, page = 1) {
  const ids = DISCIPLINES[query.discipline];
  const shortTrack = query.indoorOnly && hasShortTrackList(query);
  return {
    mode: "season",
    season: String(query.season),
    gender: query.sex === "men" ? "m" : "w",
    ageCategory: query.age,
    disciplineId: String(ids[(shortTrack ? 2 : 0) + (query.sex === "men" ? 0 : 1)]),
    areaScope: { world: "world", area: "area", countries: "federation" }[query.regionType],
    regionCode: query.regionType === "area" ? AREAS[query.region] : query.region.toUpperCase(),
    timing: "automatic",
    windReading: "regular",
    // Mixed list, indoor only: every mark is read, or an athlete who did better outdoors would be missing.
    bestResultsOnly: !query.indoorOnly || shortTrack,
    limitByCountry: "all",
    startDate: "",
    endDate: "",
    page,
    pageSize: PAGE_SIZE,
  };
}

export const titleCase = (text) => String(text || "").trim().toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (_, sep, letter) => sep + letter.toUpperCase());

function toRow(result) {
  const athlete = result.athlete || {};
  const birth = String(athlete.ISOBirthDate || "").slice(0, 10);
  const venue = result.venue || "";
  return {
    waRank: result.position,
    mark: result.result,
    wind: result.wind == null || result.wind === "" ? null : String(result.wind),
    competitor: athlete.name || "",
    firstName: titleCase(athlete.firstName),
    lastName: titleCase(athlete.lastName),
    waid: Number(athlete.id) || null,
    waUrl: /^https:\/\/www\.worldathletics\.org\//.test(athlete.url || "") ? athlete.url : null,
    // WA gives a full date even when only the year is known (validity "Y").
    birthDate: athlete.birthDateValidity === "D" && birth ? birth : null,
    birthYear: Number(birth.slice(0, 4)) || null,
    country: athlete.nationalityCode || "",
    place: `${result.placement || ""}${result.race || ""}`,
    venue,
    indoor: /\(i\)\s*$/i.test(venue),
    date: String(result.ISODate || "").slice(0, 10) || null,
    resultScore: Number(result.resultScore) || null,
  };
}

/** WA results → rows; indoor only: one mark per athlete (the best comes first). */
export function toplistRows(results, { indoorOnly }) {
  const rows = results.map(toRow);
  if (!indoorOnly) return rows;
  const seen = new Set();
  return rows.filter((row) => {
    const key = row.waid || `${row.competitor}|${row.country}`;
    if (!row.indoor || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** First `limit` rows; indoor lists are ranked again (same mark = same rank). */
export function rankRows(rows, { limit, indoorOnly }) {
  const kept = rows.slice(0, limit);
  if (!indoorOnly) return kept.map((row) => ({ ...row, rank: row.waRank }));
  const ranked = [];
  kept.forEach((row, index) => {
    const previous = ranked[index - 1];
    ranked.push({ ...row, rank: previous && previous.mark === row.mark ? previous.rank : index + 1 });
  });
  return ranked;
}
