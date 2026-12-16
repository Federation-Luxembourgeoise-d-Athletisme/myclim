import test from 'node:test';
import assert from 'node:assert/strict';

import { groupPrintedVipLots } from '../src/app/vip-badge-print.js';

test('printed VIP badges are grouped by batch, latest first', () => {
  const lots = groupPrintedVipLots([
    { id: 'a', firstName: 'A', badgePrintStatus: 'imprime', badgePrintedAt: '2026-12-15T09:00:00Z' },
    { id: 'b', firstName: 'B', badgePrintStatus: 'imprime', badgePrintedAt: '2026-12-16T09:00:00Z', hasCompanion: true },
    { id: 'c', firstName: 'C', badgePrintStatus: 'imprime', badgePrintedAt: '2026-12-16T09:00:00Z' },
    { id: 'd', firstName: 'D', badgePrintStatus: 'en_file' },
  ]);
  assert.deepEqual(lots.map((lot) => [lot.registrations.map((r) => r.id).join(''), lot.badgeCount]), [['bc', 3], ['a', 1]]);
});
