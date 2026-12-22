import { useEffect, useMemo, useState } from "react";
import { SEASON_ZONES, toplistEventOf } from "./season-marks";
import { TOPLIST_ZONES, toplistApiUrl } from "./wa-toplist-config";

// Listes de la saison pour En direct. Gardées sur l'appareil : si World Athletics
// ou le réseau de la salle ne répond pas, la dernière lecture reste affichée.
const DEPTH = 100;
const FRESH_MS = 10 * 60 * 1000;
const STORE = "myclim-season-list:";

function readStored(id) {
  try { return JSON.parse(localStorage.getItem(STORE + id)) || null; } catch { return null; }
}

function store(id, value) {
  try { localStorage.setItem(STORE + id, JSON.stringify(value)); } catch { /* stockage plein ou refusé */ }
}

async function loadList(sheetKey, zoneId, season, signal) {
  const url = toplistApiUrl({
    event: toplistEventOf(sheetKey), sex: sheetKey.endsWith("|W") ? "women" : "men", age: "senior", season,
    zone: TOPLIST_ZONES.find((zone) => zone.value === zoneId).value, indoorOnly: true, limit: DEPTH,
  });
  const response = await fetch(url, { signal });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !Array.isArray(payload.rows)) throw new Error(payload.detail || payload.error || `HTTP ${response.status}`);
  return {
    at: Date.parse(payload.fetchedAt) || Date.now(),
    readAt: Date.now(),
    rows: payload.rows.map((row) => ({ rank: row.rank, mark: row.mark, name: `${row.firstName} ${row.lastName}`.trim(), waid: row.waid, country: row.country, date: row.date })),
  };
}

/**
 * wanted : [{ key, season }] → { lists: { [season]: { [key]: { world, europe, lux } } }, at, error, loading }
 * at = lecture la plus ancienne des listes affichées.
 */
export function useSeasonLists(wanted) {
  const ids = [...new Set(wanted.filter(({ key }) => toplistEventOf(key) && !toplistEventOf(key).missing)
    .flatMap(({ key, season }) => SEASON_ZONES.map((zone) => `${season}/${zone.id}/${key}`)))].sort().join(" ");
  const [loaded, setLoaded] = useState({});
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), FRESH_MS);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!ids) return undefined;
    const controller = new AbortController();
    ids.split(" ").forEach(async (id) => {
      const stored = readStored(id);
      if (stored) setLoaded((state) => ({ ...state, [id]: stored }));
      if (stored && Date.now() - stored.readAt < FRESH_MS) return;
      const [season, zone, key] = id.split("/");
      try {
        const list = await loadList(key, zone, Number(season), controller.signal);
        store(id, list);
        setLoaded((state) => ({ ...state, [id]: list }));
      } catch (err) {
        if (!controller.signal.aborted) setLoaded((state) => ({ ...state, [id]: { ...(stored || { rows: [] }), error: err.message } }));
      }
    });
    return () => controller.abort();
  }, [ids, tick]);

  return useMemo(() => {
    const lists = {};
    const status = {};
    (ids ? ids.split(" ") : []).forEach((id) => {
      const [season, zone, key] = id.split("/");
      const list = loaded[id];
      const state = ((status[season] ||= {})[key] ||= { loading: false, error: "", at: null });
      if (!list) { state.loading = true; return; }
      if (list.error) state.error = list.error;
      if (list.at && (!state.at || list.at < state.at)) state.at = list.at;
      if (!list.error || list.at) ((lists[season] ||= {})[key] ||= {})[zone] = list.rows;
    });
    return { lists, status };
  }, [ids, loaded]);
}
