import test from 'node:test';
import assert from 'node:assert/strict';

import { annotateToplist, buildRosterIndex, enteredNotListed } from '../src/app/wa-toplist-roster.js';

const athletes = [
  { id: 'a1', firstName: 'Jordan', lastName: 'Anthony', nationality: 'USA', event: '60m M', waid: 14961803, status: 'ok' },
  { id: 'a2', firstName: 'Alan', lastName: 'Jehanno', nationality: 'LUX', event: '60m M', status: 'ok' },
  { id: 'a3', firstName: 'Kishane', lastName: 'Thompson', nationality: 'JAM', event: '60m M', status: 'out' },
  { id: 'a4', firstName: 'Paul', lastName: 'Coach', event: 'Coach', staffRole: 'coach' },
  { id: 'a5', firstName: 'Luc', lastName: 'Dostert', nationality: 'LUX', event: '60m M', status: 'ok' },
  { id: 'a6', firstName: 'Molly', lastName: 'Caudery', nationality: 'GBR', event: 'PV W', waid: 14688948 },
];

const rows = [
  { rank: 1, firstName: 'Jordan', lastName: 'Anthony', country: 'USA', waid: 14961803 },
  { rank: 2, firstName: 'Kishane', lastName: 'Thompson', country: 'JAM', waid: 14700000 },
  { rank: 3, firstName: 'Alan', lastName: 'Jéhanno', country: 'LUX', waid: 15059399 },
  { rank: 4, firstName: 'Luc', lastName: 'Dostert', country: 'BEL', waid: 15000000 },
];

test('meeting athletes are matched by WAID, then by name + country; out and staff are left out', () => {
  const index = buildRosterIndex(athletes);
  const annotated = annotateToplist(rows, index);
  assert.deepEqual(annotated.map((r) => r.meeting.map((e) => e.athlete.id)), [['a1'], [], ['a2'], []]);
  assert.equal(annotated[0].meeting[0].eventLabel, '60m M');
});

test('enteredNotListed lists entries of the event missing from the toplist', () => {
  const index = buildRosterIndex(athletes);
  const annotated = annotateToplist(rows, index);
  assert.deepEqual(enteredNotListed(annotated, index, '60m', 'M').map((e) => e.athlete.id), ['a5']);
  assert.deepEqual(enteredNotListed(annotated, index, 'polevault', 'W').map((e) => e.athlete.id), ['a6']);
  assert.deepEqual(enteredNotListed(annotated, index, 'polevault', 'M'), []);
});
