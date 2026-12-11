'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../lib/server');

const T0 = new Date('2026-12-11T01:00:00.000Z'); // 09:00 SGT
const HOUR = 3600000;

function tempFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ticket-test-'));
  return path.join(dir, 'db.json');
}

// Starts the app on a random port with a controllable clock and no demo data.
async function startApp(opts = {}) {
  const state = { now: new Date(opts.start || T0) };
  const dataFile = opts.dataFile || tempFile();
  const server = createApp({ dataFile, clock: () => new Date(state.now), seedDemo: opts.seedDemo === true });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  async function call(method, url, body) {
    const res = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  }

  return {
    base,
    dataFile,
    state,
    setNow: (d) => { state.now = new Date(d); },
    advance: (ms) => { state.now = new Date(state.now.getTime() + ms); },
    get: (url) => call('GET', url),
    post: (url, body) => call('POST', url, body),
    close: () => new Promise((resolve) => server.close(resolve)),
    // Convenience: create a ticket as Mei Chen.
    async ticket(priority = 'P3', extra = {}) {
      const r = await call('POST', '/api/tickets', {
        actor: 'Mei Chen',
        summary: 'Sample ticket',
        description: 'Sample description',
        category: 'Software',
        priority,
        ...extra,
      });
      if (r.status !== 201) throw new Error('create failed: ' + JSON.stringify(r.body));
      return r.body.ticket;
    },
  };
}

module.exports = { startApp, T0, HOUR, tempFile };

