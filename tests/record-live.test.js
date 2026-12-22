import test from "node:test";
import assert from "node:assert/strict";
import { athleteTargets, currentSheetKey, eventThreats, gapText, liveHighlights, parseTypedMark, resultVerdict } from "../src/app/record-live.js";

const key = "60m|W";
const set = (id, extra, mark, athlete = "X") => ({ id, category: "senior", ...extra, records: { [key]: { mark, athlete } } });
const sets = [
  set("world-senior", { kind: "world" }, "6.92"),
  set("world-u20", { kind: "world", category: "u20" }, "7.07"),
  set("area-europe", { kind: "area", area: "europe" }, "6.92"),
  set("area-africa", { kind: "area", area: "africa" }, "6.97"),
  set("nation-LUX-senior", { kind: "nation", nation: "LUX" }, "7.01", "Patrizia Van der Weken"),
  set("nation-GER-senior", { kind: "nation", nation: "GER" }, "7.04"),
  set("std", { kind: "standard", area: "europe", name: "Minima" }, "7.17", ""),
];
const entry = (id, firstName, lastName, nationality, pbValue, birthYear) => ({ athlete: { id, firstName, lastName, nationality, birthYear }, pbValue });
const lux = entry("1", "Patrizia", "VAN DER WEKEN", "LUX", 7.01, 1999);
const ger = entry("2", "Demo", "Junior", "DEU", 7.3, 2009);
const ngr = entry("3", "Demo", "Africa", "NGR", 7.02, 2000);
const sheet = { key, field: false, record: { mark: "7.07", fullName: "VAN DER WEKEN Patrizia", noc: "LUX", year: 2025 }, entries: [ger, lux, ngr], slots: [{ time: "16:10" }] };

test("an athlete only gets the records that concern them", () => {
  const ids = (e) => athleteTargets(e, sheet, sets, 2027).map((t) => t.id).sort();
  assert.deepEqual(ids(lux), ["area-europe", "meeting", "nation-LUX-senior", "std", "world-senior"]);
  assert.deepEqual(ids(ger), ["area-europe", "meeting", "nation-GER-senior", "std", "world-senior", "world-u20"]);
  assert.deepEqual(ids(ngr), ["area-africa", "meeting", "world-senior"]);
  const own = athleteTargets(lux, sheet, sets, 2027);
  assert.equal(own.find((t) => t.id === "nation-LUX-senior").status, "holder");
  assert.equal(own.find((t) => t.id === "std").status, "better");
  assert.equal(own.find((t) => t.id === "world-senior").status, "far");
});

test("threats: closest first, standards last, out-of-reach athletes left out", () => {
  const threats = eventThreats(sheet, sets, 2027);
  assert.deepEqual(threats.map((t) => [t.id, t.athletes.map((a) => a.entry.athlete.id).join()]), [["meeting", "1,3"], ["nation-LUX-senior", "1"], ["area-africa", "3"], ["std", "1"]]);
});

test("field events: higher is better, gaps in cm", () => {
  const field = { key: "highjump|M", field: true, record: null, entries: [], slots: [] };
  const [target] = athleteTargets(entry("9", "A", "B", "FRA", 2.32, 2000), field, [{ id: "w", kind: "world", category: "senior", records: { "highjump|M": { mark: "2.35" } } }], 2027);
  assert.equal(target.status, "close");
  assert.equal(gapText(target.gap, true), "3\u00a0cm");
});

test("current event follows Luxembourg time, on the meeting day only", () => {
  const sheets = [{ key: "a", slots: [{ time: "16:10" }, { time: "18:00" }] }, { key: "b", slots: [{ time: "16:30" }] }];
  const at = (utc) => currentSheetKey(sheets, "2027-01-17", new Date(utc));
  assert.equal(at("2027-01-17T14:00:00Z"), "a");
  assert.equal(at("2027-01-17T15:35:00Z"), "b");
  assert.equal(at("2027-01-17T17:05:00Z"), "a");
  assert.equal(at("2027-01-16T15:35:00Z"), null);
});

test("typed marks: comma keypad, minutes, incomplete or implausible input refused", () => {
  assert.equal(parseTypedMark("7,05", 7.01), 7.05);
  for (const text of ["3,34,63", "3.34.63", "3:34.63"]) assert.equal(parseTypedMark(text, 215), 214.63);
  for (const text of ["", "7", "7.0", "705", "DNF", "70.50"]) assert.equal(parseTypedMark(text, 7.01), null);
  assert.equal(parseTypedMark("3.34", 215), null);
  assert.equal(parseTypedMark("1:75.00", 107), null);
});

test("result verdict: beaten, equalled, missed, most prestigious first", () => {
  const verdict = resultVerdict(7.01, lux, sheet, sets, 2027);
  assert.deepEqual(verdict.targets.map((t) => [t.id, t.outcome, t.margin]), [
    ["nation-LUX-senior", "equalled", 0], ["meeting", "beaten", 0.06], ["std", "beaten", 0.16], ["world-senior", "missed", -0.09], ["area-europe", "missed", -0.09],
  ]);
  assert.equal(verdict.pb, 0);
  assert.equal(resultVerdict(7.00, lux, sheet, sets, 2027).pb, 0.01);
});

test("two athletes under the same record: only the best one gets it, standards stay for both", () => {
  const others = [{ entry: lux, value: 7.0 }, { entry: ngr, value: 7.03 }];
  const second = resultVerdict(7.03, ngr, sheet, sets, 2027, "fr", others);
  assert.equal(second.targets.find((t) => t.id === "meeting").outcome, "surpassed");
  assert.equal(second.targets.find((t) => t.id === "meeting").better.value, 7);
  assert.equal(resultVerdict(7.0, lux, sheet, sets, 2027, "fr", others).targets.find((t) => t.id === "meeting").outcome, "beaten");
  // Le record d'Allemagne n'est pas « repris » par une Luxembourgeoise plus rapide ; les minima restent réussis.
  const german = resultVerdict(7.02, ger, sheet, sets, 2027, "fr", others);
  assert.equal(german.targets.find((t) => t.id === "nation-GER-senior").outcome, "beaten");
  assert.equal(german.targets.find((t) => t.id === "std").outcome, "beaten");
});

test("result verdict in field events", () => {
  const field = { key: "highjump|M", field: true, record: { mark: "2.30", year: 2020 }, entries: [], slots: [] };
  const verdict = resultVerdict(2.33, entry("9", "A", "B", "FRA", 2.32, 2000), field, [], 2027);
  assert.deepEqual([verdict.targets[0].outcome, verdict.targets[0].margin, verdict.pb], ["beaten", 0.03, 0.01]);
});

test("highlights: latest first, only results that reach something", () => {
  const rows = {
    [`${key}|1`]: { mark: "7.00", at: new Date(1000) },
    [`${key}|2`]: { mark: "7,02", at: new Date(3000) },
    [`${key}|3`]: { mark: "7.03", at: new Date(2000) },
    [`${key}|gone`]: { mark: "7.03", at: new Date(2000) },
  };
  const list = liveHighlights([sheet], sets, 2027, rows);
  assert.deepEqual(list.map((row) => [row.entry.athlete.id, row.hits.map((hit) => hit.id).join()]), [
    ["2", "nation-GER-senior,world-u20,std"], ["1", "nation-LUX-senior,meeting,std"],
  ]);
});
