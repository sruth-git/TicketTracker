# IT Ticket Tracker (MVP)

A simple web app for raising IT tickets with a priority (P1 to P4). Each ticket gets an SLA deadline automatically, and support staff work from a queue sorted by time left before breach. Data is stored in one JSON file, with no database.

Access is protected by one shared password (`APP_PASSWORD`). There are no individual accounts: the "Acting as" dropdown only labels who made each change in the audit trail.

## Requirements
Node.js 20 or newer (built and tested on Node 24). No npm install is needed because there are no dependencies.

## Run

```powershell
$env:APP_PASSWORD = "choose-a-password"; node start.js
```

Open http://localhost:3000 and sign in with that password. If `APP_PASSWORD` is not set, a local run is open with no sign-in (handy for development), and the console says so. A hosted run (Vercel, or `NODE_ENV=production`) refuses to serve anything until `APP_PASSWORD` is set.

On the first run the app creates `data/db.json` with the teams, people and five demo tickets that show every indicator colour.

## Test

```powershell
node --test
```

## Reset

Delete the data file, then start again. A fresh file is created and re-seeded.

```powershell
npm run reset
```

## Settings (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | Port to listen on |
| `HOST` | `0.0.0.0` | Address to bind to |
| `DATA_FILE` | `data/db.json` (`/tmp/db.json` on Vercel) | Where the JSON file lives |
| `APP_PASSWORD` | none | The shared password. Required when hosted |
| `SESSION_SECRET` | the password | Optional extra secret for signing the sign-in cookie |

Example: `$env:PORT=8080; node start.js`

`GET /health` returns 200 for uptime checks (it needs no password).

## Password protection
- Everything except the sign-in page, its stylesheet and `/health` needs the password. API calls without it get 401, and page requests are sent to `/login.html`.
- Signing in sets a signed, HttpOnly cookie that lasts 7 days. Changing the password signs everyone out.
- After 10 wrong passwords from one address, sign-in is blocked for 15 minutes.
- This is a shared password for a mock-up, not per-user security. Anyone with the password can do everything.
- Use a long, unique password and send it only to people who need it.

## Hosting on Vercel (no database)
1. Put the project in a GitHub repository. The code contains no secrets: the password is only ever set in Vercel's environment variables, never in the repository.
2. In Vercel, import the repository. No build settings are needed.
3. Under Project Settings, then Environment Variables, add `APP_PASSWORD` (and optionally `SESSION_SECRET`). Redeploy.
4. Open the Vercel URL and sign in.

**Data on Vercel is temporary.** Vercel functions have no permanent disk, so the app keeps its JSON file in `/tmp`. Expect the tickets to reset to the demo data whenever Vercel starts a new instance (after a period of no use, after a deploy, or when it scales up). Two people can also briefly see different data if Vercel runs two instances. That is fine for a demo, and it is the price of having no database.

The page files in `public/` are served by Vercel directly, so someone without the password can load the empty page shell. They cannot see or change any tickets, because every data call needs the password.

## Hosting elsewhere
On a host that keeps a disk (Render, Railway, Fly), run `node start.js`, attach a persistent volume, and point `DATA_FILE` at it. Run a single instance only, because the JSON file isn't shared between instances.

## How it works
- SLA targets (elapsed time from creation): P1 4h, P2 8h, P3 24h, P4 72h. The due time is shown read-only.
- Breached means still open after the due time, or resolved after it. Resolving exactly at the due time counts as met. The clock stops the first time a ticket is Resolved, and closing never changes the result.
- Status moves forward only (Open, In Progress, Resolved, Closed). Steps can be skipped, and every change needs a note.
- Team and person are dropdowns. The person list shows only agents in the chosen team, and changing the team clears the person.
- Times are stored in UTC and shown in Singapore time (SGT).
- Search matches the summary and ticket ID. Click a column header to sort.

## API

| Method and path | Purpose |
|---|---|
| `GET /api/ref` | Teams, people, categories, priorities |
| `GET /api/tickets` | List. Query: `q`, `status` (active, all, open, in progress, resolved, closed), `priority`, `category`, `team`, `assignee`, `scope=mine&reporter=Name`, `sort` (id, summary, priority, status, team, due, rem), `dir` (asc, desc) |
| `POST /api/tickets` | Create. Body: `actor`, `summary`, `description`, `category`, `priority` |
| `GET /api/tickets/TKT-0001` | One ticket with its audit trail |
| `POST /api/tickets/TKT-0001/status` | Body: `actor`, `status`, `note` |
| `POST /api/tickets/TKT-0001/assign` | Body: `actor`, `team`, `assignee` |

## Files
- `start.js`: starts the server locally (`node start.js`)
- `lib/server.js`: HTTP handler, routes, password check, settings

`vercel.json` lists the build steps explicitly (`api/index.js` as the one function, `public/` as static files). This stops Vercel from guessing an entry file, which made an earlier deploy fail with "The default export must be a function or server". Keep any `server.js`, `app.js` or `index.js` out of the project root as well.
- `api/index.js` and `vercel.json`: Vercel entry point and routing
- `lib/sla.js`: SLA maths, SGT formatting, sorting
- `lib/tickets.js`: validation and ticket actions
- `lib/store.js`: JSON file storage (temp file then rename)
- `lib/seed.js`: demo tickets
- `public/`: the web page
- `test/`: automated tests
- `mockup.html`: the original design preview
