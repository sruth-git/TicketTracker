'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../lib/server');
const { tempFile } = require('../test-support/helpers');

async function start(opts) {
  const server = createApp({ dataFile: tempFile(), seedDemo: false, ...opts });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, close: () => new Promise((resolve) => server.close(resolve)) };
}

const login = (base, password) =>
  fetch(base + '/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });

const cookieOf = (res) => (res.headers.get('set-cookie') || '').split(';')[0];

test('auth: without a password the app is blocked until you sign in', async () => {
  const app = await start({ password: 'letmein' });
  try {
    const api = await fetch(app.base + '/api/tickets');
    assert.equal(api.status, 401);
    assert.equal((await fetch(app.base + '/api/ref')).status, 401);
    assert.equal((await fetch(app.base + '/api/tickets', { method: 'POST', body: '{}' })).status, 401);
    const page = await fetch(app.base + '/', { redirect: 'manual' });
    assert.equal(page.status, 302);
    assert.equal(page.headers.get('location'), '/login.html');
    assert.equal((await fetch(app.base + '/app.js', { redirect: 'manual' })).status, 302, 'app code is protected too');
    assert.equal((await fetch(app.base + '/login.html')).status, 200, 'login page is open');
    assert.equal((await fetch(app.base + '/health')).status, 200, 'health check is open');
  } finally { await app.close(); }
});

test('auth: wrong password is rejected, right password signs in', async () => {
  const app = await start({ password: 'letmein' });
  try {
    const wrong = await login(app.base, 'nope');
    assert.equal(wrong.status, 401);
    assert.equal(wrong.headers.get('set-cookie'), null);
    assert.equal((await login(app.base, undefined)).status, 401);
    assert.equal((await login(app.base, '')).status, 401);

    const ok = await login(app.base, 'letmein');
    assert.equal(ok.status, 200);
    const setCookie = ok.headers.get('set-cookie');
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);
    const cookie = cookieOf(ok);
    const r = await fetch(app.base + '/api/tickets', { headers: { cookie } });
    assert.equal(r.status, 200);
    assert.equal((await fetch(app.base + '/', { headers: { cookie } })).status, 200);
    const ref = await (await fetch(app.base + '/api/ref', { headers: { cookie } })).json();
    assert.equal(ref.authRequired, true);
    assert.equal((await fetch(app.base + '/api/tickets', { headers: { cookie: cookie.slice(0, -2) + 'xx' } })).status, 401, 'tampered cookie');
    assert.equal((await fetch(app.base + '/api/tickets', { headers: { cookie: 'tt_session=abc' } })).status, 401, 'forged cookie');
  } finally { await app.close(); }
});

test('auth: logging out clears the cookie', async () => {
  const app = await start({ password: 'letmein' });
  try {
    const res = await fetch(app.base + '/api/logout', { method: 'POST' });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('set-cookie'), /Max-Age=0/);
  } finally { await app.close(); }
});

test('auth: a cookie from one password does not work after the password changes', async () => {
  const a = await start({ password: 'first' });
  let cookie;
  try { cookie = cookieOf(await login(a.base, 'first')); } finally { await a.close(); }
  const b = await start({ password: 'second' });
  try {
    assert.equal((await fetch(b.base + '/api/tickets', { headers: { cookie } })).status, 401);
  } finally { await b.close(); }
});

test('auth: repeated wrong passwords are rate limited', async () => {
  const app = await start({ password: 'letmein' });
  try {
    for (let i = 0; i < 10; i++) assert.equal((await login(app.base, 'bad' + i)).status, 401);
    assert.equal((await login(app.base, 'bad')).status, 429);
    assert.equal((await login(app.base, 'letmein')).status, 429, 'even the right password waits');
  } finally { await app.close(); }
});

test('auth: a hosted app with no password configured refuses to serve', async () => {
  const app = await start({ password: '', requirePassword: true });
  try {
    assert.equal((await fetch(app.base + '/api/tickets')).status, 503);
    assert.equal((await fetch(app.base + '/')).status, 503);
    assert.equal((await fetch(app.base + '/health')).status, 200);
  } finally { await app.close(); }
});

test('auth: with no password set locally the app stays open for development', async () => {
  const app = await start({ password: '' });
  try {
    assert.equal((await fetch(app.base + '/api/tickets')).status, 200);
  } finally { await app.close(); }
});
