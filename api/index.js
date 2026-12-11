'use strict';

// Vercel entry point. Every /api/* request (and /health) is rewritten here by vercel.json.
// The handler is created once per warm instance and reuses the same JSON file in /tmp.
const { createHandler } = require('../lib/server');

let handler;

module.exports = (req, res) => {
  if (!handler) handler = createHandler();
  return handler(req, res);
};
