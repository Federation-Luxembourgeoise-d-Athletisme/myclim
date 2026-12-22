import test from "node:test";
import assert from "node:assert/strict";
import { ageCategories, applyRecordChanges, diffRecordSets, entryNations, recordEventKey } from "../src/app/record-sets.js";
import { markValue } from "../src/app/statistics-levels.js";
import { normalizeNoc } from "../src/app/record-nations.js";
import { parseRecordPage, pagesForScope } from "../netlify/functions/_records/wiki-core.mjs";
import { parseFlaRecords } from "../netlify/functions/_records/fla-core.mjs";

const header = "!Event\n!Record\n!Athlete\n!Nationality\n!Date\n!Meet\n!Place\n!{{Abbr|Ref.|Reference}}";
const europe = pagesForScope("areas")[0];

test("wikitable: rowspans, hand times, ties and templates", () => {
  const text = `==Outdoor==\n===Men===\n{|\n|-\n${header}\n|-\n|[[High jump]]\n|2.42 m\n|X\n|{{SWE}}\n|1 May 1987\n|\n|Y\n|\n|}\n==Indoor==\n===Men===\n{| class="wikitable"\n|-\n${header}\n|-\n|rowspan=3|[[60 metres|60 m]]\n|6.41 {{AthAbbr|A}}<ref>{{cite web|title=a|b}}</ref>\n|[[Marcell Jacobs]]\n|{{flagu|Italy}}\n|19 March 2022\n|[[Meet|M]]\n|[[Belgrade]], Serbia\n|\n|-style="background:pink"\n|6.3 {{AthAbbr|h}}\n|Hand Timed\n|{{GDR}}\n|1 May 1970\n|\n|Z\n|\n|-\n|6.41\n|[[Dwain (athlete)|Dwain C]]\n|{{GBR2}}\n|7 March 2009\n|\n|[[Turin]], Italy\n|\n|-\n|[[Mile walk]]\n|5:30.00\n|Walker\n|{{GBR2}}\n|7 March 2009\n|\n|Q\n|\n|}\n`;
  assert.deepEqual(parseRecordPage(text, europe), {
    "60m|M": { mark: "6.41", athlete: "Marcell Jacobs", nation: "ITA", date: "2022-03-19", place: "Belgrade, Serbia", note: "altitude", others: ["Dwain C"] },
  });
});

test("youth pages: senior hurdles win over lower ones", () => {
  const row = (height, mark, name) => `|-\n|[[60 metres hurdles|60 m hurdles]] (${height}&nbsp;cm)\n|${mark}\n|${name}\n|{{USA}}\n|1 May 2020\n|\n|P\n|\n`;
  const text = `==Indoor==\n===Boys===\n{|\n|-\n${header}\n${row("91.4", "7.43", "Low")}${row("106.7", "7.75", "High")}${row("99/100", "7.62", "Mid")}|}`;
  const page = pagesForScope("world").find((p) => p.category === "u18");
  assert.equal(parseRecordPage(text, page)["60mhurdles|M"].athlete, "High");
});

test("FLA base: indoor lists, German names, same-day typing errors ignored", () => {
  const record = (event, result, firstname, lastname) => ({ event, result, firstname, lastname, town: "Boston", country: "USA", date: "2024-02-03T00:00:00" });
  const [set] = parseFlaRecords({ generatedAt: "2026-12-22T10:00:00Z", lists: [
    { code: "NR", environment: "indoor", className: "Seniors masc.", name: "Records Nationaux Indoor Hommes", records: [record("1500 m", "3:35,99", "Charles", "GRETHEN"), record("1500 m", "3:35,99", "David", "Fiegen"), record("Stabhochsprung", "5,40", "Fabian", "Mores")] },
    { code: "NR", environment: "outdoor", className: "Seniors masc.", name: "Outdoor", records: [record("60 m", "6,50", "A", "B")] },
  ] });
  assert.equal(set.id, "nation-LUX-senior");
  assert.deepEqual(Object.keys(set.records), ["1500m|M", "polevault|M"]);
  assert.equal(set.records["1500m|M"].athlete, "Charles Grethen");
  assert.equal(set.records["1500m|M"].others, undefined);
});

test("diff: hand edits and worse marks are not ticked; only accepted rows are saved", () => {
  const base = { id: "world-senior", kind: "world", category: "senior" };
  const current = [{ ...base, records: { "60m|M": { mark: "6.34", athlete: "A" }, "highjump|W": { mark: "2.08", athlete: "B" }, "800m|W": { mark: "1:55.00", athlete: "C", manual: true } } }];
  const found = [{ ...base, records: { "60m|M": { mark: "6.40", athlete: "Z" }, "highjump|W": { mark: "2.09", athlete: "D" }, "800m|W": { mark: "1:54.00", athlete: "E" }, "mile|W": { mark: "4:13.31", athlete: "F" } } }];
  const changes = diffRecordSets(current, found);
  assert.deepEqual(Object.fromEntries(changes.map((c) => [c.key, c.checked])), { "60m|M": false, "highjump|W": true, "800m|W": false, "mile|W": true });
  const [saved] = applyRecordChanges(current, found, changes.filter((c) => c.checked));
  assert.deepEqual(Object.entries(saved.records).map(([k, r]) => `${k} ${r.mark}`), ["60m|M 6.34", "highjump|W 2.09", "800m|W 1:55.00", "mile|W 4:13.31"]);
});

test("events, nations and ages", () => {
  assert.equal(recordEventKey("1 Mile"), "mile");
  assert.equal(recordEventKey("60 m Hürden".replace(/hürden/i, "hurdles")), "60mhurdles");
  assert.equal(recordEventKey("3000 m walk"), "");
  assert.equal(normalizeNoc("DEU"), "GER");
  assert.deepEqual(entryNations([{ nationality: "deu" }, { nationality: "FRA", status: "out" }, { nationality: "KEN" }]), ["GER", "KEN", "LUX"]);
  assert.deepEqual(ageCategories(2010, 2027), ["u18", "u20", "u23"]);
  assert.deepEqual(ageCategories(2005, 2027), ["u23"]);
});

test("old meeting records written 3.34.63 are read as minutes", () => {
  assert.equal(markValue("3.34.63"), 214.63);
  assert.equal(markValue("2.21.12"), 141.12);
  assert.equal(markValue("6.55i"), 6.55);
  assert.equal(markValue("1:48.91"), 108.91);
});
