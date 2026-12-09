import test from "node:test";
import assert from "node:assert/strict";

import { buildVipGreeting } from "../src/services/vip-greeting.js";

test("VIP greeting: title + last name, or full name without title", () => {
  assert.equal(buildVipGreeting({ civility: "M", firstName: "Alex", lastName: "Goergen" }), "Bonjour Monsieur Goergen,");
  assert.equal(buildVipGreeting({ civility: "Mme", firstName: "Anne", lastName: "Weber", language: "en" }), "Dear Ms Weber,");
  assert.equal(buildVipGreeting({ civility: "none", firstName: "Alex", lastName: "Goergen" }), "Bonjour Alex Goergen,");
  assert.equal(buildVipGreeting({ civility: "", firstName: "Alex", lastName: "Goergen" }), "Bonjour Alex Goergen,");
});

test("VIP greeting: no name, custom label wins", () => {
  assert.equal(buildVipGreeting({}), "Madame, Monsieur,");
  assert.equal(buildVipGreeting({ language: "en" }), "Dear Sir or Madam,");
  assert.equal(buildVipGreeting({ civility: "M", lastName: "Goergen", greetingLabel: "Cher Comité directeur" }), "Cher Comité directeur,");
});
