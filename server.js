'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createStore } = require('./lib/store');
const T = require('./lib/tickets');
const { seedDemo } = require('./lib/seed');

// Hosting: everything is configured through environment variables.
//   PORT, HOST, DATA_FILE   where to listen and where the JSON file lives
//   APP_PASSWORD            the shared password (required when hosted)
//   SESSION_SECRET          optional extra secret for signing the sign-in cookie
function getConfig(env = process.env) {
  const port = env.PORT !== undefined && env.PORT !== '' ? Number(env.PORT) : 3000;
  return {
    port,
    host: env.HOST || '0.0.0.0',
    // Vercel only lets functions write to /tmp, and that data is temporary.
    dataFile: env.DATA_FILE || (env.VERCEL ? '/tmp/db.json' : path.join(__dirname, 'data', 'db.json')),
    password: env.APP_PASSWORD || '',
    sessionSecret: env.SESSION_SECRET || '',
  };
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const COOKIE = 'tt_session';
const WEEK = 7 * 24 * 3600;
const MAX_ATTEMPTS = 10;
const WINDOW_MS = 15 * 60 * 1000;

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const passwordMatches = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));
// The cookie value is a keyed hash of a fixed string, so no session store is needed.
// Changing the password (or SESSION_SECRET) signs everyone out.
const tokenFor = (password, secret) =>
  crypto.createHmac('sha256', secret || password).update('it-ticket-tracker-session').digest('hex');

function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  });
  return out;
}

function sendJson(res, status, body, headers) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...(headers || {}),
  });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    // Some hosts (for example Vercel) have already parsed the body.
    if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return resolve(req.body);
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 100000) {
        reject(new T.HttpError(413, 'Request is too large.'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (e) {
        reject(new T.HttpError(400, 'Request body must be valid JSON.'));
      }
    });
    req.on('error', reject);
  });
}

// Returns a plain (req, res) handler. Used by the local server and by the Vercel function.
function createHandler(opts = {}) {
  const cfg = getConfig();
  const clock = opts.clock || (() => new Date());
  const password = opts.password !== undefined ? opts.password : cfg.password;
  const secret = opts.sessionSecret !== undefined ? opts.sessionSecret : cfg.sessionSecret;
  const hosted = !!(process.env.VERCEL || process.env.NODE_ENV === 'production');
  const requirePassword = opts.requirePassword !== undefined ? opts.requirePassword : hosted;
  // A hosted app with no password configured refuses to serve anything.
  const locked = !password && requirePassword;
  const expected = password ? tokenFor(password, secret) : '';

  const store = createStore(opts.dataFile || cfg.dataFile);
  if (store.isNew && opts.seedDemo !== false) seedDemo(store, clock());
  const pubDir = path.join(__dirname, 'public');
  const attempts = new Map();

  function isAuthed(req) {
    if (!password) return true;
    const got = parseCookies(req.headers.cookie)[COOKIE];
    return typeof got === 'string' && got.length === expected.length &&
      crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected));
  }

  function cookieHeader(req, value, maxAge) {
    const secure = String(req.headers['x-forwarded-proto'] || '').split(',')[0] === 'https' || req.socket.encrypted;
    return `${COOKIE}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
  }

  async function login(req, res) {
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    const now = Date.now();
    let rec = attempts.get(ip);
    if (!rec || rec.resetAt < now) rec = { count: 0, resetAt: now + WINDOW_MS };
    if (rec.count >= MAX_ATTEMPTS) {
      attempts.set(ip, rec);
      return sendJson(res, 429, { error: 'Too many attempts. Wait 15 minutes and try again.' });
    }
    const body = await readBody(req);
    if (typeof body.password !== 'string' || !passwordMatches(body.password, password)) {
      rec.count += 1;
      attempts.set(ip, rec);
      return sendJson(res, 401, { error: 'Incorrect password.' });
    }
    attempts.delete(ip);
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': cookieHeader(req, expected, WEEK) });
  }

  async function handleApi(req, res, url) {
    const p = url.pathname;
    const m = req.method;
    const now = clock();

    if (m === 'GET' && p === '/api/ref') {
      return sendJson(res, 200, { ...T.reference(store), authRequired: !!password });
    }
    if (m === 'GET' && p === '/api/tickets') {
      return sendJson(res, 200, T.list(store, Object.fromEntries(url.searchParams), now));
    }
    if (m === 'POST' && p === '/api/tickets') {
      return sendJson(res, 201, T.create(store, await readBody(req), now));
    }
    let r = p.match(/^\/api\/tickets\/(TKT-\d+)$/);
    if (r && m === 'GET') return sendJson(res, 200, T.get(store, r[1], now));
    r = p.match(/^\/api\/tickets\/(TKT-\d+)\/(status|assign)$/);
    if (r && m === 'POST') {
      const body = await readBody(req);
      const out = r[2] === 'status' ? T.changeStatus(store, r[1], body, now) : T.assign(store, r[1], body, now);
      return sendJson(res, 200, out);
    }
    throw new T.HttpError(404, 'Not found.');
  }

  function serveStatic(req, res, url) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405);
      return res.end();
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/') rel = '/index.html';
    const file = path.normalize(path.join(pubDir, rel));
    if (!file.startsWith(pubDir + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(file).pipe(res);
  }

  const handler = async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const p = url.pathname;
      if (p === '/health') return sendJson(res, 200, { status: 'ok' });
      if (locked) {
        return sendJson(res, 503, { error: 'The server is not set up yet. Set the APP_PASSWORD environment variable.' });
      }
      if (req.method === 'POST' && p === '/api/login') {
        if (!password) return sendJson(res, 200, { ok: true });
        return await login(req, res);
      }
      if (req.method === 'POST' && p === '/api/logout') {
        return sendJson(res, 200, { ok: true }, { 'Set-Cookie': cookieHeader(req, '', 0) });
      }
      const open = p === '/login.html' || p === '/style.css' || p === '/favicon.ico';
      if (!open && !isAuthed(req)) {
        if (p.startsWith('/api/')) return sendJson(res, 401, { error: 'Sign in required.' });
        res.writeHead(302, { Location: '/login.html', 'Cache-Control': 'no-store' });
        return res.end();
      }
      if (p.startsWith('/api/')) return await handleApi(req, res, url);
      return serveStatic(req, res, url);
    } catch (err) {
      if (err instanceof T.HttpError) return sendJson(res, err.status, { error: err.message });
      console.error(err);
      return sendJson(res, 500, { error: 'Something went wrong on the server.' });
    }
  };
  handler.store = store;
  return handler;
}

function createApp(opts = {}) {
  const handler = createHandler(opts);
  const server = http.createServer(handler);
  server.store = handler.store;
  return server;
}

module.exports = { createApp, createHandler, getConfig };

if (require.main === module) {
  const cfg = getConfig();
  const server = createApp({ dataFile: cfg.dataFile });
  server.listen(cfg.port, cfg.host, () => {
    console.log(`IT Ticket Tracker running on http://localhost:${server.address().port}`);
    console.log(`Data file: ${cfg.dataFile}`);
    console.log(cfg.password ? 'Password protection: ON' : 'Password protection: OFF (set APP_PASSWORD to turn it on)');
  });
}
