import test from 'node:test';
import assert from 'node:assert/strict';


test('member access defaults and account status', async () => {
  const { normalizeMember, getMemberAccountStatus } = await import('../src/app/organisation-teams.js');
  assert.equal(normalizeMember({ firstName: 'A' }).access, 'none');
  assert.equal(normalizeMember({ email: 'a@b.lu' }).access, 'organisation');
  assert.equal(normalizeMember({ email: 'a@b.lu', access: 'staff' }).access, 'staff');
  const staff = { access: 'staff', email: 'a@b.lu' };
  const orga = { access: 'organisation', email: 'a@b.lu' };
  assert.equal(getMemberAccountStatus({ access: 'none' }), 'no-access');
  assert.equal(getMemberAccountStatus(staff), 'none');
  assert.equal(getMemberAccountStatus(staff, { user: { userTypes: ['benevole'] } }), 'missing-role');
  assert.equal(getMemberAccountStatus(staff, { user: { userTypes: ['gestionnaire'] } }), 'active');
  assert.equal(getMemberAccountStatus(orga, { user: { userTypes: ['gestionnaire'] } }), 'active');
  const future = new Date(Date.now() + 86400000);
  const past = new Date(Date.now() - 86400000);
  assert.equal(getMemberAccountStatus(orga, { invitation: { status: 'pending', expiresAt: future } }), 'invited');
  assert.equal(getMemberAccountStatus(orga, { invitation: { status: 'pending', expiresAt: past } }), 'none');
});

test('LUNEX Student access gives the gestionnaire role, like Staff FLA', async () => {
  const { normalizeMember, getAccessOption, getMemberAccountStatus } = await import('../src/app/organisation-teams.js');
  assert.equal(normalizeMember({ email: 'a@b.lu', access: 'lunex' }).access, 'lunex');
  assert.equal(getAccessOption('lunex').role, 'gestionnaire');
  assert.equal(getMemberAccountStatus({ access: 'lunex' }, { user: { userTypes: ['gestionnaire'] } }), 'active');
});

test('team modules reach every member with an account, and only them', async () => {
  const { buildModulesByEmail, normalizeOrganisationTeams, buildDefaultOrganisationTeams } = await import('../src/app/organisation-teams.js');
  const teams = normalizeOrganisationTeams({
    teams: [
      { id: 'speakers', name: 'Speakers (Athle.ch)', modules: ['animation', 'unknown'], members: [
        { firstName: 'A', email: 'A@athle.ch', access: 'organisation' },
        { firstName: 'B', access: 'none' },
        { firstName: 'C', email: 'c@athle.ch', access: 'none' },
      ] },
      { id: 'tv', name: 'TV', members: [{ firstName: 'D', email: 'a@athle.ch', access: 'organisation' }] },
    ],
  });
  assert.deepEqual(teams[0].modules, ['animation']);
  assert.deepEqual(teams[1].modules, []);
  assert.deepEqual(buildModulesByEmail(teams), { 'a@athle.ch': ['animation'] });
  assert.deepEqual(buildDefaultOrganisationTeams().find((team) => team.id === 'speakers').modules, ['animation']);
});

test('pasted member list: names, optional e-mail/phone, ignored columns, duplicates', async () => {
  const { parsePastedMembers } = await import('../src/app/organisation-teams.js');
  const text = 'Prénom\tNom\tÉquipe\nStéphanie\tEmpain\tLOC\nAnouk\tThill \tLOC\tanouk@x.lu\t+352 621 000 000\n\nstephanie\tempain\tLOC\nLéon\tMoureaud\n';
  const { toAdd, duplicates } = parsePastedMembers(text, [{ firstName: 'Leon', lastName: 'Moureaud' }]);
  assert.deepEqual(toAdd.map((m) => `${m.firstName} ${m.lastName}`), ['Stéphanie Empain', 'Anouk Thill']);
  assert.equal(toAdd[1].email, 'anouk@x.lu');
  assert.equal(toAdd[1].phone, '+352 621 000 000');
  assert.equal(toAdd[0].email, '');
  assert.equal(duplicates.length, 2);
});

test('pasted member list: role column and T-shirt size in the name', async () => {
  const { parsePastedMembers } = await import('../src/app/organisation-teams.js');
  const { toAdd } = parsePastedMembers('Corinne \tEwerling (XL)\tCAB - Buvette\nPatrick \tPossenti (XXXL)\tCAB - Buvette\nTomek\t Jastrzebowski\tPhotographe Officiel \n', []);
  assert.deepEqual(toAdd.map((m) => [m.firstName, m.lastName, m.size, m.role]), [
    ['Corinne', 'Ewerling', 'XL', 'CAB - Buvette'],
    ['Patrick', 'Possenti', 'XXXL', 'CAB - Buvette'],
    ['Tomek', 'Jastrzebowski', '', 'Photographe Officiel'],
  ]);
});

test('organisation badge holders: one badge per person, label, category and zones', async () => {
  const { normalizeOrganisationTeams, listOrganisationBadgeHolders, listOrganisationVolunteerLeads, hasBadgeChangedSincePrint } = await import('../src/app/organisation-teams.js');
  const teams = normalizeOrganisationTeams({ teams: [
    { id: 'staff', name: 'Staff FLA', badgeZoneIds: ['z1', 'z2', 'z3'], members: [
      { id: 'a', firstName: 'Anne', lastName: 'Reiser', email: 'anne@fla.lu' },
      { id: 'p', firstName: 'Philippe', lastName: 'Laporte', role: 'Head of Transportation', removeZoneIds: ['z3'], volunteerLeadRoleIds: ['role-transport'] },
    ] },
    { id: 'lunex', name: 'Étudiants LUNEX', badgeLabel: 'LUNEX Student', badgeZoneIds: ['z2'], members: [{ id: 'd', firstName: 'Denis', lastName: 'Buma', email: 'denis@x.lu', lead: true }] },
    { id: 'tv', name: 'TV Production', badgeCategory: 'technical', badgeZoneIds: ['z4'], members: [{ id: 'd2', firstName: 'Denis', lastName: 'Buma', email: 'DENIS@x.lu', addZoneIds: ['z5'] }] },
    { id: 'cab', name: 'CAB – Buvette', badgeCategory: 'catering', members: [{ id: 'c', firstName: 'Ann', lastName: 'Bertemes' }] },
    { id: 'off', name: 'Sans badge', badgeCategory: 'none', members: [{ id: 'x', firstName: 'No', lastName: 'Badge' }] },
  ] });
  assert.equal(teams[0].badgeCategory, 'organisation');
  const holders = listOrganisationBadgeHolders(teams, ['z1', 'z2', 'z3', 'z4', 'z5']);
  const byName = Object.fromEntries(holders.map((h) => [`${h.firstName} ${h.lastName}`, h]));
  assert.equal(holders.length, 4);
  assert.equal(byName['No Badge'], undefined);
  assert.equal(byName['Anne Reiser'].label, 'Staff FLA');
  assert.deepEqual(byName['Philippe Laporte'].zoneIds, ['z1', 'z2']);
  assert.equal(byName['Philippe Laporte'].label, 'Head of Transportation');
  const denis = byName['Denis Buma'];
  assert.deepEqual(denis.teamIds, ['lunex', 'tv']);
  assert.equal(denis.category, 'organisation');
  assert.equal(denis.label, 'LUNEX Student');
  assert.deepEqual(denis.zoneIds, ['z2', 'z4', 'z5']);
  assert.equal(byName['Ann Bertemes'].category, 'catering');
  assert.deepEqual(byName['Ann Bertemes'].zoneIds, []);
  assert.deepEqual(Object.keys(listOrganisationVolunteerLeads(teams)), ['role-transport']);
  assert.equal(hasBadgeChangedSincePrint(denis, { roleLabel: 'LUNEX Student', zoneIds: ['z5', 'z4', 'z2'] }), false);
  assert.equal(hasBadgeChangedSincePrint(denis, { roleLabel: 'LUNEX Student', zoneIds: ['z2'] }), true);
});

test('organisation badge holders are recognised by e-mail or name, not when the team has no badge', async () => {
  const { normalizeOrganisationTeams, buildOrganisationBadgeMatcher } = await import('../src/app/organisation-teams.js');
  const teams = normalizeOrganisationTeams({
    teams: [
      { id: 'staff', name: 'Staff', badgeCategory: 'organisation', members: [{ firstName: 'Anne', lastName: 'Reiser', email: 'Anne@Fla.lu' }, { firstName: 'Léa', lastName: 'Müller' }] },
      { id: 'friends', name: 'Friends', badgeCategory: 'none', members: [{ firstName: 'Paul', lastName: 'Kirsch', email: 'paul@x.lu' }] },
    ],
  });
  const isHolder = buildOrganisationBadgeMatcher(teams);
  assert.equal(isHolder({ email: 'anne@fla.lu', firstName: 'A', lastName: 'R' }), true);
  assert.equal(isHolder({ email: 'other@x.lu', firstName: 'Lea', lastName: 'Muller' }), true);
  assert.equal(isHolder({ email: 'paul@x.lu', firstName: 'Paul', lastName: 'Kirsch' }), false);
  assert.equal(isHolder({ email: '', firstName: 'Anne', lastName: '' }), false);
});

test('VIP badge teams: VIP list apart from organisation badges', async () => {
  const { listOrganisationBadgeHolders, listOrganisationVipHolders } = await import('../src/app/organisation-teams.js');
  const teams = [
    { id: 'cd', name: 'Comité Directeur FLA', badgeCategory: 'vip', badgeZoneIds: [], members: [
      { firstName: 'Anouk', lastName: 'Thill', role: 'Présidente FLA' },
      { firstName: 'Claude', lastName: 'Hemmer', role: '' },
    ] },
    { id: 'bu', name: 'Bureau FLA', badgeCategory: 'organisation', badgeZoneIds: ['z2', 'z5', 'z6'], members: [
      { firstName: 'Anouk', lastName: 'Thill', role: 'Présidente FLA' },
    ] },
  ];
  const vip = listOrganisationVipHolders(teams);
  assert.deepEqual(vip.map((holder) => [holder.lastName, holder.label]), [['Hemmer', 'Comité Directeur FLA'], ['Thill', 'Présidente FLA']]);
  assert.ok(vip.every((holder) => holder.key.startsWith('orgvip:')));
  const org = listOrganisationBadgeHolders(teams, ['z1', 'z2', 'z5', 'z6']);
  assert.equal(org.length, 1);
  assert.deepEqual(org[0].zoneIds, ['z2', 'z5', 'z6']);
  assert.deepEqual(org[0].teamNames, ['Bureau FLA']);
});
