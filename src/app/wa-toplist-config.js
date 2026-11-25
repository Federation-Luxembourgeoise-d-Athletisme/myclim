/**
 * World Athletics toplists (/app/resultats/toplists) — indoor events and
 * the WA URL slugs used by /api/wa/toplist (netlify/functions/wa-toplist.mjs).
 */

export const TOPLIST_EVENTS = [
  { type: "sprints", discipline: "60-metres", label: "60 m" },
  { type: "sprints", discipline: "200-metres", label: "200 m" },
  { type: "sprints", discipline: "400-metres", label: "400 m" },
  { type: "middlelong", discipline: "800-metres", label: "800 m" },
  { type: "middlelong", discipline: "1500-metres", label: "1500 m" },
  { type: "middlelong", discipline: "one-mile", label: "Mile" },
  { type: "middlelong", discipline: "3000-metres", label: "3000 m" },
  { type: "hurdles", discipline: "60-metres-hurdles", label: "60 m haies", labelEn: "60 m hurdles" },
  { type: "jumps", discipline: "high-jump", label: "Hauteur", labelEn: "High jump" },
  { type: "jumps", discipline: "pole-vault", label: "Perche", labelEn: "Pole vault" },
  { type: "jumps", discipline: "long-jump", label: "Longueur", labelEn: "Long jump" },
  { type: "jumps", discipline: "triple-jump", label: "Triple saut", labelEn: "Triple jump" },
  { type: "throws", discipline: "shot-put", label: "Poids", labelEn: "Shot put" },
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
    type: event.type,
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
