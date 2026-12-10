'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../lib/sla');

const HOUR = 3600000;
const created = '2026-12-11T01:00:00.000Z';

function active(priority, extra = {}) {
  return {
    id: 'TKT-0001',
    status: 'Open',
    priority,
    slaHours: S.SLA_HOURS[priority],
    createdAt: created,
    dueAt: S.computeDue(created, priority),
    ...extra,
  };
}

test('1. due dates are exactly 4, 8, 24 and 72 elapsed hours after creation', () => {
  for (const [p, h] of [['P1', 4], ['P2', 8], ['P3', 24], ['P4', 72]]) {
    assert.equal(new Date(S.computeDue(created, p)).getTime() - new Date(created).getTime(), h * HOUR);
  }
});

test('5. indicator is green above 25%, amber at 25% or less, red after the due time', () => {
  const t = active('P3'); // 24h, so 25% is 6h left
  const due = new Date(t.dueAt).getTime();
  assert.equal(S.slaInfo(t, new Date(due - 6 * HOUR - 60000)).state, 'ok');
  assert.equal(S.slaInfo(t, new Date(due - 6 * HOUR)).state, 'warn');
  assert.equal(S.slaInfo(t, new Date(due)).state, 'warn', 'exactly at the deadline is not breached');
  assert.equal(S.slaInfo(t, new Date(due + 1000)).state, 'bad');
  assert.equal(S.slaInfo(t, new Date(due + 1000)).label, 'BREACHED');
});

test('5. completed tickets show the final outcome, not a countdown', () => {
  const met = S.slaInfo(active('P1', { status: 'Resolved', slaOutcome: 'met', resolvedAt: created }), new Date());
  assert.equal(met.label, 'Met SLA');
  assert.equal(met.remainingMs, null);
  const late = S.slaInfo(active('P1', { status: 'Closed', slaOutcome: 'breached', resolvedAt: created }), new Date());
  assert.equal(late.label, 'Breached SLA');
});

test('6. resolving exactly at the due time is met, one second later is breached', () => {
  const due = S.computeDue(created, 'P1');
  assert.equal(S.outcomeAt(due, due), 'met');
  assert.equal(S.outcomeAt(due, new Date(new Date(due).getTime() + 1000).toISOString()), 'breached');
});

test('11. UTC timestamps display as Singapore time (UTC+8) labelled SGT', () => {
  assert.equal(S.formatSGT('2026-12-11T01:00:00.000Z'), '11 Dec 2026, 09:00 SGT');
  assert.equal(S.formatSGT('2026-12-31T16:30:00.000Z'), '01 Jan 2027, 00:30 SGT');
  assert.equal(S.formatSGT('2026-09-30T16:00:00.000Z'), '01 Oct 2026, 00:00 SGT');
  assert.equal(S.formatSGT(null), '');
});

test('durations are shown in a compact form', () => {
  assert.equal(S.formatDuration(72 * HOUR + 20 * 60000), '3d 0h');
  assert.equal(S.formatDuration(68 * HOUR), '2d 20h');
  assert.equal(S.formatDuration(HOUR + 12 * 60000), '1h 12m');
  assert.equal(S.formatDuration(-5 * 60000), '5m');
});
