'use strict';

// Minimal MCP stdio server (JSON-RPC 2.0, one message per line).
// Read-only tools: nothing here mutates the catalogue or touches the network.

const engine = require('./engine');
const { validateEntry } = require('./validate');

const TOOLS = [
  {
    name: 'search_resources',
    description: 'Search the free-resources catalogue. Filters: query, category, noCard, noAccount, maxCatch, tag.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        category: { type: 'string' },
        noCard: { type: 'boolean' },
        noAccount: { type: 'boolean' },
        maxCatch: { type: 'number' },
        tag: { type: 'string' },
      },
    },
  },
  {
    name: 'get_resource',
    description: 'Get one catalogue entry by id, including its catch and catch score.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
    },
  },
  {
    name: 'list_categories',
    description: 'List catalogue categories with entry counts.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'stale_report',
    description: 'List entries whose limits were last checked more than N days ago.',
    inputSchema: {
      type: 'object',
      properties: { days: { type: 'number' } },
    },
  },
  {
    name: 'validate_entry',
    description: 'Validate a proposed catalogue entry without adding it. Returns problems and its catch score.',
    inputSchema: {
      type: 'object',
      properties: { entry: { type: 'object' } },
      required: ['entry'],
    },
  },
];

function callTool(name, args = {}, entries = engine.SEED) {
  switch (name) {
    case 'search_resources':
      return engine.search(entries, args);
    case 'get_resource': {
      const found = engine.getById(entries, args.id);
      if (!found) throw new Error(`no entry with id "${args.id}"`);
      return found;
    }
    case 'list_categories':
      return engine.categoryCounts(entries);
    case 'stale_report':
      return engine.stalenessReport(entries, { days: args.days });
    case 'validate_entry': {
      const problems = validateEntry(args.entry || {});
      return {
        valid: problems.length === 0,
        problems,
        catchScore: problems.length === 0 ? engine.catchScore(args.entry) : null,
      };
    }
    default:
      throw new Error(`unknown tool "${name}"`);
  }
}

function handleMessage(message, entries = engine.SEED) {
  if (!message || typeof message !== 'object') return null;
  const { id, method, params } = message;
  const reply = (result) => ({ jsonrpc: '2.0', id, result });
  const fail = (code, text) => ({ jsonrpc: '2.0', id, error: { code, message: text } });

  if (method === 'initialize') {
    return reply({
      protocolVersion: (params && params.protocolVersion) || '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: { name: 'rs-6', version: '1.0.0' },
    });
  }
  if (method === 'ping') return reply({});
  if (typeof method === 'string' && method.startsWith('notifications/')) return null;
  if (method === 'tools/list') return reply({ tools: TOOLS });
  if (method === 'tools/call') {
    try {
      const result = callTool(params && params.name, (params && params.arguments) || {}, entries);
      return reply({ content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] });
    } catch (error) {
      return reply({ content: [{ type: 'text', text: error.message }], isError: true });
    }
  }
  if (id === undefined) return null;
  return fail(-32601, `method not found: ${method}`);
}

function runStdio(entries = engine.SEED, input = process.stdin, output = process.stdout) {
  let buffer = '';
  input.setEncoding('utf8');
  input.on('data', (chunk) => {
    buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (!line) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        output.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } })}\n`);
        continue;
      }
      const response = handleMessage(message, entries);
      if (response) output.write(`${JSON.stringify(response)}\n`);
    }
  });
}

module.exports = { TOOLS, callTool, handleMessage, runStdio };
