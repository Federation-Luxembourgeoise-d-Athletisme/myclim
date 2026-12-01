import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildToplistUrl,
  parseToplistHtml,
  parseWaDate,
  readToplistQuery,
  selectToplistRows,
  splitWaName,
} from '../netlify/functions/_wa/toplist-core.mjs';

// Rows copied from a real worldathletics.org toplist page (markup kept as served).
const row = (rank, mark, href, name, dob, nat, pos, venue, date, score) => `
  <tr>
    <td data-th="Rank"> ${rank} </td>
    <td data-th="Mark"> ${mark} </td>
    <td data-th="WIND"> </td>
    <td data-th="Competitor"> <a href="${href}"> ${name} </a> </td>
    <td data-th="DOB"> ${dob} </td>
    <td data-th="Nat"> <img alt="${nat}" class="tableflag" src="https://media.aws.iaaf.org/Flags/${nat}.gif" /> ${nat} </td>
    <td data-th="Pos"> ${pos} </td>
    <td data-th=" "></td>
    <td data-th="Venue"> ${venue} </td>
    <td data-th="Date"> ${date} </td>
    <td data-th="ResultScore"> ${score} </td>
  </tr>`;

const SAMPLE = `
<table class="records-table">
  <tr><th>Rank</th><th>Mark</th></tr>
  ${row(1, '6.41', '/athletes/athlete=14961803', 'Jordan ANTHONY', '29 JUN 2004', 'USA', '1', 'Kujawsko-Pomorska Arena, Toruń (POL) (i)', '20 MAR 2026', 1262)}
  ${row(2, '6.43', '/athletes/ghana/benjamin-azamati-14590512', 'Benjamin AZAMATI', '14 JAN 1998', 'GHA', '1f1', 'Notre Dame HS, Sherman Oaks, CA (USA)', '27 JUN 2026', 1250)}
  ${row(3, '6.45', '/athletes/athlete=14976296', 'Kayinsola AJAYI', '14 SEP 2004', 'NGR', '1f1', 'R.A. &quot;Murray&quot; Fasken Indoor Track Stadium, College Station, TX (USA) (i)', '26 FEB 2026', 1239)}
  ${row(3, '6.45', '/athletes/luxembourg/alan-jehanno-15059399', 'Alan J&#201;HANNO', '06 JUN 2002', 'LUX', '1f2', 'Coque Sport Center, Luxembourg (LUX) (i)', '10 JAN 2026', 1239)}
  <tr><td data-th="Rank"></td><td data-th="Mark"></td></tr>
</table>`;

test('parseToplistHtml reads every row with WA id, names, dates and indoor flag', () => {
  const rows = parseToplistHtml(SAMPLE);
  assert.equal(rows.length, 4);
  assert.deepEqual(
    { ...rows[0] },
    {
      waRank: 1,
      mark: '6.41',
      wind: null,
      competitor: 'Jordan ANTHONY',
      firstName: 'Jordan',
      lastName: 'Anthony',
      waid: 14961803,
      waUrl: 'https://worldathletics.org/athletes/athlete=14961803',
      birthDate: '2004-06-29',
      birthYear: 2004,
      country: 'USA',
      place: '1',
      venue: 'Kujawsko-Pomorska Arena, Toruń (POL) (i)',
      indoor: true,
      date: '2026-03-20',
      resultScore: 1262,
    },
  );
  assert.equal(rows[1].indoor, false);
  assert.equal(rows[1].waid, 14590512);
  assert.equal(rows[2].venue, 'R.A. "Murray" Fasken Indoor Track Stadium, College Station, TX (USA) (i)');
  assert.equal(rows[3].lastName, 'Jéhanno');
});

test('selectToplistRows keeps WA ranks, or ranks indoor marks again with ties', () => {
  const rows = parseToplistHtml(SAMPLE);
  assert.deepEqual(selectToplistRows(rows, { limit: 2, indoorOnly: false }).map((r) => r.rank), [1, 2]);
  const indoor = selectToplistRows(rows, { limit: 30, indoorOnly: true });
  assert.deepEqual(indoor.map((r) => [r.rank, r.lastName]), [[1, 'Anthony'], [2, 'Ajayi'], [2, 'Jéhanno']]);
});

test('splitWaName separates first name and family name', () => {
  assert.deepEqual(splitWaName('Nina KENNEDY'), { firstName: 'Nina', lastName: 'Kennedy' });
  assert.deepEqual(splitWaName('Mondo DUPLANTIS'), { firstName: 'Mondo', lastName: 'Duplantis' });
  assert.deepEqual(splitWaName('Femke BOL-VAN DER MEER'), { firstName: 'Femke', lastName: 'Bol-Van Der Meer' });
  assert.deepEqual(splitWaName("Mary Jane O'NEILL"), { firstName: 'Mary Jane', lastName: "O'Neill" });
});

test('parseWaDate turns WA dates into ISO', () => {
  assert.equal(parseWaDate('05 APR 1997'), '1997-04-05');
  assert.equal(parseWaDate('1997'), null);
  assert.equal(parseWaDate(''), null);
});

test('readToplistQuery validates and buildToplistUrl builds the WA page address', () => {
  const query = readToplistQuery(new URLSearchParams('type=sprints&discipline=60-metres&sex=women&season=2026&regionType=countries&region=lux&indoorOnly=1'));
  assert.equal(query.limit, 30);
  assert.equal(query.indoorOnly, true);
  assert.equal(
    buildToplistUrl(query, 2),
    'https://worldathletics.org/records/toplists/sprints/60-metres/all/women/senior/2026?regionType=countries&region=lux&page=2&bestResultsOnly=true',
  );
  assert.throws(() => readToplistQuery(new URLSearchParams('type=sprints&discipline=../x')), /slugs/);
  assert.throws(() => readToplistQuery(new URLSearchParams('type=sprints&discipline=60-metres&regionType=area')), /region/);
});
