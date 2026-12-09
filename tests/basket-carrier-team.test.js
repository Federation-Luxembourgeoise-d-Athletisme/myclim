import test from 'node:test';
import assert from 'node:assert/strict';

import { buildBasketCarrierRoster, isBasketCarrierTeam } from '../src/app/basket-carrier-team.js';

test('basket carrier team is recognised by its name', () => {
  assert.equal(isBasketCarrierTeam('Porte-panier'), true);
  assert.equal(isBasketCarrierTeam('Porte paniers'), true);
  assert.equal(isBasketCarrierTeam('Basket carriers'), true);
  assert.equal(isBasketCarrierTeam('Entrance'), false);
  assert.equal(isBasketCarrierTeam('Coach U12/U14'), false);
});

test('roster keeps basket requests only, drops withdrawn ones and counts retained children', () => {
  const stages = { a: 'confirmed', b: 'to-decide', c: 'withdrawn', d: 'waiting-parent', e: 'confirmed' };
  const requests = [
    { id: 'a', requestType: 'porte_panier', childFirstName: 'Zoé', childLastName: 'K', club: 'CSL' },
    { id: 'b', requestType: 'porte_panier', childName: 'Max L' },
    { id: 'c', requestType: 'porte_panier', childName: 'Old One' },
    { id: 'd', requestType: 'porte_panier', childName: 'Ana B' },
    { id: 'e', requestType: 'preprogram', childName: 'Runner' },
  ];
  const roster = buildBasketCarrierRoster(requests, (request) => ({ key: stages[request.id], label: stages[request.id] }));
  assert.deepEqual(roster.rows.map((row) => row.name), ['Zoé K', 'Ana B', 'Max L']);
  assert.equal(roster.retained, 2);
  assert.equal(roster.rows[0].club, 'CSL');
});
