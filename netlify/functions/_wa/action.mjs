/**
 * World Athletics' new site serves its statistics through Next.js server actions:
 * the page posts its filters to itself with the id of the action. These ids change
 * when WA redeploys, so they are read from the page's scripts.
 * Used with World Athletics' consent (its website notice requires it).
 */

export const WA_SITE = "https://www.worldathletics.org";
const USER_AGENT = "athletics-statistics-reader/1.0";

const actionIds = new Map(); // kept while the function stays warm

/** Script addresses of a page, where the action ids are found. */
export function scriptUrls(html) {
  return [...new Set([...String(html).matchAll(/(?:https:\/\/www\.worldathletics\.org)?\/[\w./-]*_next\/static\/chunks\/[\w.~-]+\.js/g)].map((m) => new URL(m[0], WA_SITE).href))];
}

export function findActionId(script, name) {
  return String(script).match(new RegExp(`createServerReference\\)?\\("([0-9a-f]{30,})"[^)]*"${name}"\\)`))?.[1] || null;
}

/** Answer of an action → its data; throws when WA answered something else. */
export function parseActionResponse(text) {
  const line = String(text).split("\n").find((l) => l.startsWith("1:{"));
  if (!line) throw new Error("World Athletics gave no data for this request.");
  return JSON.parse(line.slice(2));
}

async function getText(url) {
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(12_000) });
  if (!res.ok) throw new Error(`World Athletics: HTTP ${res.status}`);
  return res.text();
}

async function readActionId(page, name) {
  const scripts = scriptUrls(await getText(page));
  try {
    return await Promise.any(scripts.map(async (url) => {
      const id = findActionId(await getText(url), name);
      if (!id) throw new Error("not in this script");
      return id;
    }));
  } catch {
    throw new Error("World Athletics changed its statistics pages.");
  }
}

async function post(page, name, filters) {
  const res = await fetch(page, {
    method: "POST",
    headers: { "Next-Action": actionIds.get(name), "Content-Type": "text/plain;charset=UTF-8", Accept: "text/x-component", "User-Agent": USER_AGENT },
    body: JSON.stringify([filters]),
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`World Athletics: HTTP ${res.status}`);
  return parseActionResponse(await res.text());
}

export async function callAction(page, name, filters) {
  const known = actionIds.has(name);
  if (!known) actionIds.set(name, await readActionId(page, name));
  try {
    return await post(page, name, filters);
  } catch (err) {
    if (!known) throw err;
    // WA may have redeployed since: read the id again, once.
    actionIds.set(name, await readActionId(page, name));
    return post(page, name, filters);
  }
}
