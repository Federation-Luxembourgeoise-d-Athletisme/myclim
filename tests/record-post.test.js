import test from "node:test";
import assert from "node:assert/strict";
import { resultVerdict } from "../src/app/record-live.js";
import { buildPost, recordTitle } from "../src/app/record-post.js";
import { nationFlag } from "../src/app/record-sets.js";

const nbsp = "\u00a0";
const key = "60m|W";
const sets = [
  { id: "nation-LUX-senior", kind: "nation", nation: "LUX", category: "senior", records: { [key]: { mark: "7.01", athlete: "Patrizia Van der Weken", date: "2026-02-01" } } },
  { id: "world-u20", kind: "world", category: "u20", records: { [key]: { mark: "7.07", athlete: "Ewa Swoboda", date: "2016-02-12" } } },
  { id: "area-europe", kind: "area", area: "europe", category: "senior", records: { [key]: { mark: "6.92" } } },
  { id: "std", kind: "standard", area: "europe", name: "Minima Euro indoor Valence 2027", nameEn: "European Indoors Valencia 2027 standard", records: { [key]: { mark: "7.17" } } },
];
const sheet = { key, label: "60 m femmes", field: false, record: { mark: "7.07", fullName: "VAN DER WEKEN Patrizia", noc: "LUX", year: 2025 }, entries: [], slots: [] };
const lux = { athlete: { id: "1", firstName: "Patrizia", lastName: "VAN DER WEKEN", nationality: "LUX", birthYear: 1999 }, pbValue: 7.01 };
const post = (value, language, entry = lux, s = sheet) => buildPost(resultVerdict(value, entry, s, sets, 2027, language), entry, s, sets, language);

test("post: records broken, standard and PB, in both languages", () => {
  assert.equal(post(7, "fr"), [
    "🚨 Record national en salle battu !", "", "🇱🇺 Patrizia Van der Weken", "60 m femmes · 7.00", "",
    "🏆 Record national en salle : ancienne marque 7.01 (Patrizia Van der Weken, 2026)",
    "🏆 Record du meeting : ancienne marque 7.07 (Patrizia Van der Weken, 2025)",
    "✅ Minima réussis : Euro indoor Valence 2027", `📈 Record personnel amélioré de 0,01${nbsp}s`, "", "📍 CMCM Luxembourg Indoor Meeting, Coque",
    "#CMCMLuxembourgIndoorMeeting #Letzmakeithappen #WorldIndoorTour #athletics",
  ].join("\n"));
  assert.equal(post(7, "en"), [
    "🚨 National indoor record broken!", "", "🇱🇺 Patrizia Van der Weken", "60 m women · 7.00", "",
    "🏆 National indoor record: previous mark 7.01 (Patrizia Van der Weken, 2026)",
    "🏆 Meeting record: previous mark 7.07 (Patrizia Van der Weken, 2025)",
    "✅ Entry standard achieved: European Indoors Valencia 2027", `📈 Personal best improved by 0.01${nbsp}s`, "", "📍 CMCM Luxembourg Indoor Meeting, Coque",
    "#CMCMLuxembourgIndoorMeeting #Letzmakeithappen #WorldIndoorTour #athletics",
  ].join("\n"));
});

test("post: equalled, standard only, nothing", () => {
  assert.match(post(7.01, "fr"), /^🚨 Record national en salle égalé !/);
  assert.match(post(7.01, "fr"), /🏆 Record national en salle : égalé, 7\.01 \(Patrizia/);
  assert.doesNotMatch(post(7.01, "fr"), /Record personnel/);
  assert.equal(post(7.12, "fr").split("\n")[0], "✅ Minima réussis : Euro indoor Valence 2027");
  assert.doesNotMatch(post(7.12, "fr"), /🏆/);
  assert.equal(post(7.3, "fr"), "");
});

test("post: field events in metres, titles, flags", () => {
  const field = { key: "highjump|M", label: "saut en hauteur hommes", field: true, record: { mark: "2.30", year: 2020 }, entries: [], slots: [] };
  const text = post(2.33, "fr", { athlete: { id: "9", firstName: "A", lastName: "B", nationality: "DEU" }, pbValue: 2.32 }, field);
  assert.match(text, /2\.33 m\n/);
  assert.match(text, /2\.30 m \(2020\)/);
  assert.match(text, new RegExp(`1${nbsp}cm`));
  assert.equal(recordTitle({ id: "area-europe", kind: "area" }, sets, "fr"), "Record d'Europe en salle");
  assert.equal(recordTitle({ id: "world-u20", kind: "world" }, sets, "en"), "World U20 indoor record");
  assert.equal(recordTitle({ id: "world-u20", kind: "world" }, sets, "fr"), "Record du monde U20 en salle");
  assert.deepEqual([nationFlag("DEU"), nationFlag("LUX"), nationFlag("???")], ["🇩🇪", "🇱🇺", ""]);
});
