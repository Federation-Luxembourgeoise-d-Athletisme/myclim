/**
 * World Athletics toplists — URL building and HTML parsing.
 *
 * The wrapper API we use for athletes (worldathletics.nimarion.de) has no
 * toplist route, so we read the public toplist pages of worldathletics.org,
 * which carry the table in the HTML (100 rows per page):
 *   /records/toplists/{type}/{discipline}/all/{men|women}/{age}/{season}
 *     ?regionType=world|area|countries&region=europe|lux&page=1&bestResultsOnly=true
 *
 * Indoor vs outdoor: WA merges both in one season list; indoor marks have a
 * venue ending in "(i)". The "indoor only" list is filtered here.
 *
 * Kept free of fetch so tests can run it on a saved page.
 */

export const WA_SITE = "https://worldathletics.org";
export const PAGE_SIZE = 100;

const SLUG = /^[a-z0-9-]+$/;
const SEXES = new Set(["men", "women"]);
const AGES = new Set(["senior", "u20", "u18"]);
const REGION_TYPES = new Set(["world", "area", "countries"]);
const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };

/** Validates query parameters; throws with a readable message when one is wrong. */
export function readToplistQuery(params) {
  const get = (key) => (params.get(key) || "").trim().toLowerCase();
  const type = get("type");
  const discipline = get("discipline");
  const sex = get("sex") || "men";
  const age = get("age") || "senior";
  const season = Number(get("season") || new Date().getFullYear());
  const regionType = get("regionType") || "world";
  const region = get("region");
  const limit = Math.min(Math.max(Number(get("limit") || 30) || 30, 1), 200);

  if (!SLUG.test(type) || !SLUG.test(discipline)) throw new Error("type and discipline are required (WA URL slugs, e.g. sprints / 60-metres).");
  if (!SEXES.has(sex)) throw new Error("sex must be men or women.");
  if (!AGES.has(age)) throw new Error("age must be senior, u20 or u18.");
  if (!Number.isInteger(season) || season < 2001 || season > 2100) throw new Error("season must be a year.");
  if (!REGION_TYPES.has(regionType)) throw new Error("regionType must be world, area or countries.");
  if (regionType !== "world" && !/^[a-z ]{2,40}$/.test(region)) throw new Error("region is required for area/countries (e.g. europe, lux).");

  return {
    type,
    discipline,
    sex,
    age,
    season,
    regionType,
    region: regionType === "world" ? "" : region,
    limit,
    indoorOnly: ["1", "true", "yes"].includes(get("indoorOnly")),
    bestResultsOnly: get("allResults") !== "1",
  };
}

export function buildToplistUrl(query, page = 1) {
  const path = `/records/toplists/${query.type}/${query.discipline}/all/${query.sex}/${query.age}/${query.season}`;
  const search = new URLSearchParams({ regionType: query.regionType });
  if (query.region) search.set("region", query.region);
  search.set("page", String(page));
  search.set("bestResultsOnly", query.bestResultsOnly ? "true" : "false");
  return `${WA_SITE}${path}?${search}`;
}

export function decodeEntities(text) {
  return String(text)
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function cleanCell(html) {
  return decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

/** "10 JUL 2026" → "2026-07-10"; "2004" → null (year only, see parseBirth). */
export function parseWaDate(text) {
  const m = String(text || "").trim().toUpperCase().match(/^(\d{1,2}) ([A-Z]{3}) (\d{4})$/);
  if (!m || !MONTHS[m[2]]) return null;
  return `${m[3]}-${String(MONTHS[m[2]]).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}

function titleCase(word) {
  return word.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (_, sep, letter) => sep + letter.toUpperCase());
}

/** "Nina KENNEDY" → { firstName: "Nina", lastName: "Kennedy" } (WA writes the family name in capitals). */
export function splitWaName(fullName) {
  const tokens = String(fullName || "").trim().split(/\s+/).filter(Boolean);
  const isUpper = (t) => t === t.toUpperCase() && t !== t.toLowerCase();
  let cut = tokens.length;
  while (cut > 0 && isUpper(tokens[cut - 1])) cut -= 1;
  if (cut === tokens.length) cut = Math.max(tokens.length - 1, 0); // no capitals: last word is the family name
  if (cut === 0 && tokens.length > 1) cut = 1; // all capitals: first word is the first name
  return {
    firstName: tokens.slice(0, cut).map(titleCase).join(" "),
    lastName: tokens.slice(cut).map(titleCase).join(" "),
  };
}

/** Parses every toplist row of a WA toplist page. */
export function parseToplistHtml(html) {
  const rows = [];
  for (const match of String(html).matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const inner = match[1];
    if (!inner.includes('data-th="Rank"')) continue;
    const cells = {};
    let competitorHtml = "";
    for (const cell of inner.matchAll(/<td[^>]*data-th="([^"]*)"[^>]*>([\s\S]*?)<\/td>/g)) {
      const key = cell[1].trim().toLowerCase();
      cells[key] = cleanCell(cell[2]);
      if (key === "competitor") competitorHtml = cell[2];
    }
    const rank = Number(cells.rank);
    if (!cells.mark || !Number.isFinite(rank) || rank <= 0) continue;

    const href = competitorHtml.match(/href="([^"]+)"/)?.[1] || "";
    const waid = href.match(/(\d{6,})\/?$/)?.[1] || href.match(/athlete=(\d+)/)?.[1] || null;
    const competitor = cells.competitor || "";
    const { firstName, lastName } = splitWaName(competitor);
    const dob = cells.dob || "";
    const birthDate = parseWaDate(dob);
    const venue = cells.venue || "";

    rows.push({
      waRank: rank,
      mark: cells.mark,
      wind: cells.wind || null,
      competitor,
      firstName,
      lastName,
      waid: waid ? Number(waid) : null,
      waUrl: href ? `${WA_SITE}${href.startsWith("/") ? href : `/${href}`}` : null,
      birthDate,
      birthYear: birthDate ? Number(birthDate.slice(0, 4)) : (/^\d{4}$/.test(dob) ? Number(dob) : null),
      country: cells.nat || "",
      place: cells.pos || "",
      venue,
      indoor: /\(i\)\s*$/i.test(venue),
      date: parseWaDate(cells.date),
      resultScore: cells.resultscore ? Number(cells.resultscore) || null : null,
    });
  }
  return rows;
}

/**
 * Keeps the first `limit` rows. When `indoorOnly`, drops outdoor marks and
 * ranks again (ties on the same mark share a rank, like WA does).
 */
export function selectToplistRows(rows, { limit, indoorOnly }) {
  if (!indoorOnly) return rows.slice(0, limit).map((row) => ({ ...row, rank: row.waRank }));
  const kept = rows.filter((row) => row.indoor).slice(0, limit);
  const ranked = [];
  kept.forEach((row, index) => {
    const previous = ranked[index - 1];
    const rank = previous && previous.mark === row.mark ? previous.rank : index + 1;
    ranked.push({ ...row, rank });
  });
  return ranked;
}
