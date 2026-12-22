/**
 * World Athletics toplists (/app/resultats/toplists) — indoor events and
 * the discipline names used by /api/wa/toplist (netlify/functions/wa-toplist.mjs).
 * `missing`: not offered in WA's new top lists (seen 2026-12-22).
 * `canonical` = canonicalDiscipline() of the event, to match meeting entries.
 */

export const TOPLIST_EVENTS = [
  { type: "sprints", discipline: "60-metres", canonical: "60m", label: "60 m" },
  { type: "sprints", discipline: "200-metres", canonical: "200m", label: "200 m" },
  { type: "sprints", discipline: "400-metres", canonical: "400m", label: "400 m" },
  { type: "middlelong", discipline: "800-metres", canonical: "800m", label: "800 m" },
  { type: "middlelong", discipline: "1500-metres", canonical: "1500m", label: "1500 m" },
  { type: "middlelong", discipline: "one-mile", canonical: "mile", label: "Mile" },
  { type: "middlelong", discipline: "3000-metres", canonical: "3000m", label: "3000 m" },
  { type: "hurdles", discipline: "60-metres-hurdles", canonical: "60mhurdles", label: "60 m haies", labelEn: "60 m hurdles", missing: true },
  { type: "jumps", discipline: "high-jump", canonical: "highjump", label: "Hauteur", labelEn: "High jump" },
  { type: "jumps", discipline: "pole-vault", canonical: "polevault", label: "Perche", labelEn: "Pole vault" },
  { type: "jumps", discipline: "long-jump", canonical: "longjump", label: "Longueur", labelEn: "Long jump" },
  { type: "jumps", discipline: "triple-jump", canonical: "triplejump", label: "Triple saut", labelEn: "Triple jump" },
  { type: "throws", discipline: "shot-put", canonical: "shotput", label: "Poids", labelEn: "Shot put" },
];

export const TOPLIST_ZONES = [
  { value: "world", label: "Monde", labelEn: "World", regionType: "world", region: "" },
  { value: "europe", label: "Europe", labelEn: "Europe", regionType: "area", region: "europe" },
  { value: "lux", label: "Luxembourg", labelEn: "Luxembourg", regionType: "countries", region: "lux" },
  { value: "fra", label: "France", labelEn: "France", regionType: "countries", region: "fra" },
  { value: "bel", label: "Belgique", labelEn: "Belgium", regionType: "countries", region: "bel" },
  { value: "ger", label: "Allemagne", labelEn: "Germany", regionType: "countries", region: "ger" },
];

export function eventKey(event) {
  return `${event.type}/${event.discipline}`;
}

export function toplistApiUrl({ event, sex, age, season, zone, indoorOnly, limit }) {
  const zoneDef = TOPLIST_ZONES.find((z) => z.value === zone) || TOPLIST_ZONES[0];
  const params = new URLSearchParams({
    discipline: event.discipline,
    sex,
    age,
    season: String(season),
    regionType: zoneDef.regionType,
    limit: String(limit),
  });
  if (zoneDef.region) params.set("region", zoneDef.region);
  if (indoorOnly) params.set("indoorOnly", "1");
  return `/api/wa/toplist?${params}`;
}
