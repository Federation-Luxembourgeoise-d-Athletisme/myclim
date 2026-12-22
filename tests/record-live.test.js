import test from "node:test";
import assert from "node:assert/strict";
import { athleteTargets, currentSheetKey, eventThreats, gapText } from "../src/app/record-live.js";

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
  assert.equal(gapText(target.gap, true), "3 cm");
});

test("current event follows Luxembourg time, on the meeting day only", () => {
  const sheets = [{ key: "a", slots: [{ time: "16:10" }, { time: "18:00" }] }, { key: "b", slots: [{ time: "16:30" }] }];
  const at = (utc) => currentSheetKey(sheets, "2027-01-17", new Date(utc));
  assert.equal(at("2027-01-17T14:00:00Z"), "a");
  assert.equal(at("2027-01-17T15:35:00Z"), "b");
  assert.equal(at("2027-01-17T17:05:00Z"), "a");
  assert.equal(at("2027-01-16T15:35:00Z"), null);
});
