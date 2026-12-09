import test from "node:test";
import assert from "node:assert/strict";

import { buildVipRegistrationPayload, countVipEntryPlaces, formatVipChildLabel, getVipEntryChildren } from "../src/app/vip-helpers.js";
import { buildDoorEntries, localizeDoorEntry } from "../src/app/cash-desk-helpers.js";

test("VIP registration keeps at most 2 named children, birth year digits only", () => {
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
  assert.deepEqual(payload.children, [
    { firstName: "Léa", lastName: "Schmit", birthYear: "2016" },
    { firstName: "Tom", lastName: "Schmit", birthYear: "" },
  ]);
  assert.equal(countVipEntryPlaces({ ...payload, guestFirstName: "Ana" }), 4);
  assert.equal(formatVipChildLabel(getVipEntryChildren(payload)[0]), "Léa Schmit (enfant, 2016)");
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
