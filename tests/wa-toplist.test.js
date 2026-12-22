import test from 'node:test';
import assert from 'node:assert/strict';

import { findActionId, parseActionResponse, scriptUrls } from '../netlify/functions/_wa/action.mjs';
import { buildToplistFilters, rankRows, readToplistQuery, toplistRows } from '../netlify/functions/_wa/toplist-core.mjs';

// Same fields as a real answer of worldathletics.org (December 2026).
const result = (position, mark, id, firstName, lastName, nat, venue, extra = {}) => ({
  position, race: 'f1', placement: '1', result: mark, resultScore: 1262, ISODate: '2026-03-20', venue, environment: 'outdoor', wind: null, records: null,
  athlete: { id, name: `${firstName} ${lastName}`, nationalityCode: nat, firstName, lastName, ISOBirthDate: '2004-06-29', birthDateValidity: 'D', genderCode: 'm', url: `https://www.worldathletics.org/en/athletes/x-${id}/`, ...extra }, order: position,
});
const RESULTS = [
  result(1, '6.31', 1, 'Armand', 'DUPLANTIS', 'SWE', 'IFU Arena, Uppsala (SWE) (i)'),
  result(2, '6.20', 2, 'Emmanouil', 'KARALIS', 'GRE', 'Letzigrund, Zürich (SUI)'),
  result(3, '6.17', 2, 'Emmanouil', 'KARALIS', 'GRE', 'Paiania (GRE) (i)'),
  result(3, '6.17', 3, 'Alan', "J'HANNO-SMITH", 'LUX', 'Coque Sport Center, Luxembourg (LUX) (i)', { birthDateValidity: 'Y' }),
  result(5, '6.00', 1, 'Armand', 'DUPLANTIS', 'SWE', 'Berlin (GER) (i)'),
];
const query = (text) => readToplistQuery(new URLSearchParams(text));

test('response of the page is read, anything else is an error', () => {
  const text = `0:{"a":"$@1","b":"2.3.1"}\n1:${JSON.stringify({ pagination: { totalItems: 5 }, data: { results: RESULTS } })}\n`;
  assert.equal(parseActionResponse(text).data.results.length, 5);
  assert.throws(() => parseActionResponse('0:{"a":"$@1"}\n1:null\n'), /no data/);
  assert.throws(() => parseActionResponse('<html>'), /no data/);
});

test('rows: names, WA id, birth, indoor flag', () => {
  const [first, , , fourth] = toplistRows(RESULTS, { indoorOnly: false });
  assert.deepEqual(first, {
    waRank: 1, mark: '6.31', wind: null, competitor: 'Armand DUPLANTIS', firstName: 'Armand', lastName: 'Duplantis', waid: 1,
    waUrl: 'https://www.worldathletics.org/en/athletes/x-1/', birthDate: '2004-06-29', birthYear: 2004, country: 'SWE', place: '1f1',
    venue: 'IFU Arena, Uppsala (SWE) (i)', indoor: true, date: '2026-03-20', resultScore: 1262,
  });
  assert.deepEqual([fourth.lastName, fourth.birthDate, fourth.birthYear], ["J'Hanno-Smith", null, 2004]);
});

test('indoor only: best indoor mark of each athlete, ranked again with ties', () => {
  const rows = toplistRows(RESULTS, { indoorOnly: true });
  assert.deepEqual(rankRows(rows, { limit: 30, indoorOnly: true }).map((r) => [r.rank, r.waid, r.mark]), [[1, 1, '6.31'], [2, 2, '6.17'], [2, 3, '6.17']]);
  assert.deepEqual(rankRows(toplistRows(RESULTS, {}), { limit: 2 }).map((r) => r.rank), [1, 2]);
});

test('filters: short track list from 200 m up, all marks read for mixed lists', () => {
  const track = buildToplistFilters(query('discipline=800-metres&sex=women&season=2027&regionType=area&region=europe&indoorOnly=1'), 2);
  assert.deepEqual([track.disciplineId, track.gender, track.season, track.areaScope, track.regionCode, track.bestResultsOnly, track.page], ['10229579', 'w', '2027', 'area', 'EUR', true, 2]);
  const vault = buildToplistFilters(query('discipline=pole-vault&regionType=countries&region=lux&indoorOnly=1'));
  assert.deepEqual([vault.disciplineId, vault.areaScope, vault.regionCode, vault.bestResultsOnly], ['10229616', 'federation', 'LUX', false]);
  assert.equal(buildToplistFilters(query('discipline=800-metres')).disciplineId, '10229501');
});

test('query is validated', () => {
  assert.equal(query('discipline=60-metres').limit, 30);
  for (const bad of ['discipline=../x', 'discipline=constructor', 'discipline=60-metres-hurdles', 'discipline=60-metres&regionType=area', 'discipline=60-metres&regionType=countries&region=luxembourg']) assert.throws(() => query(bad));
});

test('action id is found in the page scripts', () => {
  assert.deepEqual(scriptUrls('<script src="/_next/static/chunks/a-1.js"></script><script src="/_next/static/chunks/a-1.js">'), ['https://www.worldathletics.org/_next/static/chunks/a-1.js']);
  const id = '409e60ff37361c2bd38b48037206a1a3216b701489';
  assert.equal(findActionId(`x=(0,r.createServerReference)("00aa17a179e98dc43a932d33a57769cb30",r.c,void 0,r.f,"getOther"),y=(0,eg.createServerReference)("${id}",eg.callServer,void 0,eg.findSourceMapURL,"getTopListsData")`, 'getTopListsData'), id);
  assert.equal(findActionId('nothing', 'getTopListsData'), null);
});
