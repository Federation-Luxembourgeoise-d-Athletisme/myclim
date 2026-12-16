import test from 'node:test';
import assert from 'node:assert/strict';

import { capitalizeFirstName, withCapitalizedFirstNames } from '../src/app/first-name.js';
import { buildVipRegistrationPayload } from '../src/app/vip-helpers.js';

test('first letter of each part only', () => {
  const cases = { margot: 'Margot', ' élodie ': 'Élodie', 'marie-anne': 'Marie-Anne', 'jean pierre': 'Jean Pierre', 'maria de lurdes': 'Maria de Lurdes', McKenna: 'McKenna', TOM: 'TOM', '': '' };
  for (const [input, expected] of Object.entries(cases)) assert.equal(capitalizeFirstName(input), expected);
  assert.equal(capitalizeFirstName(undefined), '');
});

test('whole form: every first name, children included, last names untouched', () => {
  const form = withCapitalizedFirstNames({ parentFirstName: 'anne', lastName: 'de souza', password: ' x ', children: [{ firstName: 'léo', lastName: 'b' }] });
  assert.deepEqual(form, { parentFirstName: 'Anne', lastName: 'de souza', password: ' x ', children: [{ firstName: 'Léo', lastName: 'b' }] });
});

test('VIP registration', () => {
  const payload = buildVipRegistrationPayload({ firstName: 'paul', guestFirstName: 'lea' });
  assert.equal(payload.firstName, 'Paul');
  assert.equal(payload.guestFirstName, 'Lea');
});
