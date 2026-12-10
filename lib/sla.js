'use strict';

const SLA_HOURS = { P1: 4, P2: 8, P3: 24, P4: 72 };
const PRIORITY_LABELS = { P1: 'Critical', P2: 'High', P3: 'Medium', P4: 'Low' };
const STATUSES = ['Open', 'In Progress', 'Resolved', 'Closed'];
const SORT_KEYS = ['id', 'summary', 'priority', 'status', 'team', 'due', 'rem'];
const HOUR = 3600000;

function computeDue(createdAtISO, priority) {
  return new Date(new Date(createdAtISO).getTime() + SLA_HOURS[priority] * HOUR).toISOString();
}

function isActive(t) {
  return t.status === 'Open' || t.status === 'In Progress';
}

// Equality at the deadline counts as on time.
function outcomeAt(dueAtISO, resolvedAtISO) {
  return new Date(resolvedAtISO).getTime() <= new Date(dueAtISO).getTime() ? 'met' : 'breached';
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const sgtFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Singapore',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function formatSGT(iso) {
  if (!iso) return '';
  const p = {};
  for (const part of sgtFormat.formatToParts(new Date(iso))) p[part.type] = part.value;
  return `${p.day} ${MONTHS[Number(p.month) - 1]} ${p.year}, ${p.hour}:${p.minute} SGT`;
}

function formatDuration(ms) {
  const totalMin = Math.floor(Math.abs(ms) / 60000);
  const d = Math.floor(totalMin / 1440);
  const h = Math.floor((totalMin % 1440) / 60);
  const m = totalMin % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

// state: ok | warn | bad (active tickets), met | late (completed tickets)
function slaInfo(t, now) {
  if (!isActive(t)) {
    const met = t.slaOutcome === 'met';
    return {
      state: met ? 'met' : 'late',
      label: met ? 'Met SLA' : 'Breached SLA',
      text: 'Resolved ' + formatSGT(t.resolvedAt),
      remainingMs: null,
      pctLeft: null,
    };
  }
  const total = t.slaHours * HOUR;
  const rem = new Date(t.dueAt).getTime() - now.getTime();
  if (rem < 0) {
    return { state: 'bad', label: 'BREACHED', text: formatDuration(rem) + ' overdue', remainingMs: rem, pctLeft: 0 };
  }
  const state = rem * 4 <= total ? 'warn' : 'ok';
  return {
    state,
    label: state === 'warn' ? 'At risk' : 'On track',
    text: formatDuration(rem) + ' left',
    remainingMs: rem,
    pctLeft: Math.max(0, Math.min(100, Math.round((rem / total) * 100))),
  };
}

// Sort key for the "time left" column. Overdue tickets are negative (most overdue first).
// Completed tickets always sit after active ones, most recently finished first.
function remKey(t, now) {
  if (isActive(t)) return new Date(t.dueAt).getTime() - now.getTime();
  return 1e15 - new Date(t.closedAt || t.resolvedAt).getTime();
}

const idNum = (t) => parseInt(t.id.slice(4), 10);
const KEYS = {
  id: (t) => idNum(t),
  summary: (t) => t.summary.toLowerCase(),
  priority: (t) => Number(t.priority.slice(1)),
  status: (t) => STATUSES.indexOf(t.status),
  team: (t) => (t.team ? `${t.team}|${t.assignee || ''}`.toLowerCase() : '￿'),
  due: (t) => t.dueAt,
  rem: (t, now) => remKey(t, now),
};

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// dir: 1 ascending, -1 descending. Ties: time left, creation time, then ID.
function sortTickets(list, sort, dir, now) {
  const key = KEYS[sort];
  return list.slice().sort((x, y) => {
    let c = cmp(key(x, now), key(y, now)) * dir;
    if (c) return c;
    c = cmp(remKey(x, now), remKey(y, now));
    if (c) return c;
    c = cmp(x.createdAt, y.createdAt);
    if (c) return c;
    return idNum(x) - idNum(y);
  });
}

module.exports = {
  SLA_HOURS,
  PRIORITY_LABELS,
  STATUSES,
  SORT_KEYS,
  computeDue,
  isActive,
  outcomeAt,
  formatSGT,
  formatDuration,
  slaInfo,
  remKey,
  sortTickets,
};
