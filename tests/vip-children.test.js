import test from "node:test";
import assert from "node:assert/strict";

import { buildVipRegistrationPayload, countVipEntryPlaces, formatVipChildLabel, getVipEntryChildren } from "../src/app/vip-helpers.js";
import { buildDoorEntries, localizeDoorEntry } from "../src/app/cash-desk-helpers.js";
import { buildVipBadgeItems } from "../src/app/vip-badge-print.js";

test("VIP registration keeps 1 named child (+1 enfant), birth year digits only", () => {
  const payload = buildVipRegistrationPayload({
    firstName: "Paul",
    lastName: "Schmit",
    children: [
      { firstName: " Léa ", lastName: "Schmit", birthYear: "né 2016" },
      { firstName: "", lastName: "" },
      { firstName: "Tom", lastName: "Schmit" },
      { firstName: "Max", lastName: "Schmit" },
    ],
  });
  assert.deepEqual(payload.children, [{ firstName: "Léa", lastName: "Schmit", birthYear: "2016" }]);
  assert.equal(countVipEntryPlaces({ ...payload, guestFirstName: "Ana" }), 3);
  assert.equal(formatVipChildLabel(getVipEntryChildren(payload)[0]), "Léa Schmit (enfant, 2016)");
});

test("children already saved are all kept when read (older 2-child registrations)", () => {
  const entry = { children: [{ firstName: "Léa", lastName: "Schmit" }, { firstName: "Tom", lastName: "Schmit" }] };
  assert.equal(getVipEntryChildren(entry).length, 2);
  assert.equal(countVipEntryPlaces(entry), 3);
});

test("cash desk lists VIP children as companions, one entry each", () => {
  const entries = buildDoorEntries({
    editionId: "2027",
    vipPublicRegistrations: [
      { id: "r1", editionId: "2027", firstName: "Paul", lastName: "Schmit", email: "p@x.lu", children: [{ firstName: "Léa", lastName: "Schmit", birthYear: "2016" }] },
    ],
  });
  const paul = entries.find((entry) => entry.fullName === "Paul Schmit");
  assert.deepEqual(paul.companions, ["Léa Schmit (enfant, 2016)"]);
  assert.equal(paul.places, 2);
  assert.deepEqual(localizeDoorEntry(paul, "en").companions, ["Léa Schmit (child, 2016)"]);
});

test("children added by the team beyond the form limit all get an entry and a badge", () => {
  const children = ["Léa", "Tom", "Max"].map((firstName) => ({ firstName, lastName: "Schmit", birthYear: "" }));
  const record = { id: "r1", editionId: "2027", firstName: "Paul", lastName: "Schmit", children };
  const [paul] = buildDoorEntries({ editionId: "2027", vipPublicRegistrations: [record] });
  assert.equal(paul.places, 4);
  assert.equal(paul.companions.length, 3);
  assert.equal(buildVipBadgeItems([record]).length, 4);
});
