/**
 * Netlify Function — World Athletics toplists (top N of a season list).
 *
 * Route (via netlify.toml redirect):
 *   GET /api/wa/toplist?type=sprints&discipline=60-metres&sex=men&age=senior
 *       &season=2026&regionType=world|area|countries&region=europe|lux
 *       &limit=30&indoorOnly=1&allResults=1
 *
 * Reads the public toplist pages of worldathletics.org (see _wa/toplist-core.mjs).
 * With indoorOnly, more pages are read until `limit` indoor marks are found.
 */

import { PAGE_SIZE, buildToplistUrl, parseToplistHtml, readToplistQuery, selectToplistRows } from "./_wa/toplist-core.mjs";

const MAX_PAGES = 5;

function json(status, payload, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      ...extraHeaders,
    },
  });
}

async function fetchPage(url) {
  const res = await fetch(url, {
    headers: { Accept: "text/html", "User-Agent": "Mozilla/5.0 (compatible; toplist-reader)" },
    redirect: "follow",
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`WA HTTP ${res.status} on ${url}`);
  return res.text();
}

export async function fetchToplist(query) {
  const rows = [];
  const sources = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const url = buildToplistUrl(query, page);
    sources.push(url);
    const pageRows = parseToplistHtml(await fetchPage(url));
    rows.push(...pageRows);
    const enough = query.indoorOnly ? rows.filter((r) => r.indoor).length >= query.limit : rows.length >= query.limit;
    if (enough || pageRows.length < PAGE_SIZE) break;
  }
  return { rows: selectToplistRows(rows, query), source: sources[0], pagesRead: sources.length };
}

export default async function handler(req) {
  if (req.method === "OPTIONS") return json(204, {});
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
      { "Cache-Control": "public, max-age=1800" },
    );
  } catch (err) {
    console.error("[wa-toplist]", err.message);
    return json(502, { error: "Could not read the World Athletics toplist.", detail: err.message });
  }
}
