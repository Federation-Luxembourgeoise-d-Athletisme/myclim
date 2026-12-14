import test from 'node:test';
import assert from 'node:assert/strict';

import { deskBadgeDocId, getPostForBox, planDeskBadgeSync } from '../src/app/desk-badges-helpers.js';

const posts = [{ id: 'vip', name: 'Entrée VIP' }, { id: 'public-1', name: 'Entrée public 1' }];
const postForBox = (box) => getPostForBox(box, {}, posts);

test('the VIP box goes to the VIP post by default, other boxes only when linked', () => {
  assert.equal(getPostForBox('VIP', {}, posts), 'vip');
  assert.equal(getPostForBox('Organisation', {}, posts), '');
  assert.equal(getPostForBox('Organisation', { Organisation: 'public-1' }, posts), 'public-1');
  assert.equal(getPostForBox('VIP', { VIP: '' }, posts), '');
  assert.equal(getPostForBox('VIP', { VIP: 'deleted-post' }, posts), '');
});

test('a printed badge in a linked box is published for its post', () => {
  const rows = [{ key: 'org:a', name: 'Alex Knaff', kind: 'VIP', role: 'Board', step: 'done', location: 'VIP', printedAt: '2026-12-14T10:00:00Z' }];
  const { writes, handOvers } = planDeskBadgeSync({ rows, existing: [], editionId: 'e27', postForBox });
  assert.equal(writes.length, 1);
  assert.equal(writes[0].id, deskBadgeDocId('e27', 'org:a'));
  assert.equal(writes[0].data.postId, 'vip');
  assert.equal(writes[0].data.handedOverAt, null);
  assert.equal(handOvers.length, 0);
});

test('nothing is written when the published badge is up to date', () => {
  const rows = [{ key: 'org:a', name: 'A', kind: 'VIP', role: '', step: 'done', location: 'VIP', printedAt: '' }];
  const first = planDeskBadgeSync({ rows, existing: [], editionId: 'e', postForBox });
  const existing = [{ id: first.writes[0].id, ...first.writes[0].data }];
  assert.equal(planDeskBadgeSync({ rows, existing, editionId: 'e', postForBox }).writes.length, 0);
});

test('a hand-over at the cash post is taken back by the module', () => {
  const rows = [{ key: 'k', name: 'A', kind: 'VIP', role: '', step: 'done', location: 'VIP', printedAt: '2026-12-14T10:00:00Z' }];
  const existing = [{ id: deskBadgeDocId('e', 'k'), editionId: 'e', badgeKey: 'k', name: 'A', kind: 'VIP', role: '', box: 'VIP', postId: 'vip', printedAt: '2026-12-14T10:00:00Z', handedOverAt: '2026-12-15T09:00:00Z', handedOverBy: 'Julie', handedOverPostName: 'Entrée VIP' }];
  const { writes, handOvers } = planDeskBadgeSync({ rows, existing, editionId: 'e', postForBox });
  assert.equal(handOvers.length, 1);
  assert.equal(writes.length, 0);
});

test('a reprint after the hand-over puts the badge back to hand over', () => {
  const rows = [{ key: 'k', name: 'A', kind: 'VIP', role: '', step: 'done', location: 'VIP', printedAt: '2026-12-16T10:00:00Z' }];
  const existing = [{ id: deskBadgeDocId('e', 'k'), postId: 'vip', handedOverAt: '2026-12-15T09:00:00Z' }];
  const { writes, handOvers } = planDeskBadgeSync({ rows, existing, editionId: 'e', postForBox });
  assert.equal(handOvers.length, 0);
  assert.equal(writes[0].data.handedOverAt, null);
});

test('a badge moved out of a linked box, or back to print, leaves the post', () => {
  const existing = [{ id: deskBadgeDocId('e', 'k'), postId: 'vip' }];
  const moved = planDeskBadgeSync({ rows: [{ key: 'k', step: 'done', location: 'Organisation' }], existing, editionId: 'e', postForBox });
  assert.deepEqual(moved.writes, [{ id: deskBadgeDocId('e', 'k'), data: { postId: '' } }]);
  const reset = planDeskBadgeSync({ rows: [{ key: 'k', step: 'todo', location: 'VIP' }], existing, editionId: 'e', postForBox });
  assert.deepEqual(reset.writes, [{ id: deskBadgeDocId('e', 'k'), data: { postId: '' } }]);
});
