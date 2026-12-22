import test from "node:test";
import assert from "node:assert/strict";
import { liveHighlights, eventThreats, resultVerdict } from "../src/app/record-live.js";
import { buildPost } from "../src/app/record-post.js";
import { entryRank, listRanks, ordinal, resultRanks, seasonSets } from "../src/app/season-marks.js";

const key = "60m|W";
const day = "2027-01-17";
const row = (rank, mark, name, country, waid = null, date = "2027-01-10") => ({ rank, mark, name, country, waid, date });
const fill = (from, country) => Array.from({ length: 12 - from }, (_, i) => row(from + i, (7.1 + i / 100).toFixed(2), `Fill ${"abcdefghijkl"[i]}`, country));
const world = [row(1, "7.02", "Julien Alfred", "LCA", 1), row(2, "7.05", "Zaynab Dosso", "ITA", 2), ...fill(3, "USA")];
const europe = [row(1, "7.05", "Zaynab Dosso", "ITA", 2), ...fill(2, "FRA")];
const lux = [row(1, "7.12", "Patrizia Van Der Weken", "LUX", 7), row(2, "7.60", "Demo Lux", "LUX", 8)];
const zones = { world, europe, lux };
const entry = (id, firstName, lastName, nationality, waid, pbValue = 7.01, sbValue = null) => ({ athlete: { id, firstName, lastName, nationality, waid, birthYear: 1999 }, pbValue, sbValue });
const pat = entry("1", "Patrizia", "VAN DER WEKEN", "LUX", "7", 7.01, 7.12);
const usa = entry("2", "Demo", "American", "USA", "9", 7.0, 7.2);
const sheet = { key, label: "60 m femmes", field: false, record: null, entries: [pat, usa], slots: [] };
const sets = seasonSets({ [key]: zones }, 2027, day);
const verdict = (value, e, others) => resultVerdict(value, e, sheet, sets, 2027, "fr", others);
const hits = (v) => v.targets.filter((t) => ["beaten", "equalled"].includes(t.outcome)).map((t) => `${t.id} ${t.outcome}`);

test("season leads: only the zones of the athlete, widest one announced", () => {
  assert.deepEqual(sets.map((s) => s.id), ["season-world", "season-europe", "season-lux"]);
  assert.deepEqual(hits(verdict(7.01, pat)), ["season-world beaten"]);
  assert.deepEqual(hits(verdict(7.02, pat)), ["season-world equalled", "season-europe beaten"]);
  assert.deepEqual(hits(verdict(7.05, pat)), ["season-europe equalled", "season-lux beaten"]);
  assert.deepEqual(hits(verdict(7.04, usa)), []);
  assert.equal(verdict(7.01, usa).targets[0].label, "Meilleure perf mondiale 2027");
});

test("no lead before the season has really started, nor against today's own mark", () => {
  assert.deepEqual(seasonSets({ [key]: { world: world.slice(0, 9), europe: [], lux: [] } }, 2027, day), []);
  const today = { ...zones, lux: [row(1, "7.03", "Patrizia Van Der Weken", "LUX", 7, day), ...lux.slice(1)] };
  assert.equal(seasonSets({ [key]: today }, 2027, day).find((s) => s.id === "season-lux").records[key].mark, "7.60");
});

test("rank of a typed result: 2nd to 10th, own mark and other typed results counted once", () => {
  const ranks = (value, e, others) => resultRanks(value, e.athlete, false, zones, day, others).map((r) => `${r.zone.id} ${r.rank}`);
  assert.deepEqual(ranks(7.04, pat), ["world 2"]);
  assert.deepEqual(ranks(7.09, pat), ["world 3", "europe 2"]);
  assert.deepEqual(ranks(7.12, pat), []); // SB déjà aussi bon
  assert.deepEqual(ranks(7.09, usa, [{ entry: pat, value: 7.06 }]), ["world 4"]);
  assert.deepEqual(ranks(7.09, usa, [{ entry: entry("3", "Zaynab", "DOSSO", "ITA", 2), value: 7.0 }]), ["world 3"]);
  assert.deepEqual(resultRanks(7.04, pat.athlete, false, undefined, day), []);
});

test("field events: further is better", () => {
  const list = Array.from({ length: 10 }, (_, i) => row(i + 1, (6.9 - i / 10).toFixed(2), `J ${"abcdefghij"[i]}`, "USA"));
  assert.deepEqual(resultRanks(6.75, pat.athlete, true, { world: list }, day).map((r) => r.rank), [3]);
});

test("places in the lists and among the entries", () => {
  assert.deepEqual(listRanks(pat.athlete, zones).map((r) => [r.zone.id, r.rank]), [["lux", 1]]);
  assert.deepEqual(listRanks({ firstName: "Zaynab", lastName: "DOSSO", nationality: "ITA" }, zones).map((r) => r.rank), [2, 1]);
  assert.deepEqual(entryRank(usa, sheet), { rank: 2, total: 2 });
  assert.equal(entryRank({ ...usa, pacer: true }, sheet), null);
  assert.deepEqual([1, 2, 3, 11, 22].map((n) => ordinal(n, "en")), ["1st", "2nd", "3rd", "11th", "22nd"]);
});

test("threats, live feed and post use the season leads", () => {
  assert.deepEqual(eventThreats(sheet, sets, 2027).map((t) => t.id), ["season-lux", "season-europe", "season-world"]);
  const feed = liveHighlights([sheet], sets, 2027, { [`${key}|1`]: { mark: "7.01", at: new Date() } });
  assert.equal(feed[0].hits[0].id, "season-world");
  const fr = buildPost(verdict(7.01, pat), pat, sheet, sets, "fr");
  assert.match(fr, /^🔥 Meilleure performance mondiale de l'année en salle !/);
  assert.match(fr, /🔥 Meilleure performance mondiale de l'année en salle : ancienne marque 7\.02 \(Julien Alfred\)/);
  assert.match(buildPost(verdict(7.02, pat), pat, sheet, sets, "en"), /^🔥 World indoor lead 2027 equalled!/);
  const ranked = buildPost(verdict(7.06, pat), pat, sheet, sets, "fr", resultRanks(7.06, pat.athlete, false, zones, day));
  assert.match(ranked, /📊 3e performance mondiale de l'année en salle/);
});
