# Build Prompt: IT Ticket Tracker MVP (v2)

Build a simple, locally runnable web app called **IT Ticket Tracker**. `CONTEXT.v2.md` is the source of truth for requirements, decisions and acceptance tests. Read it fully before writing any code.

## Role
Act as a pragmatic full-stack developer. This is a quick MVP, so prefer the smallest solution that meets the spec. Do not add frameworks, auth, build tooling or features that are not in the context.

## Constraints
- Node.js only (v24 is installed). Zero npm dependencies unless you can justify one in a single sentence.
- Data lives in one JSON file, `data/db.json`, created and seeded on first run.
- Frontend: plain HTML, CSS and JavaScript served by the same Node process. No build step.
- One command to start (`node start.js`) and one to test (`node --test`).
- It will be hosted as a web app: read `PORT`, `HOST` and `DATA_FILE` from the environment, use relative URLs, and add `GET /health`. See "Hosting" in the context.
- Visual design: follow `mockup.html` (layout, palette, summary tiles, badges, pills, detail page). Reuse its CSS variables and styles in `public/`. See "Visual design" in the context.
- Security is limited to one shared password (`APP_PASSWORD`) for the whole app. No individual accounts, roles or permission checks. The "Acting as" dropdown only labels audit events.
- Hosted on Vercel without a database: provide `api/index.js` and `vercel.json`, and keep the JSON file in `/tmp` there.

## Approach
1. Briefly state the file layout and any assumptions. Do not ask questions. Use the defaults in the context.
2. Build in this order, checking each step works before moving on:
   1. `lib/sla.js`: pure functions for due date, remaining time, indicator state, queue sorting and SGT formatting. Take the current time as a parameter so tests can control it.
   2. `lib/store.js`: load, save (temp file then rename), seed, ID counter and audit append.
   3. `lib/server.js` (with `start.js` to run it): REST endpoints for reference data (teams and people), tickets (list, create, get), status change, assignment change and audit. Validate input and return clear 400 errors.
   4. `public/`: single page with the "Acting as" dropdown, New Ticket form, Queue with filters, a search box (summary and ticket ID) and live countdown, My Tickets, and the ticket detail panel with audit timeline.
   5. `test/`: automated tests for every acceptance test in the context.
   6. `README.md`: run, test and reset instructions.
3. Run the tests and the app. Report the real results. Never claim something passed unless you ran it.
4. Start the server and check the main flow in a browser: create a ticket, see it in the queue, assign it, move it through the statuses and check the audit timeline.

## Non-negotiable behaviour
- Ticket IDs are `TKT-0001`, `TKT-0002`, ... Sequential and never reused.
- SLA: P1=4h, P2=8h, P3=24h, P4=72h, as elapsed time from creation.
- The queue sorts overdue first, then by least time remaining.
- Indicators always combine colour with a text label: On track, At risk (25% or less remaining), BREACHED. Completed tickets show "Met SLA" or "Breached SLA".
- Status moves forward only (Open -> In Progress -> Resolved -> Closed). Skipping steps is allowed (for example Open -> Resolved). The server rejects backwards or same-status moves.
- Every status change requires a non-blank note (what was done, or why it is not resolved). The server rejects it otherwise, and the note is saved on the audit event and shown in the timeline.
- Team and person are dropdowns. The person list is filtered by team and loaded from the JSON data.
- Every create, status change and assignment change writes an audit event (actor, old/new value, UTC time, plus the note for status changes).
- Store UTC. Display Asia/Singapore time labelled "SGT".
- Server-side validation of required fields: summary (short), description (detailed), category and priority. They are separate fields on the form and in the data.
- Sorting: clickable column headers (ascending, then descending) with an arrow and `aria-sort`. The default is SLA time left ascending. The API accepts `sort` and `dir` parameters and it works together with search and filters.
- Search: a text box matching ticket summary and ID (case-insensitive, partial), combined with a status filter and the other filters. Search/filtering is done by the API (query parameters) so it can be tested.

## Finish with
- A list of what is implemented and anything incomplete.
- The exact commands to run and test the app.
- The actual test output summary.
