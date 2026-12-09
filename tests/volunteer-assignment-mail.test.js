import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_ASSIGNMENT_MAIL,
  fillAssignmentMail,
  isDefaultAssignmentMail,
  normalizeAssignmentMail,
} from '../src/app/volunteer-assignment-mail.js';

test('default text is filled for one team and drops the other-teams line', () => {
  const mail = fillAssignmentMail(null, { firstName: 'Anne', team: "Athletics' Corner", role: "Chef d'équipe", link: 'https://x.lu/app' });
  assert.match(mail.bodyFr, /^Bonjour Anne,/);
  assert.match(mail.bodyFr, /Rôle principal : Athletics' Corner\nFonction : Chef d'équipe\n\nConnectez-vous/);
  assert.doesNotMatch(mail.bodyFr, /Autres équipes/);
  assert.match(mail.bodyEn, /Function: Team leader/);
  assert.match(mail.bodyFr, /https:\/\/x\.lu\/app/);
  assert.equal(mail.subject, DEFAULT_ASSIGNMENT_MAIL.subject);
});

test('other teams are listed with their role, translated in English', () => {
  const mail = fillAssignmentMail(null, {
    firstName: 'Paul', team: 'Entrance', role: 'Bénévole', otherTeams: [{ name: 'VIP team', role: 'Remplaçant' }],
  });
  assert.match(mail.bodyFr, /Autres équipes : VIP team \(Remplaçant\)/);
  assert.match(mail.bodyEn, /Other teams: VIP team \(Substitute\)/);
});

test('edited text is used and empty parts fall back to the standard text', () => {
  const template = normalizeAssignmentMail({ subject: 'Ta mission {équipe}', bodyFr: 'Salut {prénom} !', bodyEn: '' });
  assert.equal(template.bodyEn, DEFAULT_ASSIGNMENT_MAIL.bodyEn);
  const mail = fillAssignmentMail(template, { firstName: 'Léa', team: 'Hurdle Team' });
  assert.equal(mail.subject, 'Ta mission Hurdle Team');
  assert.equal(mail.bodyFr, 'Salut Léa !');
  assert.equal(isDefaultAssignmentMail(template), false);
  assert.equal(isDefaultAssignmentMail(null), true);
});
