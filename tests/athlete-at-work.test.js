import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanConferenceInfo, countGuests, fridayBefore, isSameGuest, listSpeakers, normalizeConferenceInfo, parseRegistrationRows, pendingInitialSpeakers, planGuestImport,
} from '../src/app/athlete-at-work.js';

const HEADER = ['Id', 'Heure de début', 'Heure de fin', 'Adresse de messagerie', 'Nom', 'Nom1', 'Prénom', 'Compagnie / entreprise ', 'Mail professionnel ', "Je souhaite m'inscrire à la conférence athlete@work"];

test('conference day is the Friday before the meeting', () => {
  assert.equal(fridayBefore(new Date(2027, 0, 17, 14)), '2027-01-15');
  assert.equal(fridayBefore({ toDate: () => new Date(2027, 0, 16) }), '2027-01-15');
  assert.equal(fridayBefore(''), '');
});

test('info defaults, and saved programme without empty rows, sorted by time', () => {
  const info = normalizeConferenceInfo({}, { date: '2027-01-15' });
  assert.equal(info.date, '2027-01-15');
  assert.equal(info.capacity, null);
  assert.equal(info.programme.length, 3);
  assert.deepEqual(normalizeConferenceInfo({ programme: [] }).programme, []);
  const saved = cleanConferenceInfo({ capacity: '80', programme: [{ id: 'b', time: '12:30', title: 'Lunch' }, { id: 'x' }, { id: 'a', time: '11:00', title: 'Talk' }] });
  assert.equal(saved.capacity, 80);
  assert.deepEqual(saved.programme.map((row) => row.id), ['a', 'b']);
});

test('Microsoft Forms export: own name/mail columns win over the Forms ones', () => {
  const { guests, ignored } = parseRegistrationRows([
    HEADER,
    ['1', '', '', 'anonymous', '', 'Doe', 'Jane', 'Acme', 'Jane@Acme.test', 'Oui, et au lunch offert par la FLA'],
    ['2', '', '', 'anonyme', '', 'Muster', 'Max', 'Beta', 'max@beta.test', 'Oui'],
    ['3', '', '', 'anonymous', '', 'Nope', 'Nora', 'Beta', 'nora@beta.test', 'Non'],
    [],
  ]);
  assert.equal(ignored, 1);
  assert.deepEqual(guests.map((g) => [g.firstName, g.lastName, g.company, g.email, g.lunch]), [
    ['Jane', 'Doe', 'Acme', 'jane@acme.test', true],
    ['Max', 'Muster', 'Beta', 'max@beta.test', false],
  ]);
  assert.equal(parseRegistrationRows([['CONFERENCE ATHLETE@WORK'], ['Jane Doe']]), null);
});

test('importing the same file again adds nobody; colleagues sharing a mailbox stay separate', () => {
  const jane = { firstName: 'Jane', lastName: 'Doe', company: 'Acme', email: 'info@acme.test' };
  const john = { firstName: 'John', lastName: 'Doe', company: 'Acme', email: 'info@acme.test' };
  const first = planGuestImport([jane, john, { ...jane }], []);
  assert.equal(first.added.length, 2);
  assert.equal(first.duplicates, 1);
  assert.deepEqual(planGuestImport([jane, john], first.added), { added: [], duplicates: 2 });
  assert.equal(isSameGuest(jane, { ...jane, company: 'Other', email: 'jane@other.test' }), false);
  assert.equal(isSameGuest({ ...jane, firstName: 'JANÉ' }, jane), true);
});

test('counts leave cancelled guests out, speakers keep their creation order', () => {
  assert.deepEqual(countGuests([
    { company: 'Acme', lunch: true, present: true }, { company: 'ACME' }, { company: 'Beta', lunch: true, cancelled: true },
  ]), { registered: 2, lunch: 1, present: 1, cancelled: 1, companies: 1 });
  assert.deepEqual(listSpeakers({ b: { createdAt: 2, status: 'bad' }, a: { createdAt: 1, status: 'confirmed' } }).map((s) => [s.id, s.status]), [['a', 'confirmed'], ['b', 'idea']]);
});

test('speakers confirmed beforehand show until the list is edited, then only the stored list counts', () => {
  assert.deepEqual(listSpeakers(pendingInitialSpeakers({}, '2027')).map((s) => [s.lastName, s.status]), [['Grethen', 'confirmed']]);
  assert.deepEqual(pendingInitialSpeakers({ speakersSaved: true }, '2027'), {});
  assert.deepEqual(pendingInitialSpeakers({}, '2028'), {});
});
