import test from "node:test";
import assert from "node:assert/strict";
import { mergeSources, parseWaRecords, waTargets, waTypesForScopes } from "../netlify/functions/_records/wa-core.mjs";
import { lookupBatches, newRows } from "../functions/src/records-watch.js";

const row = (recordTypeId, disciplineCode, result, firstName, lastName, extra = {}) => ({
  recordTypeId, disciplineCode, genderCode: "w", result, resultRaw: result.replace("*", ""), environment: "indoor", dateIso: "2026-02-19", venueDisplayName: "Liévin (FRA) (i)",
  athlete: { firstName, lastName, nationalityCode: "GBR" }, pending: false, equal: false, ...extra,
});

test("WA records: short track codes, ties, pending marks, outdoor and other lists left out", () => {
  const types = waTypesForScopes(["world", "LUX"]);
  assert.deepEqual(types.map((t) => t.id), ["world-senior", "world-u20", "world-u18"]);
  assert.deepEqual(waTargets(waTypesForScopes(["areas"])).targets[0], { id: 12, areaCode: "EUR" });
  const [senior, u20] = parseWaRecords({ rows: [
    row(1, "800sh", "1:54.87", "Keely", "HODGKINSON"), row(1, "800", "1:53.28", "Jarmila", "KRATOCHVÍLOVÁ", { environment: "outdoor" }),
    row(1, "60H", "7.65", "Devynne", "CHARLTON"), row(1, "60H", "7.65", "Devynne", "CHARLTON", { equal: true }), row(1, "60", "6.92", "Irina", "PRIVALOVA"), row(1, "60", "6.92", "Other", "NAME", { equal: true }),
    row(2, "1500sh", "4:01.23*", "Saron", "BERHE", { pending: true }), row(1, "5000sh", "14:18.86", "Genzebe", "DIBABA"),
  ] }, types, "2026-12-22");
  assert.deepEqual(Object.keys(senior.records), ["800m|W", "60mhurdles|W", "60m|W"]);
  assert.deepEqual(senior.records["800m|W"], { mark: "1:54.87", athlete: "Keely Hodgkinson", nation: "GBR", date: "2026-02-19", place: "Liévin (FRA)", note: "" });
  assert.equal(senior.records["60mhurdles|W"].others, undefined);
  assert.deepEqual(senior.records["60m|W"].others, ["Other Name"]);
  assert.deepEqual([u20.records["1500m|W"].mark, u20.records["1500m|W"].note], ["4:01.23", "en attente de ratification"]);
});

test("WA wins, Wikipedia fills the gaps and says so, or answers alone when WA is down", () => {
  const wiki = [
    { id: "world-senior", source: "Wikipedia", sourceUrl: "https://w", records: { "60m|W": { mark: "6.95" }, "highjump|W": { mark: "2.08" } } },
    { id: "world-u23", source: "Wikipedia", records: { "60m|W": { mark: "7.00" } } },
  ];
  const merged = mergeSources([{ id: "world-senior", source: "World Athletics", records: { "60m|W": { mark: "6.92" } } }, { id: "world-u20", records: {} }], wiki);
  assert.deepEqual(merged.map((set) => set.id), ["world-senior", "world-u23"]);
  assert.deepEqual(merged[0].records, { "60m|W": { mark: "6.92" }, "highjump|W": { mark: "2.08", source: "Wikipedia", sourceUrl: "https://w" } });
  assert.deepEqual(mergeSources([], wiki), wiki);
});

test("daily lookup: scopes in batches, only rows never seen before are announced", () => {
  assert.deepEqual(lookupBatches([{ nation: "FRA" }, {}], [{ nationality: "deu" }, { nationality: "KEN", status: "OUT" }, { nationality: "Belgium" }]), [["world", "areas", "DEU", "FRA", "LUX"]]);
  const many = Array.from({ length: 30 }, (_, i) => ({ nationality: `A${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}` }));
  assert.deepEqual(lookupBatches([], many).map((batch) => batch.length), [18, 15]);
  const set = (records) => [{ id: "w", records }];
  const saved = set({ a: { mark: "7.00", athlete: "X" }, b: { mark: "2.00", manual: true }, c: { mark: "5" } });
  const found = set({ a: { mark: "6.99", athlete: "Y" }, b: { mark: "2.05" }, c: { mark: "5" }, d: { mark: "9" } });
  assert.deepEqual(newRows(saved, found, []), ["w|a", "w|d"]);
  assert.deepEqual(newRows(saved, found, found), []);
});
