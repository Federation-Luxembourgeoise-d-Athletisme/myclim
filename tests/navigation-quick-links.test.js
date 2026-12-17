import assert from "node:assert/strict";
import test from "node:test";
import { APP_ROUTES, buildNavigationFromRoles, getQuickLinks } from "../src/app/navigation.js";

const quick = (roles, options) => getQuickLinks(roles, buildNavigationFromRoles(roles, options)).map((link) => link.to);

test("barre du bas : deux pages selon le rôle", () => {
  assert.deepEqual(quick(["admin"]), [APP_ROUTES.planning, APP_ROUTES.accreditations]);
  assert.deepEqual(quick(["gestionnaire", "benevole"], { hasOrganisationTeams: true }), [APP_ROUTES.planning, APP_ROUTES.accreditations]);
  assert.deepEqual(quick(["chef_equipe"]), [APP_ROUTES.myTeam, APP_ROUTES.myTeamAttendance]);
  assert.deepEqual(quick(["benevole"]), [APP_ROUTES.myAssignments, APP_ROUTES.myDocuments]);
  assert.deepEqual(quick(["kine"], { hasOrganisationTeams: true }), [APP_ROUTES.physio, APP_ROUTES.myPlanning]);
  assert.deepEqual(quick(["organisation"], { hasOrganisationTeams: true, hasOwnMeetingTasks: true }), [APP_ROUTES.myPlanning, APP_ROUTES.myRetroplanning]);
});

test("barre du bas : seulement des pages présentes dans le menu", () => {
  assert.deepEqual(quick(["parent_u14"]), [APP_ROUTES.myChildren, APP_ROUTES.myExpenseClaims]);
  assert.deepEqual(getQuickLinks(["admin"], []), []);
});
