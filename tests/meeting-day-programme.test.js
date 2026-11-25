import test from 'node:test';
import assert from 'node:assert/strict';

import {
  applyBriefingSeries,
  getActivityConflicts,
  getActivityGroups,
  getColumnActivities,
  getSeriesRows,
  getTimelineForGroups,
  getTrackEntries,
  importLegacyDay,
  importLegacySunday,
  isLegacyProgramme,
  layoutLanes,
  moveActivityToDay,
  normalizeProgramme,
  stackSeriesActivities,
} from '../src/app/meeting-day-programme.js';

const teams = [
  { id: 'accueil', roleName: 'Accueil & billetterie', subRoles: ['Billets'] },
  { id: 'hurdles', roleName: 'Hurdles', subRoles: [] },
];

// Jour enregistré avant le 24/11/2026 : colonnes = équipes.
const legacyDay = {
  splitTeamIds: ['accueil'],
  visibleOrgTeamIds: ['tv'],
  extraColumns: [{ id: 'x1', name: 'Technique & installation' }],
  activities: [
    { id: 'g', title: 'Arrivée', start: '08:30', end: '09:00', columns: ['general'] },
    { id: 'b', title: 'Briefing billets', start: '09:30', end: '10:00', columns: ['sub:accueil:Billets'] },
    { id: 'm', title: 'MEAL', start: '12:00', end: '13:00', columns: ['org:tv', 'team:hurdles'] },
    { id: 't', title: 'Test Intercoms', start: '15:00', end: '15:30', columns: ['extra:x1'] },
  ],
};

test('an old day is converted: one column per old column, with the groups it stood for', () => {
  assert.ok(isLegacyProgramme(legacyDay));
  const programme = normalizeProgramme(legacyDay, 'saturday');
  assert.equal(programme.version, 2);
  assert.deepEqual(
    programme.columns.map((column) => [column.id, column.name, column.groups]),
    [
      ['col-general', 'Général', { all: ['vol', 'org'], ids: [], except: [] }],
      ['col-sub-accueil-Billets', '', { all: [], ids: ['v:accueil/Billets'], except: [] }],
      ['col-team-hurdles', '', { all: [], ids: ['v:hurdles'], except: [] }],
      ['col-org-tv', '', { all: [], ids: ['o:tv'], except: [] }],
      ['col-extra-x1', 'Technique & installation', null],
    ],
  );
  const meal = programme.activities.find((activity) => activity.id === 'm');
  assert.equal(meal.column, 'col-org-tv');
  assert.deepEqual(meal.groups, { all: [], ids: ['o:tv', 'v:hurdles'], except: [] });
  assert.equal(programme.activities.find((activity) => activity.id === 'b').groups, null);
  // Format 2 relu tel quel.
  assert.deepEqual(normalizeProgramme(programme, 'saturday'), programme);
});

test('an activity takes its own groups, otherwise those of its column', () => {
  const programme = normalizeProgramme(legacyDay, 'saturday');
  const billets = programme.activities.find((activity) => activity.id === 'b');
  assert.deepEqual(getActivityGroups(billets, programme.columns), { all: [], ids: ['v:accueil/Billets'], except: [] });
  const test1 = programme.activities.find((activity) => activity.id === 't');
  assert.equal(getActivityGroups(test1, programme.columns), null);
});

test('timeline of a post: everyone, its whole team, its own post; general flagged', () => {
  const programme = normalizeProgramme(legacyDay, 'saturday');
  assert.deepEqual(
    getTimelineForGroups(programme, ['v:accueil', 'v:accueil/Billets']).map((a) => [a.id, a.general]),
    [['g', true], ['b', false]],
  );
  assert.deepEqual(getTimelineForGroups(programme, ['o:tv']).map((a) => a.id), ['g', 'm']);
  // Une colonne sans groupe n'est vue par personne.
  assert.ok(!getTimelineForGroups(programme, ['v:hurdles']).some((a) => a.id === 't'));
});

test('group briefings: one activity per ticked group, replaced when the series is saved again', () => {
  let programme = normalizeProgramme({ version: 2, columns: [{ id: 'c-brief', name: 'Briefings' }], activities: [] });
  let n = 0;
  const makeId = () => `id${++n}`;
  const rows = [
    { groupId: 'v:accueil', name: 'Accueil & billetterie', on: true, start: '09:15', duration: 15, place: 'Billetterie', owner: 'Ana' },
    { groupId: 'v:hurdles', name: 'Hurdles', on: true, start: '09:15', duration: 20, place: 'Piste (R-1)', owner: 'Ben' },
    { groupId: 'o:tv', name: 'TV', on: false, start: '09:15', duration: 15, place: '', owner: '' },
  ];
  programme = applyBriefingSeries(programme, { seriesId: 's1', columnId: 'c-brief', rows, makeId });
  assert.deepEqual(
    programme.activities.map((a) => [a.title, a.start, a.end, a.owner, a.groups.ids[0]]),
    [
      ['Briefing Accueil & billetterie', '09:15', '09:30', 'Ana', 'v:accueil'],
      ['Briefing Hurdles', '09:15', '09:35', 'Ben', 'v:hurdles'],
    ],
  );
  assert.deepEqual(getSeriesRows(programme, 's1').map((row) => [row.groupId, row.duration]), [['v:accueil', 15], ['v:hurdles', 20]]);
  programme = applyBriefingSeries(programme, { seriesId: 's1', columnId: 'c-brief', rows: [{ ...rows[0], start: '10:00' }], makeId });
  assert.deepEqual(programme.activities.map((a) => a.start), ['10:00']);
  assert.deepEqual(getTimelineForGroups(programme, ['v:hurdles']), []);
});

test('series briefings at the same time are stacked into one block', () => {
  const activities = [
    { id: 'a', seriesId: 's', start: '09:15', end: '09:30', column: 'c', category: 'briefing' },
    { id: 'b', seriesId: 's', start: '09:15', end: '09:45', column: 'c', category: 'briefing' },
    { id: 'c', seriesId: 's', start: '10:00', end: '10:15', column: 'c', category: 'briefing' },
    { id: 'd', seriesId: '', start: '09:15', end: '09:30', column: 'c', category: 'other' },
  ];
  const result = stackSeriesActivities(activities);
  const stack = result.find((item) => item.stack);
  assert.deepEqual(stack.members.map((m) => m.id), ['a', 'b']);
  assert.equal(stack.end, '09:45');
  assert.deepEqual(result.filter((item) => !item.stack).map((item) => item.id), ['c', 'd']);
});

test('conflicts: same owner at the same time, same place for two briefings', () => {
  const base = { allDay: false, note: '', people: '' };
  const a = { ...base, id: 'a', start: '09:00', end: '09:30', owner: 'Margot', place: 'Amphithéâtre', category: 'briefing' };
  const b = { ...base, id: 'b', start: '09:15', end: '09:45', owner: 'margot ', place: 'Hall', category: 'briefing' };
  const c = { ...base, id: 'c', start: '09:15', end: '09:45', owner: 'Ana', place: 'Amphithéâtre', category: 'briefing' };
  const d = { ...base, id: 'd', start: '09:30', end: '10:00', owner: 'Margot', place: 'Amphithéâtre', category: 'briefing' };
  assert.deepEqual(getActivityConflicts(a, [a, b, c, d]).map((i) => [i.kind, i.other.id]), [['owner', 'b'], ['place', 'c']]);
});

test('overlapping activities get separate lanes', () => {
  const { laneById, laneCount } = layoutLanes([
    { id: 'a', start: '09:00', end: '10:00' },
    { id: 'b', start: '09:30', end: '10:30' },
    { id: 'c', start: '10:00', end: '10:30' },
  ]);
  assert.equal(laneCount, 2);
  assert.deepEqual([laneById.get('a'), laneById.get('b'), laneById.get('c')], [0, 1, 0]);
});

test('column activities are sorted by start', () => {
  const activities = [
    { id: 'b', column: 'c1', start: '10:00', title: 'B' },
    { id: 'a', column: 'c1', start: '09:00', title: 'A' },
    { id: 'x', column: 'c2', start: '08:00', title: 'X' },
  ];
  assert.deepEqual(getColumnActivities(activities, { id: 'c1' }).map((a) => a.id), ['a', 'b']);
});

test('track entries come from the edition timetable, headers skipped', () => {
  const entries = getTrackEntries([
    { type: 'header', label: 'PRE-PROGRAM' },
    { type: 'event', time: '16:10', gender: 'WOMEN', event: '60m', round: 'Heat 1' },
    { type: 'info', time: '13:30', label: 'U12 60m' },
  ]);
  assert.deepEqual(entries, [{ time: '13:30', label: 'U12 60m' }, { time: '16:10', label: 'W 60m Heat 1' }]);
});

test('last year Sunday import maps teams, entrance posts, free columns and everyone', () => {
  const legacy = {
    columns: [
      { id: 'c1', name: 'Briefings' },
      { id: 'c2', name: 'Entrance – Billets' },
      { id: 'c3', name: 'Entrance – Runner inside' },
      { id: 'c4', name: 'Hurdles' },
      { id: 'c5', name: 'Blocks' },
    ],
    activities: [
      { title: 'ARRIVAL OF LUNEX', start: '08:30', end: '09:00', cols: ['c1', 'c2', 'c3', 'c4', 'c5'] },
      { title: 'Briefing Entrance (Ticket)', start: '09:30', end: '10:30', cols: ['c2'] },
      { title: 'Briefing Hurdles', start: '12:00', end: '12:30', cols: ['c4', 'c5'] },
    ],
  };
  const programme = normalizeProgramme(importLegacySunday(legacy, teams), 'sunday');
  const name = (id) => programme.columns.find((c) => c.id === id)?.name;
  assert.deepEqual(programme.activities.map((a) => a.column), ['col-general', 'col-sub-accueil-Billets', 'col-team-hurdles']);
  assert.equal(programme.activities[1].category, 'briefing');
  assert.equal(name('col-extra-legacy-0'), 'Briefings');
  // Posée sur Hurdles + Blocks (colonne libre, sans groupe) : reste pour Hurdles.
  assert.deepEqual(programme.activities[2].groups, { all: [], ids: ['v:hurdles'], except: [] });
});

test('Saturday import: a column named like a team is assigned to it, the rest stays a plain column', () => {
  const legacy = {
    saturday: {
      columns: [{ id: 'k1', name: 'Technical & Installation' }, { id: 'k2', name: 'TV' }],
      activities: [
        { title: 'Set Up Intercoms APEX', start: '10:00', end: '11:00', cols: ['k1'] },
        { title: 'Briefing TV', start: '13:00', end: '14:00', cols: ['k2'] },
      ],
    },
  };
  const programme = importLegacyDay('saturday', legacy, teams, [{ id: 'tv', name: 'TV' }]);
  assert.deepEqual(programme.columns.map((c) => [c.name, c.groups]), [
    ['', { all: [], ids: ['o:tv'], except: [] }],
    ['Technical & Installation', null],
  ]);
});

test('getPlanningDayDate accepts the Firestore Timestamp saved by Site web › Édition', async () => {
  const { getPlanningDayDate } = await import('../src/app/meeting-day-programme.js');
  const { editionDateYmd } = await import('../src/app/meeting-edition-utils.js');
  const timestamp = { toDate: () => new Date(2027, 0, 17, 12) };
  assert.equal(editionDateYmd(timestamp), '2027-01-17');
  assert.equal(editionDateYmd('2027-01-17'), '2027-01-17');
  assert.equal(editionDateYmd(null), '');
  const friday = getPlanningDayDate(timestamp, 'friday');
  assert.equal(friday.getDate(), 15);
});

test('moveActivityToDay moves the activity and copies its column when missing', () => {
  const source = normalizeProgramme(legacyDay, 'saturday');
  const target = normalizeProgramme({ version: 2, columns: [], activities: [] }, 'sunday');
  const moved = moveActivityToDay(source, target, 't');
  assert.ok(!moved.source.activities.some((a) => a.id === 't'));
  assert.deepEqual(moved.target.activities.map((a) => [a.id, a.column]), [['t', 'col-extra-x1']]);
  assert.deepEqual(moved.target.columns.map((c) => c.name), ['Technique & installation']);
});

test('categories: own names and colours, "Autre" always kept, unknown or deleted ones shown as Autre', async () => {
  const { getCategory, lightBackground, normalizeCategories, PROGRAMME_CATEGORIES } = await import('../src/app/meeting-day-programme.js');
  assert.equal(normalizeCategories(null), PROGRAMME_CATEGORIES);
  const categories = normalizeCategories({ categories: [{ value: 'cat-1', label: 'Accueil public', color: '#2e9a5a' }, { value: 'bad', label: '' }] });
  assert.deepEqual(categories.map((c) => c.value), ['cat-1', 'other']);
  assert.equal(categories[0].border, '#2e9a5a');
  assert.equal(categories[0].background, lightBackground('#2e9a5a'));
  assert.equal(getCategory('cat-1', categories).label, 'Accueil public');
  assert.equal(getCategory('briefing', categories).value, 'other');
  // Une activité garde sa catégorie personnalisée à l'enregistrement.
  const programme = normalizeProgramme({ version: 2, columns: [{ id: 'c' }], activities: [{ id: 'a', title: 'x', start: '09:00', end: '09:30', column: 'c', category: 'cat-1' }] });
  assert.equal(programme.activities[0].category, 'cat-1');
});
