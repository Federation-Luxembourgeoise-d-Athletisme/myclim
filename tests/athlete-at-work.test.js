import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPublicConferencePage, cleanConferenceInfo, countGuests, findInvitationGuest, formatConferenceDate, fridayBefore, getConferenceBannerPath, samePublicPage, isSameGuest, getSpokenLanguage, listConferenceTopics, listSpeakers, normalizeConferenceInfo, parseRegistrationRows, pendingInitialSpeakers, planGuestImport,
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
  assert.deepEqual(listSpeakers(pendingInitialSpeakers({}, '2027')).map((s) => [s.lastName, s.status]), [['Grethen', 'confirmed'], ['Simons', 'confirmed'], ['Seyler', 'asked'], ['Laporte', 'confirmed']]);
  assert.deepEqual(pendingInitialSpeakers({ speakersSaved: true }, '2027'), {});
  assert.deepEqual(pendingInitialSpeakers({}, '2028'), {});
});

test('theme is proposed until the info is saved, and can be emptied afterwards', () => {
  assert.equal(normalizeConferenceInfo({}, { theme: 'T' }).theme, 'T');
  assert.equal(normalizeConferenceInfo({ theme: '' }, { theme: 'T' }).theme, '');
  const info = normalizeConferenceInfo({}, { intro: 'Bonjour', introEn: 'Hello' });
  const page = buildPublicConferencePage({ editionId: '2027', info, speakers: [], open: true });
  assert.deepEqual([page.intro, page.introEn], ['Bonjour', 'Hello']);
  const topics = { topics: ' Un \n\nDeux', topicsEn: '' };
  assert.deepEqual(listConferenceTopics(topics, 'en'), ['Un', 'Deux']);
  assert.deepEqual(listConferenceTopics({}, 'fr'), []);
  assert.deepEqual([getSpokenLanguage(page, 'fr'), getSpokenLanguage(page, 'en'), getSpokenLanguage({}, 'fr')], ['Français', 'French', '']);
});

test('public page shows confirmed speakers only, without private fields', () => {
  const info = normalizeConferenceInfo({ theme: 'T', notes: 'secret', programme: [{ time: '11:00', title: 'Talk', who: 'Jane' }, { time: '12:00' }] }, { date: '2027-01-15' });
  const speakers = listSpeakers({ a: { firstName: 'A', lastName: 'B', status: 'confirmed', email: 'a@b.test', notes: 'secret' }, c: { firstName: 'C', status: 'asked' }, m: { firstName: 'M', role: 'moderator', status: 'confirmed' } });
  const page = buildPublicConferencePage({ editionId: '2027', info, speakers, open: true });
  assert.deepEqual(page.speakers, [{ name: 'A B', title: '', titleEn: '', bio: '', bioEn: '' }]);
  assert.deepEqual(page.moderators, [{ name: 'M', title: '', titleEn: '', bio: '', bioEn: '' }]);
  assert.deepEqual(page.programme, [{ time: '11:00', title: 'Talk', titleEn: '' }]);
  assert.doesNotMatch(JSON.stringify(page), /secret|a@b\.test|Jane/);
  assert.equal(samePublicPage({ ...page, speakers: [{ bioEn: '', titleEn: '', title: '', bio: '', name: 'A B' }], updatedAt: 1 }, page), true);
  assert.equal(samePublicPage({ ...page, theme: 'Old' }, page), false);
});

test('VIP guests are matched to registrations by name, or by e-mail when they have none', () => {
  const guests = [{ firstName: 'Zoé', lastName: 'Martin', email: 'office@demo.test' }];
  assert.equal(findInvitationGuest({ firstName: 'Zoe', lastName: 'MARTIN', email: 'other@demo.test' }, guests), guests[0]);
  assert.equal(findInvitationGuest({ firstName: 'Max', lastName: 'Muster', email: 'office@demo.test' }, guests), null);
  assert.equal(findInvitationGuest({ email: 'Office@demo.test' }, guests), guests[0]);
  assert.equal(formatConferenceDate('2027-01-15', 'fr'), 'vendredi 15 janvier 2027');
  assert.equal(formatConferenceDate('2027-01-15', 'en'), 'Friday 15 January 2027');
});

test('the campaign banner belongs to its edition only', () => {
  assert.equal(getConferenceBannerPath('2027'), '/visuals/athlete-at-work-2027.jpg');
  assert.equal(getConferenceBannerPath(2027), '/visuals/athlete-at-work-2027.jpg');
  assert.equal(getConferenceBannerPath('2028'), '');
  assert.equal(getConferenceBannerPath(undefined), '');
});
