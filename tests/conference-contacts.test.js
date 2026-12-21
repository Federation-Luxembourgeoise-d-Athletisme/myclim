import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildConferenceContact, getConferenceInviteValue, listConferenceVisits, parseContactList, planContactImport, splitDisplayName,
} from '../src/app/conference-contacts.js';

test('conference column follows the VIP column until it is chosen', () => {
  assert.equal(getConferenceInviteValue({ invitedByEdition: { 2027: 'oui' } }, '2027'), 'oui');
  assert.equal(getConferenceInviteValue({ invitedByEdition: { 2027: 'non' } }, '2027'), 'non');
  assert.equal(getConferenceInviteValue({ invitedByEdition: { 2027: 'oui' }, conferenceByEdition: { 2027: 'non' } }, '2027'), 'non');
  assert.equal(getConferenceInviteValue({ invitedByEdition: { 2027: 'non' }, conferenceByEdition: { 2027: 'oui' } }, '2027'), 'oui');
  assert.deepEqual(listConferenceVisits({ conferenceAttended: ['2026', '2025', '2026'] }), ['2025', '2026']);
});

test('display names: the upper-case word is the last name', () => {
  assert.deepEqual(splitDisplayName('Lex DAMIT'), { firstName: 'Lex', lastName: 'DAMIT' });
  assert.deepEqual(splitDisplayName('Jean-Sébastien DAUCH'), { firstName: 'Jean-Sébastien', lastName: 'DAUCH' });
  assert.deepEqual(splitDisplayName('marie Dupont'), { firstName: 'Marie', lastName: 'Dupont' });
});

test('an Outlook list is read, with or without names', () => {
  const { rows, skipped } = parseContactList('"cloe@demo.test" <cloe@demo.test>; "Lex DAMIT" <Lex.Damit@demo.test>; plain@demo.test; pas une adresse');
  assert.deepEqual(rows.map((row) => [row.firstName, row.lastName, row.email]), [
    ['', '', 'cloe@demo.test'],
    ['Lex', 'DAMIT', 'lex.damit@demo.test'],
    ['', '', 'plain@demo.test'],
  ]);
  assert.deepEqual(skipped, ['pas une adresse']);
});

test('a copied Excel table is read by its headers', () => {
  const pasted = [
    'CONFERENCE ATHLETE@WORK\t\t\t',
    'Nom1\tPrénom\tCompagnie / entreprise \tMail professionnel \tVenu',
    'Martin\tzoé\tDemo SA\tZoe@Demo.test \t2025, 2026',
    'Sans\tMail\tFLA\t',
    'Martin\tZoé\tDemo SA\tzoe@demo.test\t',
  ].join('\n');
  const { rows, skipped } = parseContactList(pasted);
  assert.deepEqual(rows, [{ firstName: 'Zoé', lastName: 'Martin', organization: 'Demo SA', email: 'zoe@demo.test', visits: ['2025', '2026'] }]);
  assert.deepEqual(skipped, ['Mail Sans FLA']);
});

test('the import plan never duplicates a contact', () => {
  const contacts = [
    { id: 'vip', firstName: 'Ann', lastName: 'Vip', email: 'ann@demo.test', invitedByEdition: { 2027: 'oui' } },
    { id: 'done', firstName: 'Bo', lastName: 'Done', email: 'bo@demo.test', conferenceByEdition: { 2027: 'oui' }, conferenceAttended: ['2026'] },
    { id: 'old', firstName: 'Cy', lastName: 'Old', email: 'cy@demo.test', archivedAt: { seconds: 1 } },
    { id: 'byname', firstName: 'Dan', lastName: 'Name', email: '', invitedByEdition: { 2027: 'non' } },
  ];
  const rows = [
    { firstName: 'Ann', lastName: 'Vip', organization: 'X', email: 'ann@demo.test', visits: [] },
    { firstName: 'Bo', lastName: 'Done', organization: '', email: 'bo@demo.test', visits: [] },
    { firstName: 'Cy', lastName: 'Old', organization: '', email: 'cy@demo.test', visits: [] },
    { firstName: 'Dan', lastName: 'Name', organization: '', email: 'dan@demo.test', visits: [] },
    { firstName: 'Eve', lastName: 'New', organization: 'Y', email: 'eve@demo.test', visits: ['2025'] },
  ];
  const plan = planContactImport(rows, contacts, '2027', '2026');
  assert.deepEqual(plan.already.map((item) => item.contact.id), ['done']);
  assert.deepEqual(plan.archived.map((item) => item.contact.id), ['old']);
  assert.deepEqual(plan.update.map((item) => [item.contact.id, item.visits, item.fill]), [
    ['vip', ['2026'], { organization: 'X' }],
    ['byname', ['2026'], { email: 'dan@demo.test' }],
  ]);
  assert.deepEqual(plan.create.map((row) => [row.email, row.visits]), [['eve@demo.test', ['2025', '2026']]]);
  const contact = buildConferenceContact(plan.create[0], '2027');
  assert.deepEqual([contact.invitedByEdition, contact.conferenceByEdition, contact.conferenceAttended], [{ 2027: 'non' }, { 2027: 'oui' }, ['2025', '2026']]);
});
