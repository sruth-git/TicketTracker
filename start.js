'use strict';

// Local / own-server entry point: node start.js
// (On Vercel the app runs through api/index.js instead.)
const { createApp, getConfig } = require('./lib/server');

const cfg = getConfig();
const server = createApp({ dataFile: cfg.dataFile });
server.listen(cfg.port, cfg.host, () => {
  console.log(`IT Ticket Tracker running on http://localhost:${server.address().port}`);
  console.log(`Data file: ${cfg.dataFile}`);
  console.log(cfg.password ? 'Password protection: ON' : 'Password protection: OFF (set APP_PASSWORD to turn it on)');
});
