import test from 'node:test';
import assert from 'node:assert/strict';

import {
  assignmentFromSelection,
  assignmentIncludes,
  buildGroupCatalogue,
  selectionFromAssignment,
  setFamilyInSelection,
  summarizeAssignment,
  teamLeadsByGroup,
  toggleGroupInSelection,
  volunteerGroupIds,
} from '../src/app/planning-groups.js';

const teams = [
  { id: 'entrance', roleName: 'Entrance', subRoles: ['Desk', 'Runner'] },
  { id: 'transport', roleName: 'Transport', subRoles: [] },
  { id: 'medical', roleName: 'Médical team', subRoles: [] },
  { id: 'speaker', roleName: 'Speaker', subRoles: [] },
  { id: 'vip', roleName: 'VIP team', subRoles: [] },
];
const orgTeams = [{ id: 'lunex', name: 'Étudiants LUNEX' }, { id: 'tv', name: 'TV Production' }];
const catalogue = buildGroupCatalogue(teams, orgTeams);

test('"All volunteers" then untick two teams is saved as all-except', () => {
  let selection = setFamilyInSelection(new Set(), 'vol', true, catalogue);
  selection = toggleGroupInSelection(selection, 'v:transport', false, catalogue);
  selection = toggleGroupInSelection(selection, 'v:medical', false, catalogue);
  const assignment = assignmentFromSelection(selection, catalogue);
  assert.deepEqual(assignment, { all: ['vol'], ids: [], except: ['v:transport', 'v:medical'] });
  assert.deepEqual(summarizeAssignment(assignment, catalogue).map((i) => i.text), ['Tous les bénévoles sauf Transport, Médical team']);
  assert.deepEqual([...selectionFromAssignment(assignment, catalogue)].sort(), ['v:entrance', 'v:speaker', 'v:vip']);
  // Une équipe créée plus tard fait partie de « tous les bénévoles ».
  assert.ok(assignmentIncludes(assignment, 'v:new-team'));
  assert.ok(!assignmentIncludes(assignment, 'v:transport'));
  assert.ok(!assignmentIncludes(assignment, 'o:lunex'));
});

test('a post sees what targets its whole team; a team sees what targets one of its posts', () => {
  const desk = { all: [], ids: ['v:entrance/Desk'], except: [] };
  const team = { all: [], ids: ['v:entrance'], except: [] };
  assert.ok(assignmentIncludes(team, 'v:entrance/Desk'));
  assert.ok(assignmentIncludes(desk, 'v:entrance/Desk'));
  assert.ok(!assignmentIncludes(desk, 'v:entrance/Runner'));
  assert.ok(assignmentIncludes(desk, 'v:entrance'));
  // Équipe exclue : ses postes aussi.
  assert.ok(!assignmentIncludes({ all: ['vol'], ids: [], except: ['v:entrance'] }, 'v:entrance/Desk'));
});

test('volunteer teams have no posts any more: ticking teams stays a plain list', () => {
  // Plus de sous-groupes dans le Planning, même si une équipe garde d'anciens sous-rôles.
  assert.deepEqual(catalogue.byId.get('v:entrance').subs, []);
  assert.equal(catalogue.byId.get('v:entrance/Desk'), undefined);
  let selection = toggleGroupInSelection(new Set(), 'v:entrance', true, catalogue);
  assert.deepEqual(assignmentFromSelection(selection, catalogue), { all: [], ids: ['v:entrance'], except: [] });
  selection = toggleGroupInSelection(selection, 'o:lunex', true, catalogue);
  assert.deepEqual(summarizeAssignment(assignmentFromSelection(selection, catalogue), catalogue).map((i) => i.text), ['Entrance', 'Étudiants LUNEX']);
});

test('everyone, in both languages; nothing ticked is null', () => {
  let selection = setFamilyInSelection(new Set(), 'vol', true, catalogue);
  selection = setFamilyInSelection(selection, 'org', true, catalogue);
  const everyone = assignmentFromSelection(selection, catalogue);
  assert.deepEqual(summarizeAssignment(everyone, catalogue, 'fr')[0].text, 'Tout le monde');
  assert.deepEqual(summarizeAssignment(everyone, catalogue, 'en')[0].text, 'Everyone');
  assert.equal(assignmentFromSelection(new Set(), catalogue), null);
});

test('volunteer groups: team from Affectations name, post from their function', () => {
  assert.deepEqual(
    volunteerGroupIds(teams, [{ assignedRole: 'entrance', teamRole: 'desk' }, { assignedRole: 'VIP team', teamRole: "Chef d'équipe" }]),
    ['v:entrance', 'v:entrance/Desk', 'v:vip'],
  );
});

test('team leads come from Affectations (Chef d\'équipe)', () => {
  const leads = teamLeadsByGroup(teams, [
    { assignedRole: 'Entrance', teamRole: "Chef d'équipe", firstName: 'Ana', lastName: 'Costa' },
    { assignedRole: 'Entrance', teamRole: 'Bénévole', firstName: 'Bo', lastName: 'Li' },
  ]);
  assert.deepEqual(leads, { 'v:entrance': ['Ana Costa'] });
});
