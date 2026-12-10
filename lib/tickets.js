'use strict';

const S = require('./sla');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const bad = (m) => new HttpError(400, m);

const CATEGORIES = ['Hardware', 'Software', 'Network', 'Access', 'Other'];
const MAX = { summary: 120, description: 5000, note: 1000 };
const clean = (v) => (typeof v === 'string' ? v.trim() : '');

function actorOf(db, name) {
  const p = db.people.find((x) => x.active && x.name === name);
  if (!p) throw bad('Unknown user. Pick a name in "Acting as".');
  return p;
}

function findTicket(db, id) {
  const t = db.tickets.find((x) => x.id === id);
  if (!t) throw new HttpError(404, 'Ticket not found.');
  return t;
}

// The audit list is append-only: the app only ever pushes onto it.
function addAudit(db, ticket, type, oldValue, newValue, actor, now, note) {
  const e = {
    seq: db.audit.length + 1,
    ticketId: ticket.id,
    type,
    oldValue,
    newValue,
    at: now.toISOString(),
    actor: actor.name,
  };
  if (note !== undefined) e.note = note;
  db.audit.push(e);
}

function decorate(t, now) {
  return {
    ...t,
    sla: S.slaInfo(t, now),
    display: {
      created: S.formatSGT(t.createdAt),
      due: S.formatSGT(t.dueAt),
      resolved: S.formatSGT(t.resolvedAt),
      closed: S.formatSGT(t.closedAt),
    },
  };
}

function describeEvent(e, t) {
  const un = (v) => v || 'Unassigned';
  switch (e.type) {
    case 'created':
      return `Ticket created (${t.priority}, due ${S.formatSGT(t.dueAt)})`;
    case 'status_changed':
      return `Status: ${e.oldValue} to ${e.newValue}`;
    case 'team_changed':
      return `Team: ${un(e.oldValue)} to ${un(e.newValue)}`;
    case 'assignee_changed':
      return `Person: ${un(e.oldValue)} to ${un(e.newValue)}`;
    default:
      return e.type;
  }
}

function detail(store, t, now) {
  const audit = store.db.audit
    .filter((e) => e.ticketId === t.id)
    .sort((a, b) => a.seq - b.seq)
    .map((e) => ({ ...e, atDisplay: S.formatSGT(e.at), text: describeEvent(e, t) }));
  return { ticket: decorate(t, now), audit };
}

function create(store, input, now) {
  const db = store.db;
  input = input || {};
  const actor = actorOf(db, input.actor);
  const summary = clean(input.summary);
  const description = clean(input.description);
  const category = clean(input.category);
  const priority = clean(input.priority);
  const errs = [];
  if (!summary) errs.push('Summary is required.');
  else if (summary.length > MAX.summary) errs.push(`Summary must be ${MAX.summary} characters or fewer.`);
  if (!description) errs.push('Description is required.');
  else if (description.length > MAX.description) errs.push(`Description must be ${MAX.description} characters or fewer.`);
  if (!category) errs.push('Category is required.');
  else if (!CATEGORIES.includes(category)) errs.push(`Category must be one of: ${CATEGORIES.join(', ')}.`);
  if (!priority) errs.push('Priority is required.');
  else if (!Object.hasOwn(S.SLA_HOURS, priority)) errs.push('Priority must be P1, P2, P3 or P4.');
  if (errs.length) throw bad(errs.join(' '));

  db.counter += 1;
  const createdAt = now.toISOString();
  const t = {
    id: 'TKT-' + String(db.counter).padStart(4, '0'),
    summary,
    description,
    category,
    priority,
    status: 'Open',
    createdAt,
    reporter: actor.name,
    slaHours: S.SLA_HOURS[priority],
    dueAt: S.computeDue(createdAt, priority),
    team: null,
    assignee: null,
    resolvedAt: null,
    closedAt: null,
    slaOutcome: null,
  };
  db.tickets.push(t);
  addAudit(db, t, 'created', null, 'Open', actor, now);
  store.save();
  return detail(store, t, now);
}

function changeStatus(store, id, input, now) {
  const db = store.db;
  input = input || {};
  const actor = actorOf(db, input.actor);
  const t = findTicket(db, id);
  const next = clean(input.status);
  const note = clean(input.note);
  const from = S.STATUSES.indexOf(t.status);
  const to = S.STATUSES.indexOf(next);
  if (to === -1) throw bad('Unknown status. Use Open, In Progress, Resolved or Closed.');
  if (to === from) throw bad(`The ticket is already ${t.status}.`);
  if (to < from) throw bad(`Status can only move forward. ${t.status} cannot go back to ${next}.`);
  if (!note) throw bad('A note is required: say what was done, or why the ticket is not resolved.');
  if (note.length > MAX.note) throw bad(`Note must be ${MAX.note} characters or fewer.`);

  const old = t.status;
  t.status = next;
  // The SLA clock stops the first time a ticket reaches Resolved (or Closed directly).
  if (to >= 2 && !t.resolvedAt) {
    t.resolvedAt = now.toISOString();
    t.slaOutcome = S.outcomeAt(t.dueAt, t.resolvedAt);
  }
  if (next === 'Closed') t.closedAt = now.toISOString();
  addAudit(db, t, 'status_changed', old, next, actor, now, note);
  store.save();
  return detail(store, t, now);
}

function assign(store, id, input, now) {
  const db = store.db;
  input = input || {};
  const actor = actorOf(db, input.actor);
  const t = findTicket(db, id);
  const norm = (v) => (v === undefined ? undefined : clean(v) || null);
  const newTeam = norm(input.team) === undefined ? t.team : norm(input.team);
  let newPerson = norm(input.assignee);
  if (newPerson === undefined) newPerson = newTeam === t.team ? t.assignee : null;

  if (newTeam && !db.teams.includes(newTeam)) throw bad('Unknown team.');
  if (newPerson) {
    if (!newTeam) throw bad('Choose a team before choosing a person.');
    const p = db.people.find((x) => x.active && x.role === 'agent' && x.name === newPerson);
    if (!p) throw bad('Unknown person.');
    if (p.team !== newTeam) throw bad(`${p.name} is not in ${newTeam}.`);
  }
  if (newTeam === t.team && newPerson === t.assignee) throw bad('Nothing to change.');

  if (newTeam !== t.team) {
    addAudit(db, t, 'team_changed', t.team, newTeam, actor, now);
    t.team = newTeam;
  }
  if (newPerson !== t.assignee) {
    addAudit(db, t, 'assignee_changed', t.assignee, newPerson, actor, now);
    t.assignee = newPerson;
  }
  store.save();
  return detail(store, t, now);
}

function list(store, q, now) {
  const db = store.db;
  q = q || {};
  const status = String(q.status || 'active').toLowerCase();
  const validStatus = ['active', 'all', ...S.STATUSES.map((s) => s.toLowerCase())];
  if (!validStatus.includes(status)) throw bad('Unknown status filter.');
  const sort = q.sort || 'rem';
  if (!S.SORT_KEYS.includes(sort)) throw bad(`Unknown sort. Use one of: ${S.SORT_KEYS.join(', ')}.`);
  if (q.dir && q.dir !== 'asc' && q.dir !== 'desc') throw bad('dir must be asc or desc.');
  const dir = q.dir === 'desc' ? -1 : 1;
  if (q.scope === 'mine' && !q.reporter) throw bad('reporter is required when scope is mine.');
  const term = String(q.q || '').trim().toLowerCase();

  const items = db.tickets.filter((t) => {
    if (status === 'active' && !S.isActive(t)) return false;
    if (status !== 'active' && status !== 'all' && t.status.toLowerCase() !== status) return false;
    if (q.scope === 'mine' && t.reporter !== q.reporter) return false;
    if (q.priority && t.priority !== q.priority) return false;
    if (q.category && t.category !== q.category) return false;
    if (q.team && t.team !== q.team) return false;
    if (q.assignee && t.assignee !== q.assignee) return false;
    if (term && !(t.summary.toLowerCase().includes(term) || t.id.toLowerCase().includes(term))) return false;
    return true;
  });

  const stats = { breached: 0, atRisk: 0, onTrack: 0, active: 0 };
  for (const t of db.tickets) {
    if (!S.isActive(t)) continue;
    stats.active += 1;
    const s = S.slaInfo(t, now).state;
    if (s === 'bad') stats.breached += 1;
    else if (s === 'warn') stats.atRisk += 1;
    else stats.onTrack += 1;
  }

  const sorted = S.sortTickets(items, sort, dir, now);
  return { tickets: sorted.map((t) => decorate(t, now)), stats, total: sorted.length, now: now.toISOString() };
}

function get(store, id, now) {
  return detail(store, findTicket(store.db, id), now);
}

function reference(store) {
  return {
    teams: store.db.teams,
    people: store.db.people.filter((p) => p.active).map((p) => ({ name: p.name, role: p.role, team: p.team })),
    categories: CATEGORIES,
    priorities: Object.keys(S.SLA_HOURS).map((code) => ({
      code,
      label: S.PRIORITY_LABELS[code],
      hours: S.SLA_HOURS[code],
    })),
    statuses: S.STATUSES,
  };
}

module.exports = { HttpError, CATEGORIES, create, changeStatus, assign, list, get, reference };
