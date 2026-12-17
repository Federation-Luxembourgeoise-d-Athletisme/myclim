import test from "node:test";
import assert from "node:assert/strict";

import { isAthleteShuttleTeam, isMedicalTeam, isVipTourGuideTeam, leadRoleLinkedToTeam, rolesLinkedToTeam } from "../src/app/team-linked-roles.js";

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

test("the athlete shuttle team is separate from Transport during the meeting", () => {
  for (const name of ["Athlete shuttle", "Athlete shuttles", "Navettes athlètes", "Athlete transport", "Transport athlètes"]) {
    assert.equal(isAthleteShuttleTeam(name), true, name);
  }
  for (const name of ["Transport", " transport ", "Transport during the meeting", "Tribune management", ""]) {
    assert.equal(isAthleteShuttleTeam(name), false, name);
  }
});

test("linked roles per team", () => {
  assert.deepEqual(rolesLinkedToTeam("Médical team"), ["kine"]);
  assert.deepEqual(rolesLinkedToTeam("Athlete shuttle"), ["chef_transport_athletes", "benevole_transport_athletes"]);
  assert.deepEqual(rolesLinkedToTeam("Transport"), []);
  assert.deepEqual(rolesLinkedToTeam("Tribune management"), []);
  assert.equal(leadRoleLinkedToTeam("Athlete shuttle"), "chef_transport_athletes");
  assert.equal(leadRoleLinkedToTeam("Transport"), "");
  assert.equal(leadRoleLinkedToTeam("Médical team"), "");
});

test('a bare "Shuttle" is the Coque ↔ Arena minibus, not athlete transport', async () => {
  const { isAthleteShuttleTeam } = await import('../src/app/team-linked-roles.js');
  assert.equal(isAthleteShuttleTeam('Shuttle'), false);
  assert.equal(isAthleteShuttleTeam('Navettes'), false);
  assert.equal(isAthleteShuttleTeam('Athlete transport'), true);
  assert.equal(isAthleteShuttleTeam('Navettes athlètes'), true);
});

test("équipe des visites VIP : nouveau et ancien nom reconnus", () => {
  assert.equal(isVipTourGuideTeam("Tour VIP + Protocole"), true);
  assert.equal(isVipTourGuideTeam("Guides VIP"), true);
  assert.equal(isVipTourGuideTeam("VIP team"), false);
  assert.deepEqual(rolesLinkedToTeam("Tour VIP + Protocole"), []);
});
