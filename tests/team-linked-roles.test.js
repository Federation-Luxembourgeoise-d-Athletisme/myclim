import test from "node:test";
import assert from "node:assert/strict";

import { isMedicalTeam, isTransportTeam, rolesLinkedToTeam } from "../src/app/team-linked-roles.js";

test("the medical team is recognised under its usual names", () => {
  for (const name of ["Médical team", "Medical team", "Équipe médicale", "Kinés", "Kiné", "Physio", "Médecins", "Kinésithérapeutes"]) {
    assert.equal(isMedicalTeam(name), true, name);
  }
});

test("other teams are not taken for the medical team", () => {
  for (const name of ["Transport", "Hurdle Team", "Animation team", "Speaker", "Guides VIP", "Entrance", ""]) {
    assert.equal(isMedicalTeam(name), false, name);
  }
});

test("linked roles per team", () => {
  assert.deepEqual(rolesLinkedToTeam("Médical team"), ["kine"]);
  assert.deepEqual(rolesLinkedToTeam(" transport "), ["chef_transport_athletes", "benevole_transport_athletes"]);
  assert.equal(isTransportTeam("Transport"), true);
  assert.deepEqual(rolesLinkedToTeam("Tribune management"), []);
});
