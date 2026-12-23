'use strict';

const engine = require('./engine');
const validate = require('./validate');
const { CATEGORIES } = require('./catalogue');
const { createServer, serve } = require('./server');
const mcp = require('./mcp');

module.exports = {
  ...engine,
  ...validate,
  CATEGORIES,
  createServer,
  serve,
  mcp,
};
