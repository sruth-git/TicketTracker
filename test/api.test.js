'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp, HOUR, T0 } = require('../test-support/helpers');
const { getConfig } = require('../lib/server');

const ids = (r) => r.body.tickets.map((t) => t.id);

test('1. P1 and P4 tickets get deadlines exactly 4 and 72 hours after creation', async () => {
  const app = await startApp();
  try {
    const p1 = await app.ticket('P1');
    const p4 = await app.ticket('P4');
    assert.equal(new Date(p1.dueAt).getTime() - new Date(p1.createdAt).getTime(), 4 * HOUR);
    assert.equal(new Date(p4.dueAt).getTime() - new Date(p4.createdAt).getTime(), 72 * HOUR);
    assert.equal(new Date((await app.ticket('P2')).dueAt).getTime() - T0.getTime(), 8 * HOUR);
    assert.equal(new Date((await app.ticket('P3')).dueAt).getTime() - T0.getTime(), 24 * HOUR);
  } finally { await app.close(); }
});

test('2. missing, blank or over-length required fields are rejected with 400', async () => {
  const app = await startApp();
  try {
    const good = { actor: 'Mei Chen', summary: 's', description: 'd', category: 'Network', priority: 'P2' };
    for (const field of ['summary', 'description', 'category', 'priority']) {
      const missing = { ...good };
      delete missing[field];
      assert.equal((await app.post('/api/tickets', missing)).status, 400, `missing ${field}`);
      const blank = await app.post('/api/tickets', { ...good, [field]: '   ' });
      assert.equal(blank.status, 400, `blank ${field}`);
      assert.match(blank.body.error, /required/i);
    }
    assert.equal((await app.post('/api/tickets', { ...good, summary: 'x'.repeat(121) })).status, 400);
    assert.equal((await app.post('/api/tickets', { ...good, category: 'Pizza' })).status, 400);
    assert.equal((await app.post('/api/tickets', { ...good, priority: 'P9' })).status, 400);
    assert.equal((await app.post('/api/tickets', { ...good, actor: 'Nobody' })).status, 400);
    assert.equal((await app.get('/api/tickets?status=all')).body.total, 0, 'nothing was saved');
  } finally { await app.close(); }
});

test('3. ticket IDs are sequential: TKT-0001, TKT-0002, ...', async () => {
  const app = await startApp();
  try {
    assert.equal((await app.ticket()).id, 'TKT-0001');
    assert.equal((await app.ticket()).id, 'TKT-0002');
    assert.equal((await app.ticket()).id, 'TKT-0003');
  } finally { await app.close(); }
});

test('4. queue sorts overdue first (most overdue first), then by least time remaining', async () => {
  const app = await startApp();
  try {
    const a = await app.ticket('P1'); // due T0+4h
    app.advance(0.5 * HOUR);
    const d = await app.ticket('P1'); // due T0+4.5h
    app.advance(0.5 * HOUR);
    const c = await app.ticket('P2'); // due T0+9h
    const b = await app.ticket('P4'); // due T0+75h
    app.setNow(T0.getTime() + 6 * HOUR); // a is 2h overdue, d is 1.5h overdue
    const r = await app.get('/api/tickets');
    assert.deepEqual(ids(r), [a.id, d.id, c.id, b.id]);
    assert.equal(r.body.tickets[0].sla.state, 'bad');
    assert.deepEqual(r.body.stats, { breached: 2, atRisk: 0, onTrack: 2, active: 4 });
  } finally { await app.close(); }
});

test('4. equal time remaining is broken by creation time, then ID', async () => {
  const app = await startApp();
  try {
    const first = await app.ticket('P3');
    const second = await app.ticket('P3'); // same created time and due time
    assert.deepEqual(ids(await app.get('/api/tickets')), [first.id, second.id]);
  } finally { await app.close(); }
});

test('5. indicators switch at 25% remaining and after the due time', async () => {
  const app = await startApp();
  try {
    const t = await app.ticket('P3'); // 24h, due T0+24h
    const state = async () => (await app.get('/api/tickets/' + t.id)).body.ticket.sla;
    app.setNow(T0.getTime() + 18 * HOUR - 60000);
    assert.equal((await state()).state, 'ok');
    app.setNow(T0.getTime() + 18 * HOUR);
    assert.equal((await state()).state, 'warn');
    assert.equal((await state()).label, 'At risk');
    app.setNow(T0.getTime() + 24 * HOUR);
    assert.equal((await state()).state, 'warn', 'on the deadline is not breached');
    app.setNow(T0.getTime() + 24 * HOUR + 1000);
    assert.equal((await state()).state, 'bad');
  } finally { await app.close(); }
});

test('5/6/11. resolution freezes the SLA outcome and closing does not restart the clock', async () => {
  const app = await startApp();
  try {
    const onTime = await app.ticket('P1'); // due T0+4h
    const late = await app.ticket('P1');
    // Resolve exactly at the deadline: met.
    app.setNow(T0.getTime() + 4 * HOUR);
    let r = await app.post(`/api/tickets/${onTime.id}/status`, { actor: 'Wei Lim', status: 'Resolved', note: 'Fixed' });
    assert.equal(r.body.ticket.slaOutcome, 'met');
    assert.equal(r.body.ticket.sla.label, 'Met SLA');
    // Resolve one second late: breached.
    app.setNow(T0.getTime() + 4 * HOUR + 1000);
    r = await app.post(`/api/tickets/${late.id}/status`, { actor: 'Wei Lim', status: 'Resolved', note: 'Fixed late' });
    assert.equal(r.body.ticket.slaOutcome, 'breached');
    assert.equal(r.body.ticket.sla.label, 'Breached SLA');
    // Days later and after closing, nothing changes.
    app.setNow(T0.getTime() + 200 * HOUR);
    r = await app.post(`/api/tickets/${onTime.id}/status`, { actor: 'Wei Lim', status: 'Closed', note: 'Confirmed with user' });
    assert.equal(r.body.ticket.slaOutcome, 'met');
    assert.equal(r.body.ticket.resolvedAt, new Date(T0.getTime() + 4 * HOUR).toISOString());
    assert.equal(r.body.ticket.sla.state, 'met');
    // A ticket closed straight from Open stops its clock at that moment.
    const skip = await app.ticket('P2');
    app.advance(9 * HOUR);
    r = await app.post(`/api/tickets/${skip.id}/status`, { actor: 'Wei Lim', status: 'Closed', note: 'Duplicate' });
    assert.equal(r.body.ticket.slaOutcome, 'breached');
  } finally { await app.close(); }
});

test('7. forward transitions (including skipping) succeed; others are rejected', async () => {
  const app = await startApp();
  try {
    const t = await app.ticket();
    const move = (status, note = 'Did some work') => app.post(`/api/tickets/${t.id}/status`, { actor: 'Aroha Tan', status, note });
    assert.equal((await move('Open')).status, 400, 'same status');
    assert.equal((await move('Banana')).status, 400, 'unknown status');
    assert.equal((await move('In Progress', '')).status, 400, 'blank note');
    assert.equal((await move('In Progress', '   ')).status, 400, 'whitespace note');
    assert.equal((await app.post(`/api/tickets/${t.id}/status`, { actor: 'Aroha Tan', status: 'In Progress' })).status, 400, 'missing note');
    assert.equal((await move('Resolved', 'Skipped straight to resolved')).status, 200, 'skipping is allowed');
    assert.equal((await move('In Progress')).status, 400, 'backwards');
    assert.equal((await move('Open')).status, 400, 'backwards');
    const r = await move('Closed', 'Closed after confirmation');
    assert.equal(r.status, 200);
    assert.equal(r.body.ticket.status, 'Closed');
    assert.equal((await move('Closed')).status, 400);
  } finally { await app.close(); }
});

test('8. a person must belong to the chosen team, and changing team clears the person', async () => {
  const app = await startApp();
  try {
    const ref = (await app.get('/api/ref')).body;
    assert.deepEqual(ref.teams, ['Service Desk', 'Infrastructure', 'Applications', 'Identity & Access']);
    for (const team of ref.teams) {
      assert.ok(ref.people.filter((p) => p.role === 'agent' && p.team === team).length >= 2, `${team} has two agents`);
    }
    const t = await app.ticket();
    const assign = (body) => app.post(`/api/tickets/${t.id}/assign`, { actor: 'Aroha Tan', ...body });
    assert.equal((await assign({ team: 'Infrastructure', assignee: 'Aroha Tan' })).status, 400, 'wrong team');
    assert.equal((await assign({ assignee: 'Wei Lim' })).status, 400, 'person without a team');
    assert.equal((await assign({ team: 'Nowhere' })).status, 400, 'unknown team');
    assert.equal((await assign({ team: 'Infrastructure', assignee: 'Wei Lim' })).status, 200);
    const r = await assign({ team: 'Applications' }); // change team only
    assert.equal(r.body.ticket.team, 'Applications');
    assert.equal(r.body.ticket.assignee, null, 'person cleared');
    assert.equal((await assign({ team: 'Applications' })).status, 400, 'nothing to change');
  } finally { await app.close(); }
});

test('9. every change writes an audit event with actor, old/new values and a UTC timestamp', async () => {
  const app = await startApp();
  try {
    const t = await app.ticket('P2');
    app.advance(HOUR);
    await app.post(`/api/tickets/${t.id}/assign`, { actor: 'Aroha Tan', team: 'Infrastructure', assignee: 'Wei Lim' });
    app.advance(HOUR);
    await app.post(`/api/tickets/${t.id}/status`, { actor: 'Wei Lim', status: 'In Progress', note: 'Looking at it' });
    const audit = (await app.get('/api/tickets/' + t.id)).body.audit;
    assert.deepEqual(audit.map((e) => e.type), ['created', 'team_changed', 'assignee_changed', 'status_changed']);
    assert.deepEqual(audit.map((e) => e.actor), ['Mei Chen', 'Aroha Tan', 'Aroha Tan', 'Wei Lim']);
    assert.equal(audit[0].at, T0.toISOString());
    assert.equal(audit[1].at, new Date(T0.getTime() + HOUR).toISOString());
    assert.equal(audit[3].at, new Date(T0.getTime() + 2 * HOUR).toISOString());
    assert.equal(audit[1].oldValue, null);
    assert.equal(audit[1].newValue, 'Infrastructure');
    assert.equal(audit[2].newValue, 'Wei Lim');
    assert.equal(audit[3].oldValue, 'Open');
    assert.equal(audit[3].newValue, 'In Progress');
    assert.equal(audit[3].note, 'Looking at it');
    assert.equal(audit[0].atDisplay, '11 Dec 2026, 09:00 SGT');
  } finally { await app.close(); }
});

test('10. tickets, assignments and the audit trail survive a restart', async () => {
  const first = await startApp();
  const dataFile = first.dataFile;
  let id;
  try {
    const t = await first.ticket('P1', { summary: 'Printer on fire' });
    id = t.id;
    await first.post(`/api/tickets/${id}/assign`, { actor: 'Aroha Tan', team: 'Service Desk', assignee: 'Jun Ito' });
    await first.post(`/api/tickets/${id}/status`, { actor: 'Jun Ito', status: 'In Progress', note: 'On my way' });
  } finally { await first.close(); }

  const second = await startApp({ dataFile });
  try {
    const r = await second.get('/api/tickets/' + id);
    assert.equal(r.body.ticket.summary, 'Printer on fire');
    assert.equal(r.body.ticket.team, 'Service Desk');
    assert.equal(r.body.ticket.assignee, 'Jun Ito');
    assert.equal(r.body.ticket.status, 'In Progress');
    assert.equal(r.body.audit.length, 4);
    assert.equal((await second.ticket()).id, 'TKT-0002', 'ID counter continues');
  } finally { await second.close(); }
});

test('12. search matches summary (partial, any case) and ID, not the description', async () => {
  const app = await startApp();
  try {
    const a = await app.ticket('P3', { summary: 'VPN keeps dropping', description: 'nothing special' });
    const b = await app.ticket('P3', { summary: 'Printer jam', description: 'the vpn is fine' });
    await app.ticket('P3', { summary: 'Mouse broken' });
    assert.deepEqual(ids(await app.get('/api/tickets?q=vPn')), [a.id]);
    assert.deepEqual(ids(await app.get('/api/tickets?q=0002')), [b.id]);
    assert.deepEqual(ids(await app.get('/api/tickets?q=TKT-0002')), [b.id]);
    assert.deepEqual((await app.get('/api/tickets?q=zzz')).body.tickets, []);
    await app.post(`/api/tickets/${a.id}/status`, { actor: 'Wei Lim', status: 'Resolved', note: 'Done' });
    assert.deepEqual(ids(await app.get('/api/tickets?q=vpn&status=active')), []);
    assert.deepEqual(ids(await app.get('/api/tickets?q=vpn&status=resolved')), [a.id]);
    assert.deepEqual(ids(await app.get('/api/tickets?q=vpn&status=all')), [a.id]);
  } finally { await app.close(); }
});

test('12. status, priority and "my tickets" filters work', async () => {
  const app = await startApp();
  try {
    const a = await app.ticket('P1');
    const b = await app.ticket('P4', { actor: 'Daniel Koh' });
    await app.post(`/api/tickets/${a.id}/status`, { actor: 'Wei Lim', status: 'In Progress', note: 'On it' });
    assert.deepEqual(ids(await app.get('/api/tickets?status=in%20progress')), [a.id]);
    assert.deepEqual(ids(await app.get('/api/tickets?status=open')), [b.id]);
    assert.deepEqual(ids(await app.get('/api/tickets?priority=P4')), [b.id]);
    assert.deepEqual(ids(await app.get('/api/tickets?scope=mine&reporter=Daniel%20Koh&status=all')), [b.id]);
    assert.equal((await app.get('/api/tickets?status=nope')).status, 400);
    assert.equal((await app.get('/api/tickets?scope=mine')).status, 400);
  } finally { await app.close(); }
});

test('13. sorting works in both directions, with search and filters', async () => {
  const app = await startApp();
  try {
    const t1 = await app.ticket('P4', { summary: 'Banana' });
    app.advance(HOUR);
    const t2 = await app.ticket('P1', { summary: 'apple' });
    app.advance(HOUR);
    const t3 = await app.ticket('P2', { summary: 'Cherry' });
    await app.post(`/api/tickets/${t3.id}/status`, { actor: 'Wei Lim', status: 'In Progress', note: 'Started' });
    // Default order: time left ascending (P1 is due soonest, then P2, then P4).
    assert.deepEqual(ids(await app.get('/api/tickets')), [t2.id, t3.id, t1.id]);
    assert.deepEqual(ids(await app.get('/api/tickets?sort=rem&dir=desc')), [t1.id, t3.id, t2.id]);
    assert.deepEqual(ids(await app.get('/api/tickets?sort=priority&dir=asc')), [t2.id, t3.id, t1.id]);
    assert.deepEqual(ids(await app.get('/api/tickets?sort=priority&dir=desc')), [t1.id, t3.id, t2.id]);
    assert.deepEqual(ids(await app.get('/api/tickets?sort=id&dir=desc')), [t3.id, t2.id, t1.id]);
    assert.deepEqual(ids(await app.get('/api/tickets?sort=summary&dir=asc')), [t2.id, t1.id, t3.id]);
    assert.deepEqual(ids(await app.get('/api/tickets?sort=status&dir=desc')), [t3.id, t2.id, t1.id]);
    assert.deepEqual(ids(await app.get('/api/tickets?sort=due&dir=asc')), [t2.id, t3.id, t1.id]);
    assert.deepEqual(ids(await app.get('/api/tickets?sort=id&dir=desc&q=an')), [t1.id], 'search + sort');
    assert.deepEqual(ids(await app.get('/api/tickets?sort=priority&dir=desc&status=open')), [t1.id, t2.id], 'filter + sort');
    // Unassigned tickets sort last when ascending.
    await app.post(`/api/tickets/${t1.id}/assign`, { actor: 'Aroha Tan', team: 'Applications', assignee: 'Nina Patel' });
    assert.equal(ids(await app.get('/api/tickets?sort=team&dir=asc')).at(0), t1.id);
    assert.equal((await app.get('/api/tickets?sort=bogus')).status, 400);
    assert.equal((await app.get('/api/tickets?dir=sideways')).status, 400);
  } finally { await app.close(); }
});

test('13. completed tickets sort after active ones, most recently finished first', async () => {
  const app = await startApp();
  try {
    const a = await app.ticket('P3');
    const b = await app.ticket('P3');
    const c = await app.ticket('P3');
    app.advance(HOUR);
    await app.post(`/api/tickets/${a.id}/status`, { actor: 'Wei Lim', status: 'Resolved', note: 'Done' });
    app.advance(HOUR);
    await app.post(`/api/tickets/${b.id}/status`, { actor: 'Wei Lim', status: 'Resolved', note: 'Done' });
    assert.deepEqual(ids(await app.get('/api/tickets?status=all')), [c.id, b.id, a.id]);
  } finally { await app.close(); }
});

test('14. hosting: /health works and settings come from environment variables', async () => {
  const app = await startApp();
  try {
    const r = await app.get('/health');
    assert.equal(r.status, 200);
    assert.equal(r.body.status, 'ok');
    const page = await fetch(app.base + '/');
    assert.equal(page.status, 200);
    assert.match(await page.text(), /IT Ticket Tracker/);
    assert.equal((await fetch(app.base + '/../server.js')).status, 404);
    assert.equal((await fetch(app.base + '/%2e%2e/server.js')).status, 404);
  } finally { await app.close(); }
  assert.deepEqual(getConfig({ PORT: '8080', HOST: '127.0.0.1', DATA_FILE: '/data/x.json', APP_PASSWORD: 'pw' }),
    { port: 8080, host: '127.0.0.1', dataFile: '/data/x.json', password: 'pw', sessionSecret: '' });
  assert.equal(getConfig({ VERCEL: '1' }).dataFile, '/tmp/db.json', 'Vercel writes to /tmp');
  const defaults = getConfig({});
  assert.equal(defaults.port, 3000);
  assert.equal(defaults.host, '0.0.0.0');
  assert.match(defaults.dataFile.replace(/\\/g, '/'), /data\/db\.json$/);
});

test('seed: a fresh install gets demo tickets that show every indicator', async () => {
  const app = await startApp({ seedDemo: true });
  try {
    const r = await app.get('/api/tickets?status=all');
    assert.equal(r.body.total, 5);
    const states = r.body.tickets.map((t) => t.sla.state).sort();
    assert.deepEqual(states, ['bad', 'met', 'ok', 'ok', 'warn']);
  } finally { await app.close(); }
});

