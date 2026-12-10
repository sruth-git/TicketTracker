# Application Context and Acceptance Criteria (MVP v2)

## Goal
A simple IT Ticket Tracker web app. Users raise tickets with a category, description and priority (P1-P4). The system assigns an SLA deadline automatically. Support staff see a queue sorted by time remaining before breach, with colour-coded at-risk and breached tickets. Every status or assignment change is logged with a timestamp and the person who made it.

This is a **quick MVP / prototype**. Simplicity beats completeness. Security and access control are explicitly out of scope.

## Decisions (confirmed)
| Topic | Decision |
|---|---|
| Runtime | Node.js (v24 installed), no build step |
| Dependencies | None required (built-in `http`, `fs`, `node:test`). Do not add a framework unless clearly needed |
| Storage | A single JSON file, `data/db.json`, created and seeded on first run |
| Ticket ID | `TKT-0001`, incrementing sequentially (`TKT-0002`, ...). Counter stored in the JSON file |
| Time zone | Store UTC ISO-8601. Display everything in **Asia/Singapore (UTC+8, no DST)**, labelled "SGT" |
| Security | One shared password (`APP_PASSWORD`) protects the whole app, with a sign-in page, a signed cookie and a log out button. No individual accounts or roles: everyone who signs in can do everything. A hosted app with no password set refuses to serve |
| Hosting | Vercel, with no database. The JSON file lives in `/tmp` there, so data resets when Vercel starts a new instance. This is accepted for a mock-up |
| Identity | An "Acting as" dropdown at the top of the page, listing seeded people. The selected name is recorded as the actor in audit events. This is for audit labelling only, not authentication |

## Ticket fields
- `id` (TKT-0001), `summary` (one-line, max 120 characters), `category`, `description` (detailed, multi-line, max 5000 characters), `priority`, `status`
- `createdAt`, `reporter` (name from "Acting as")
- `slaHours`, `dueAt` (createdAt + slaHours)
- `team`, `assignee` (both nullable, shown as "Unassigned")
- `resolvedAt`, `closedAt` (when applicable)
- `slaOutcome`: `"met"` or `"breached"`, set once at first resolution

## Categories
Hardware, Software, Network, Access, Other.
Summary, description, category and priority are required. The New Ticket form has two separate fields: a single-line "Summary" and a larger multi-line "Detailed description". Reject blank (whitespace-only) values and over-length values. Validate in both the browser and the server (HTTP 400 with a clear message).

## Priority and SLA
| Priority | Label | Target |
|---|---|---|
| P1 | Critical | 4 hours |
| P2 | High | 8 hours |
| P3 | Medium | 24 hours |
| P4 | Low | 72 hours (3 days) |

- Elapsed calendar time. The SLA clock starts at creation and ignores nights, weekends and holidays.
- Due date = creation time + target. Shown read-only. There is no date picker anywhere in the MVP.
- Breached = still unresolved after the due time, or resolved after the due time. Resolving exactly at the due time counts as met.
- The clock stops when the ticket first becomes Resolved. Closing does not change the outcome.

## Status workflow
Order: Open -> In Progress -> Resolved -> Closed.
- Forward only. Steps may be **skipped** (for example Open -> Resolved). Moving backwards, staying in the same status or using an unknown status is rejected with HTTP 400. No reopening.
- **Every transition requires a note**: a non-empty text explaining what has been done, or why the ticket has not been resolved (for example when moving to In Progress). The server rejects a status change with a missing or blank note (HTTP 400). The UI shows a required note box next to the status control.
- The note is stored on the status audit event and shown in the audit timeline.

## Queue (support view)
- By default shows active tickets (Open and In Progress; see the status filter below), sorted by smallest time remaining first. Overdue tickets come first, most overdue first. Ties: creation time, then ID.
- Columns: ID, summary, priority, category, status, team, assignee, due (SGT), live remaining/overdue time.
- The remaining time updates live in the browser every 30 seconds, with no page reload.
- Colour **plus a text label**, so it never relies on colour alone:
  - Green "On track": more than 25% of the SLA time remains.
  - Amber "At risk": 25% or less remains, before the due time.
  - Red "BREACHED": past the due time, still active.
  - Grey "Met SLA" or "Breached SLA": Resolved and Closed tickets show the final outcome, not a countdown.
- Filters: priority, category, status, team, assignee.
- **Search box** above the table: type text to show only tickets whose **summary** contains it (case-insensitive, partial match). It also matches the ticket ID (for example "0012"). The description is not searched. Search combines with the filters (all must match) and updates as you type. Provide a "Clear" control and a "No tickets match" empty state.
- The status filter includes "All", each of the four statuses, and "Active (Open + In Progress)". The queue defaults to Active. Choosing Resolved or Closed shows those tickets, sorted by most recently resolved or closed first.
- The same search and status filter work on the "My Tickets" view.
- **Sorting:** every column header (ID, summary, priority, status, team/person, due, SLA time left) is a button that sorts the table. Click once for ascending, again for descending. The active column shows an arrow and `aria-sort`, so it is clear and accessible. Default sort is SLA time left, ascending (overdue first), which is the required queue order. Any other sort breaks ties by SLA time left, then ID. Priority sorts P1 first. Status sorts in lifecycle order (Open, In Progress, Resolved, Closed). Unassigned teams sort last when ascending. Sorting keeps working together with search and filters.
- Sorting is done by the API (`sort` and `dir` query parameters) so it can be tested, and the chosen sort survives the 30-second live refresh.
- A "My tickets" view (tickets where reporter = the "Acting as" person) plus the create-ticket form. This is just a filter, not a security feature.

## Teams and people
- Seeded teams: Service Desk, Infrastructure, Applications, Identity & Access.
- Seeded people: at least two clearly fictional names per team, stored in `db.json` and loaded from the API (never hardcoded in the page).
- Team is a dropdown. Person is a dropdown filtered to the selected team. Changing team clears a person who doesn't belong to it.

## Audit trail
Append-only list stored in `db.json`. Each event has: ticket ID, event type, old value, new value, UTC timestamp, actor name, and (for `status_changed`) the required `note`.
Event types: `created`, `status_changed`, `team_changed`, `assignee_changed`.
Shown chronologically on the ticket detail page, with times in SGT.

## Screens (single page, simple)
1. Header with "Acting as" dropdown and tabs: Queue, My Tickets, New Ticket.
2. New Ticket form.
3. Queue table with filters and colour/label indicators.
4. Ticket detail panel: all fields, SLA info, status control (choose a later status and enter the required note), team/person dropdowns, audit timeline including notes.

## Visual design
`mockup.html` in this folder is the visual reference. Match its layout, colours and behaviour. Define the colours as CSS variables.
- Header: navy gradient (`#1b2559` to `#2a3680`) with white text. Page background `#f3f5fb`, white cards with a `#e1e5f0` border, text `#1c2340`, muted text `#66708f`. Accent indigo `#4f46e5` for tabs, buttons and focus rings.
- Summary tiles above the queue: Breached, At risk, On track, Active tickets.
- SLA: green `#15803d` on `#dcfce7`, amber `#b45309` on `#fef3c7`, red `#b91c1c` on `#fee2e2`, grey `#475569` on `#e8ecf3` for completed. Each queue row has a coloured left edge, a badge with an icon and a word, and a small progress bar of time left.
- Priority pills: P1 red `#dc2626`, P2 orange `#ea580c`, P3 blue `#2563eb`, P4 slate `#64748b`.
- Status pills: Open blue, In Progress violet, Resolved teal, Closed grey.
- Ticket detail: info cells, team/person/status controls, a required note box (marked with a red asterisk), and an audit timeline with coloured markers and highlighted notes.
- Text contrast meets WCAG AA. Visible keyboard focus. The table scrolls sideways and panels stack on narrow screens.

## Hosting
The app is meant to be hosted as a web app. Keep it host-friendly:
- Read `PORT` (default 3000), `HOST` (default `0.0.0.0`) and `DATA_FILE` (default `data/db.json`) from environment variables.
- Use relative URLs only (`/api/...`), no hardcoded `localhost`.
- Add a `GET /health` endpoint that returns 200.
- The README explains that the JSON file needs a persistent disk or volume in production, and that a single instance is required because the JSON file isn't shared between instances.

## Quality
- Works on a laptop and a phone-width screen.
- Form labels, keyboard-usable controls, visible error messages.
- Sensible empty states ("No tickets match").
- Writes to the JSON file are safe: write to a temp file then rename, and handle requests one at a time so concurrent writes can't corrupt it.
- A README with run, test and reset instructions (reset = delete `data/db.json`).

## Acceptance tests (automated, using `node:test`)
Time logic takes an injectable clock so no test needs to wait.
1. P1 due = created + 4h, P2 = +8h, P3 = +24h, P4 = +72h.
2. Missing, blank or over-length summary, description, category or priority is rejected (400).
3. IDs are sequential: TKT-0001, TKT-0002, ...
4. Queue order: overdue first (most overdue first), then least time remaining, with correct tie-breaking.
5. Indicator thresholds: green above 25%, amber at 25% or below, red past due. Resolved tickets show met or breached.
6. Resolution exactly at the due time is "met". One second later is "breached".
7. Forward transitions succeed, including skipping (Open -> Resolved). Backwards moves, same-status moves and unknown statuses are rejected. A transition with a missing or blank note is rejected, and a valid one stores the note in the audit event.
8. Assigning a person who isn't in the chosen team is rejected. Changing team clears the person.
9. Each change writes an audit event with the right actor, old/new values and UTC timestamp.
10. Data survives a server restart (tickets, assignments and audit log reload from JSON).
11. Singapore display: a UTC timestamp renders as UTC+8 with "SGT".
12. Search: a partial, mixed-case summary term returns only matching tickets. An ID term like "0002" matches TKT-0002. Text in the description alone does not match. Search combined with a status filter returns only tickets satisfying both. No matches returns an empty list.
13. Sorting: default order is SLA time left ascending. Sorting by priority, status, due date, ID and summary works in both directions, ties are broken by SLA time left then ID, and sorting combined with search and filters returns only matching tickets in the chosen order.
14. Hosting: the server reads `PORT`, `HOST` and `DATA_FILE` from environment variables, falls back to the defaults, and serves the page and API from the same origin.

## Out of scope for this MVP
Authentication, roles and permissions, manual SLA overrides and date pickers, priority changes after creation, reopening tickets, business-hours SLAs, email, attachments, a database server, an admin screen for teams and people.
