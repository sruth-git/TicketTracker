'use strict';

const fs = require('fs');
const path = require('path');

const TEAMS = ['Service Desk', 'Infrastructure', 'Applications', 'Identity & Access'];

// Clearly fictional seed people. Agents belong to a team; requesters ("user") do not.
const PEOPLE = [
  { name: 'Aroha Tan', role: 'agent', team: 'Service Desk' },
  { name: 'Jun Ito', role: 'agent', team: 'Service Desk' },
  { name: 'Wei Lim', role: 'agent', team: 'Infrastructure' },
  { name: 'Sam Ortiz', role: 'agent', team: 'Infrastructure' },
  { name: 'Nina Patel', role: 'agent', team: 'Applications' },
  { name: 'Leo Fischer', role: 'agent', team: 'Applications' },
  { name: 'Priya Nair', role: 'agent', team: 'Identity & Access' },
  { name: 'Omar Haddad', role: 'agent', team: 'Identity & Access' },
  { name: 'Mei Chen', role: 'user', team: null },
  { name: 'Daniel Koh', role: 'user', team: null },
  { name: 'Sara Lim', role: 'user', team: null },
].map((p) => ({ ...p, active: true }));

function baseData() {
  return {
    counter: 0,
    teams: TEAMS.slice(),
    people: PEOPLE.map((p) => ({ ...p })),
    tickets: [],
    audit: [],
  };
}

// The whole database is one JSON file. Writes go to a temp file first, then
// replace the real file, so a crash can't leave a half-written database.
// All mutations are synchronous, so requests are handled one at a time.
function createStore(file) {
  let db;
  let isNew = false;

  function save() {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
    fs.renameSync(tmp, file);
  }

  if (fs.existsSync(file)) {
    db = JSON.parse(fs.readFileSync(file, 'utf8'));
  } else {
    db = baseData();
    isNew = true;
    save();
  }
  return { db, save, isNew, file };
}

module.exports = { createStore };
