/**
 * Netlify Function — World Athletics toplists (top N of a season list).
 *
 * Route (via netlify.toml redirect):
 *   GET /api/wa/toplist?discipline=60-metres&sex=men&age=senior
 *       &season=2026&regionType=world|area|countries&region=europe|lux
 *       &limit=30&indoorOnly=1
 *
 * See _wa/toplist-core.mjs for how WA serves its lists.
 */

import { callAction } from "./_wa/action.mjs";
import { PAGE_SIZE, TOPLISTS_PAGE, buildToplistFilters, rankRows, readToplistQuery, toplistRows } from "./_wa/toplist-core.mjs";

const MAX_PAGES = 6;

function json(status, payload, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), { status, headers: { "Content-Type": "application/json", ...extraHeaders } });
}

export async function fetchToplist(query) {
  const results = [];
  let rows = [];
  let page = 1;
  for (; page <= MAX_PAGES; page += 1) {
    const part = (await callAction(TOPLISTS_PAGE, "getTopListsData", buildToplistFilters(query, page))).data?.results || [];
    results.push(...part);
    rows = toplistRows(results, query);
    if (rows.length >= query.limit || part.length < PAGE_SIZE) break;
  }
  return { rows: rankRows(rows, query), source: TOPLISTS_PAGE, pagesRead: Math.min(page, MAX_PAGES) };
}

export default async function handler(req) {
  if (req.method !== "GET") return json(405, { error: "Method not allowed." });

  let query;
  try {
    query = readToplistQuery(new URL(req.url).searchParams);
  } catch (err) {
    return json(400, { error: err.message });
  }

  try {
    const { rows, source, pagesRead } = await fetchToplist(query);
    return json(
      200,
      { ...query, source, pagesRead, fetchedAt: new Date().toISOString(), rows },
      { "Cache-Control": "public, max-age=600", "Netlify-CDN-Cache-Control": "public, s-maxage=1800, stale-while-revalidate=86400" },
    );
  } catch (err) {
    console.error("[wa-toplist]", err.message);
    return json(502, { error: "Could not read the World Athletics toplist.", detail: err.message });
  }
}
