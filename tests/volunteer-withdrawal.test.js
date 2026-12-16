import test from 'node:test';
import assert from 'node:assert/strict';

import { buildProfilePatch, buildWithdrawalMessage, getTeams, getWithdrawalKind, hasPrintedBadge } from '../functions/src/volunteer-withdrawal.js';
import { buildTeamBoard, listReplacementsNeeded } from '../src/app/volunteer-assignment-helpers.js';
import { buildAccreditationUsers, getInformedAccreditationRoleNames } from '../src/app/accreditation-helpers.js';

const normalize = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
const informed = (volunteer) => getInformedAccreditationRoleNames(volunteer, normalize);

test('badge ready once informed, not before, never after a withdrawal', () => {
  assert.deepEqual(informed({ assignedRoles: ['Accueil'], workflowStatus: 'Affecté' }), []);
  assert.deepEqual(informed({ assignedRoles: ['Accueil'], workflowStatus: 'Informé' }), ['Accueil']);
  assert.deepEqual(informed({ assignedRoles: ['Accueil'], workflowStatus: 'Annulé', assignmentStatus: 'Confirmé' }), []);
});

test('an informed volunteer without an account gets a badge, and stays known once removed', () => {
  const application = { id: 'app1', uid: '', firstName: 'Bob', lastName: 'Martin', email: 'b@x.lu', assignedRoles: ['Accueil'], workflowStatus: 'Informé' };
  const assignment = { id: 'app1', lastName: 'Martin', email: 'b@x.lu', assignedRole: 'Accueil', workflowStatus: 'Informé' };
  const [person] = buildAccreditationUsers([], [assignment], [application]);
  assert.deepEqual(informed(person), ['Accueil']);
  const removed = buildAccreditationUsers([], [], [{ ...application, assignedRoles: [], workflowStatus: 'Annulé' }]);
  assert.equal(removed.length, 1);
  assert.deepEqual(removed[0].assignedRoles, []);
});

test('account activated after the e-mail: one person, still informed', () => {
  const user = { id: 'u1', uid: 'u1', lastName: 'Martin', email: 'b@x.lu', userTypes: ['benevole'], assignedTeams: ['Accueil'], workflowStatus: 'Affecté' };
  const people = buildAccreditationUsers([user], [{ id: 'app1', lastName: 'Martin', email: 'B@x.lu', assignedRole: 'Accueil', workflowStatus: 'Informé' }]);
  assert.equal(people.length, 1);
  assert.equal(people[0].id, 'u1');
  assert.deepEqual(informed(people[0]), ['Accueil']);
});

test('withdrawal is handled once, whoever starts it', () => {
  const placed = { workflowStatus: 'Informé', assignedRoles: ['Accueil'] };
  assert.equal(getWithdrawalKind(placed, { ...placed, withdrawalRequestedAt: 1 }), 'self');
  // L'écriture du serveur qui suit ne prévient pas une deuxième fois.
  assert.equal(getWithdrawalKind({ ...placed, withdrawalRequestedAt: 1 }, { workflowStatus: 'Annulé', assignedRoles: [], withdrawalRequestedAt: 1 }), '');
  assert.equal(getWithdrawalKind(placed, { workflowStatus: 'Annulé', assignedRoles: [], withdrawalRequestedAt: null }), 'admin');
  assert.equal(getWithdrawalKind({ workflowStatus: 'Candidature reçue' }, { workflowStatus: 'Annulé' }), '');
  assert.deepEqual(getTeams({ assignedRole: 'Accueil' }), ['Accueil']);
});

test('profile loses team roles only', () => {
  const patch = buildProfilePatch({ userTypes: ['benevole', 'chef_equipe', 'kine'], teamGrantedRoles: ['chef_equipe'] });
  assert.deepEqual(patch.userTypes, ['benevole', 'kine']);
  assert.deepEqual(patch.assignedTeams, []);
});

test('message names the team and the printed badge', () => {
  const printed = hasPrintedBadge({ 'u1--hors-jour-j': { printStatus: 'Imprimé' } }, ['u1']);
  assert.equal(printed, true);
  assert.equal(hasPrintedBadge({ u1: { printStatus: 'Imprimé', destroyedAt: 'x' } }, ['u1']), false);
  const message = buildWithdrawalMessage({ name: 'Bob', teams: ['Accueil'], reason: '', printed });
  assert.match(message.title.fr, /remplaçant/);
  assert.match(message.body.fr, /Accueil.*déjà imprimé/);
});

test('replacement alert disappears when the team is full again', () => {
  const teams = [{ id: 'a', roleName: 'Accueil', neededCount: 1, expectedLeadCount: 0 }];
  const gone = { id: 'v1', workflowStatus: 'Annulé', assignedRoles: [] };
  const alerts = [{ alertType: 'withdrawal', volunteerId: 'v1', volunteerName: 'Bob', previousRoles: ['Accueil'] }];
  assert.equal(listReplacementsNeeded(alerts, buildTeamBoard(teams, [gone]), [gone]).length, 1);
  const volunteers = [gone, { id: 'v2', workflowStatus: 'Affecté', assignedRoles: ['Accueil'] }];
  assert.equal(listReplacementsNeeded(alerts, buildTeamBoard(teams, volunteers), volunteers).length, 0);
});
