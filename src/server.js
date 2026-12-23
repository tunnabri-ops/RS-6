'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const engine = require('./engine');
const { validateEntry } = require('./validate');

const MAX_BODY_BYTES = 64 * 1024;

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(new Error('request body is not valid JSON'));
      }
    });
    req.on('error', reject);
  });
}

// Local web studio. Entries added through the API live in memory for the
// life of the process only; use the CLI `add` command to persist to a file.
function createServer(options = {}) {
  let entries = options.entries || engine.SEED;
  const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    try {
      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(indexHtml);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/entries') {
        const results = engine.search(entries, {
          query: url.searchParams.get('q') || '',
          category: url.searchParams.get('category') || '',
          noCard: url.searchParams.get('noCard') === '1',
          noAccount: url.searchParams.get('noAccount') === '1',
          maxCatch: url.searchParams.get('maxCatch'),
          tag: url.searchParams.get('tag') || '',
          sort: url.searchParams.get('sort') || 'catch',
        });
        sendJson(res, 200, { count: results.length, entries: results });
        return;
      }

      const entryMatch = url.pathname.match(/^\/api\/entries\/([a-z0-9-]+)$/);
      if (req.method === 'GET' && entryMatch) {
        const found = engine.getById(entries, entryMatch[1]);
        if (!found) return sendJson(res, 404, { error: `no entry with id "${entryMatch[1]}"` });
        return sendJson(res, 200, found);
      }

      if (req.method === 'GET' && url.pathname === '/api/categories') {
        return sendJson(res, 200, { categories: engine.categoryCounts(entries) });
      }

      if (req.method === 'GET' && url.pathname === '/api/stats') {
        return sendJson(res, 200, engine.stats(entries));
      }

      if (req.method === 'GET' && url.pathname === '/api/stale') {
        const days = Number(url.searchParams.get('days') || 90);
        if (!Number.isFinite(days) || days < 0) {
          return sendJson(res, 400, { error: '"days" must be a non-negative number' });
        }
        return sendJson(res, 200, engine.stalenessReport(entries, { days }));
      }

      if (req.method === 'GET' && url.pathname === '/api/export.md') {
        const body = engine.exportMarkdown(entries);
        res.writeHead(200, {
          'Content-Type': 'text/markdown; charset=utf-8',
          'Content-Disposition': 'attachment; filename="free-resources.md"',
        });
        return res.end(body);
      }

      if (req.method === 'GET' && url.pathname === '/api/export.json') {
        const body = engine.exportJSON(entries);
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': 'attachment; filename="free-resources.json"',
        });
        return res.end(body);
      }

      if (req.method === 'POST' && url.pathname === '/api/validate') {
        const body = await readJsonBody(req);
        const problems = validateEntry(body);
        return sendJson(res, problems.length ? 422 : 200, {
          valid: problems.length === 0,
          problems,
          catchScore: problems.length === 0 ? engine.catchScore(body) : null,
        });
      }

      if (req.method === 'POST' && url.pathname === '/api/entries') {
        const body = await readJsonBody(req);
        try {
          entries = engine.addEntry(entries, body);
        } catch (error) {
          return sendJson(res, 422, { valid: false, problems: error.problems || [error.message] });
        }
        const added = engine.getById(entries, body.id.trim());
        return sendJson(res, 201, { entry: added, note: 'kept in memory for this session only' });
      }

      return sendJson(res, 404, { error: 'not found' });
    } catch (error) {
      return sendJson(res, 400, { error: error.message });
    }
  });

  return server;
}

function serve(options = {}) {
  const port = options.port === undefined ? 4173 : options.port;
  const host = options.host || '127.0.0.1';
  const server = createServer(options);
  return new Promise((resolve) => {
    server.listen(port, host, () => resolve(server));
  });
}

module.exports = { createServer, serve };
