/**
 * Netlify Function — records lookup for Animation › Records.
 *
 * Route (via netlify.toml redirect):
 *   GET /api/records?scopes=world,areas,LUX,FRA,GER   (20 scopes at most)
 *
 * Luxembourg: the FLA's public records API. World and areas: World Athletics,
 * then Wikipedia for what WA does not list (see wa-core.mjs). Nations: Wikipedia, all
 * pages in ONE API request (Wikimedia limits the number of calls).
 * Read only: the app compares and saves what the editor accepts.
 */
import { FLA_RECORDS_API, parseFlaRecords } from "./_records/fla-core.mjs";
import { WA_RECORDS_PAGE, mergeSources, parseWaRecords, waTargets, waTypesForScopes } from "./_records/wa-core.mjs";
import { callAction } from "./_wa/action.mjs";
import { pagesForScope, parseRecordPage, wikiPageUrl } from "./_records/wiki-core.mjs";

const USER_AGENT = "athletics-records-reader/1.0";
const MAX_SCOPES = 20;

function json(status, payload, headers = {}) {
  return new Response(JSON.stringify(payload), { status, headers: { "Content-Type": "application/json", ...headers } });
}

async function getJson(url, label) {
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(20_000) });
  if (res.status === 429) throw new Error(`${label}: too many requests, retry in ${res.headers.get("retry-after") || 60} s`);
  if (!res.ok) throw new Error(`${label}: HTTP ${res.status}`);
  return res.json();
}

async function readWikipedia(pages) {
  const byTitle = new Map();
  let next = {};
  for (let round = 0; round < 4 && next; round += 1) {
    const params = new URLSearchParams({ action: "query", prop: "revisions", rvprop: "content|timestamp", rvslots: "main", redirects: "1", format: "json", formatversion: "2", titles: pages.map((page) => page.title).join("|"), ...next });
    const data = await getJson(`https://en.wikipedia.org/w/api.php?${params}`, "Wikipedia");
    const renamed = new Map([...(data.query?.normalized || []), ...(data.query?.redirects || [])].map((r) => [r.to, r.from]));
    for (const entry of data.query?.pages || []) {
      const revision = entry.revisions?.[0];
      if (!revision) continue;
      byTitle.set(entry.title, revision);
      if (renamed.has(entry.title)) byTitle.set(renamed.get(entry.title), revision);
    }
    next = data.continue || null;
  }
  return pages.map((page) => {
    const revision = byTitle.get(page.title);
    const { title, ...set } = page;
    return {
      ...set,
      source: "Wikipedia",
      sourceUrl: wikiPageUrl(title),
      sourceDate: String(revision?.timestamp || "").slice(0, 10),
      records: revision ? parseRecordPage(revision.slots.main.content, page) : {},
    };
  });
}

async function readWorldAthletics(types) {
  const payload = await callAction(WA_RECORDS_PAGE, "getRecordsByTypeData", waTargets(types));
  const sets = parseWaRecords(payload, types, new Date().toISOString().slice(0, 10));
  if (!sets.some((set) => Object.keys(set.records).length)) throw new Error("World Athletics: no records read");
  return sets;
}

export async function lookupRecords(scopes) {
  const pages = scopes.filter((scope) => scope !== "LUX").flatMap(pagesForScope);
  const jobs = [];
  if (scopes.includes("LUX")) jobs.push(["FLA", getJson(FLA_RECORDS_API, "FLA").then(parseFlaRecords)]);
  if (pages.length) jobs.push(["Wikipedia", readWikipedia(pages)]);
  const types = waTypesForScopes(scopes);
  if (types.length) jobs.push(["WA", readWorldAthletics(types)]);
  const results = await Promise.allSettled(jobs.map(([, job]) => job));
  const read = (source) => results.flatMap((result, i) => (jobs[i][0] === source && result.status === "fulfilled" ? result.value : []));
  const sets = [...read("FLA"), ...mergeSources(read("WA"), read("Wikipedia"))];
  return {
    sets: sets.filter((set) => Object.keys(set.records).length),
    empty: sets.filter((set) => !Object.keys(set.records).length).map((set) => set.id),
    errors: results.filter((result) => result.status === "rejected").map((result) => result.reason?.message || "error"),
  };
}

export default async function handler(req) {
  if (req.method !== "GET") return json(405, { error: "Method not allowed." });
  const scopes = [...new Set((new URL(req.url).searchParams.get("scopes") || "").split(",").map((s) => s.trim()).filter(Boolean))];
  if (!scopes.length || scopes.length > MAX_SCOPES || !scopes.every((scope) => /^(world|areas|[A-Z]{3})$/.test(scope))) {
    return json(400, { error: `scopes: 1 to ${MAX_SCOPES} of world, areas or nation codes.` });
  }
  const result = await lookupRecords(scopes);
  if (result.errors.length && !result.sets.length) {
    console.error("[records-lookup]", result.errors.join(" | "));
    return json(502, { error: result.errors.join(" | ") });
  }
  return json(200, { ...result, fetchedAt: new Date().toISOString() }, { "Cache-Control": "public, max-age=300" });
}
