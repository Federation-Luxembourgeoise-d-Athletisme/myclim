import test from "node:test";
import assert from "node:assert/strict";

import { buildPublicGuide, DEFAULT_VOLUNTEER_GUIDE, isGuideLink, normalizeVolunteerGuide } from "../src/site/volunteer-guide-config.js";

test("the default guide is a draft, urgent cases first, unfinished lines hidden", () => {
  const guide = normalizeVolunteerGuide();
  assert.equal(guide.status, "draft");
  const sections = buildPublicGuide(guide);
  assert.equal(sections[0].key, "urgent");
  const before = normalizeVolunteerGuide({ sections: { before: [{ id: "a", title: { fr: "A" } }, { id: "b", title: { fr: "B" }, text: { fr: "Texte" } }] } });
  assert.deepEqual(buildPublicGuide(before).find((section) => section.key === "before").items.map((entry) => entry.id), ["b"]);
  assert.ok(sections.find((section) => section.key === "day").items.some((entry) => entry.id === "doors"));
});

test("every default text exists in French and English, with no private phone number", () => {
  for (const entry of Object.values(DEFAULT_VOLUNTEER_GUIDE.sections).flat()) {
    assert.ok(entry.title.fr && entry.title.en, entry.id);
    assert.equal(Boolean(entry.text.fr), Boolean(entry.text.en), entry.id);
  }
  assert.doesNotMatch(JSON.stringify(DEFAULT_VOLUNTEER_GUIDE), /\+352|\b6\d1[ .]?\d{3}/);
});

test("an emptied section stays empty and unsafe links are dropped", () => {
  const guide = normalizeVolunteerGuide({
    status: "published",
    sections: { rules: [], public: [{ id: "a", title: { fr: "A" }, text: { fr: "B" }, link: "javascript:alert(1)" }] },
  });
  const sections = buildPublicGuide(guide);
  assert.equal(guide.status, "published");
  assert.ok(!sections.some((section) => section.key === "rules"));
  assert.equal(sections.find((section) => section.key === "public").items[0].link, "");
  assert.ok(isGuideLink("/menu") && isGuideLink("tel:112") && !isGuideLink("//evil.test"));
});
