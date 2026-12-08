import test from "node:test";
import assert from "node:assert/strict";

import { isOffMeetingDayTeam, splitOffMeetingDayBadges, splitTeamsByMeetingDay } from "../src/app/off-meeting-day.js";

const roles = [
  { id: "t1", roleName: "Entrance" },
  { id: "t2", roleName: "Athlete shuttle", offMeetingDay: true },
];

test("off-meeting-day teams are recognised by name", () => {
  assert.equal(isOffMeetingDayTeam("athlete shuttle ", roles), true);
  assert.equal(isOffMeetingDayTeam("Entrance", roles), false);
  assert.deepEqual(splitTeamsByMeetingDay(["Entrance", "Athlete shuttle"], roles), { meetingDay: ["Entrance"], offDay: ["Athlete shuttle"] });
});

test("a volunteer in a Sunday team and the shuttle team gets two badges", () => {
  const [sunday, shuttle, ...rest] = splitOffMeetingDayBadges(
    [
      {
        id: "u1",
        assignedRoles: ["Athlete shuttle", "Entrance"],
        assignedRole: "Athlete shuttle",
        teamRole: "Chef d'équipe",
        teamRoleAssignments: { "Athlete shuttle": "Chef d'équipe", Entrance: "Bénévole" },
      },
    ],
    roles,
  );
  assert.equal(rest.length, 0);
  assert.equal(sunday.id, "u1");
  assert.deepEqual(sunday.assignedRoles, ["Entrance"]);
  assert.equal(sunday.teamRole, "Bénévole");
  assert.equal(sunday.offMeetingDay, false);
  assert.equal(shuttle.id, "u1--hors-jour-j");
  assert.equal(shuttle.badgeOwnerId, "u1");
  assert.deepEqual(shuttle.assignedRoles, ["Athlete shuttle"]);
  assert.equal(shuttle.teamRole, "Chef d'équipe");
  assert.equal(shuttle.offMeetingDay, true);
});

test("shuttle-only and Sunday-only volunteers keep one badge and their id", () => {
  const result = splitOffMeetingDayBadges(
    [
      { id: "a", assignedRoles: ["Athlete shuttle"], teamRoleAssignments: {} },
      { id: "b", assignedRoles: ["Entrance"], teamRoleAssignments: {} },
      { id: "c", assignedRoles: [] },
    ],
    roles,
  );
  assert.deepEqual(result.map((item) => item.id), ["a", "b", "c"]);
  assert.equal(result[0].offMeetingDay, true);
  assert.equal(result[1].offMeetingDay, undefined);
});

test("nothing changes when no team is off the meeting day", () => {
  const volunteers = [{ id: "a", assignedRoles: ["Entrance"] }];
  assert.equal(splitOffMeetingDayBadges(volunteers, [{ roleName: "Entrance" }]), volunteers);
});
