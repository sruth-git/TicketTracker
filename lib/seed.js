'use strict';

const T = require('./tickets');

const H = 3600000;

// Demo tickets created relative to "now" so a fresh install shows every indicator colour.
function seedDemo(store, now) {
  const ago = (hours) => new Date(now.getTime() - hours * H);

  const t1 = T.create(store, {
    actor: 'Mei Chen',
    summary: 'VPN drops every 10 minutes',
    category: 'Network',
    priority: 'P1',
    description:
      'Since this morning the VPN disconnects roughly every 10 minutes on all Level 3 laptops. This affects the finance team and blocks month-end work.',
  }, ago(5)).ticket;
  T.assign(store, t1.id, { actor: 'Aroha Tan', team: 'Infrastructure', assignee: 'Wei Lim' }, ago(4.7));
  T.changeStatus(store, t1.id, {
    actor: 'Wei Lim',
    status: 'In Progress',
    note: 'Reproduced the drops, checking the gateway logs.',
  }, ago(4.5));

  T.create(store, {
    actor: 'Daniel Koh',
    summary: 'Cannot connect to VPN from home',
    category: 'Access',
    priority: 'P2',
    description: 'The VPN client says "authentication failed" when I try to connect from home. It worked yesterday.',
  }, ago(6.5));

  const t3 = T.create(store, {
    actor: 'Sara Lim',
    summary: 'VPN client install request',
    category: 'Software',
    priority: 'P3',
    description: 'Please install the VPN client on my new laptop (asset tag NB-2291).',
  }, ago(5)).ticket;
  T.assign(store, t3.id, { actor: 'Aroha Tan', team: 'Service Desk', assignee: 'Aroha Tan' }, ago(4.8));

  const t4 = T.create(store, {
    actor: 'Mei Chen',
    summary: 'New VPN token for contractor',
    category: 'Access',
    priority: 'P4',
    description: 'A contractor starting next week needs a VPN token. Manager approval attached to the request.',
  }, ago(3)).ticket;
  T.assign(store, t4.id, { actor: 'Priya Nair', team: 'Identity & Access', assignee: 'Priya Nair' }, ago(2.5));

  const t5 = T.create(store, {
    actor: 'Daniel Koh',
    summary: 'Replace faulty keyboard',
    category: 'Hardware',
    priority: 'P3',
    description: 'Several keys on my keyboard stopped working. A replacement from stock is fine.',
  }, ago(30)).ticket;
  T.assign(store, t5.id, { actor: 'Jun Ito', team: 'Service Desk', assignee: 'Jun Ito' }, ago(29));
  T.changeStatus(store, t5.id, {
    actor: 'Jun Ito',
    status: 'Resolved',
    note: 'Swapped in a new keyboard from stock and confirmed all keys work.',
  }, ago(26));
}

module.exports = { seedDemo };
