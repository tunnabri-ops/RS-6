'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync, spawnSync } = require('node:child_process');

const engine = require('../src/engine');
const { validateEntry, validateCatalogue, coerceCatalogue } = require('../src/validate');
const { createServer } = require('../src/server');
const mcp = require('../src/mcp');

const ROOT = path.join(__dirname, '..');
const BIN = path.join(ROOT, 'bin', 'rs6.js');

function validEntry(overrides = {}) {
  return {
    id: 'test-tool',
    name: 'Test Tool',
    url: 'https://example.com',
    category: 'dev-tools',
    free: 'A genuinely free hosted utility for small projects.',
    catch: 'Free plan caps usage and adds branding to shared pages.',
    cardRequired: false,
    accountRequired: true,
    tags: ['utility'],
    lastChecked: '2026-12-01',
    ...overrides,
  };
}

function runCli(args) {
  return execFileSync(process.execPath, [BIN, ...args], { encoding: 'utf8', cwd: ROOT });
}

test('seed catalogue has at least 40 entries and all validate', () => {
  assert.ok(engine.SEED.length >= 40, `only ${engine.SEED.length} seed entries`);
  const result = validateCatalogue(engine.SEED, { now: '2026-12-23T00:00:00Z' });
  assert.deepEqual(result, { valid: true, errors: [] });
});

test('seed ids, urls and names are unique', () => {
  for (const field of ['id', 'url', 'name']) {
    const values = engine.SEED.map((e) => e[field].toLowerCase());
    assert.equal(new Set(values).size, values.length, `duplicate ${field}`);
  }
});

test('every seed entry states a free tier and a catch', () => {
  for (const entry of engine.SEED) {
    assert.ok(entry.free.length >= 20, entry.id);
    assert.ok(entry.catch.length >= 20, entry.id);
    assert.equal(typeof entry.cardRequired, 'boolean', entry.id);
    assert.equal(typeof entry.accountRequired, 'boolean', entry.id);
  }
});

test('validator accepts a well-formed entry', () => {
  assert.deepEqual(validateEntry(validEntry()), []);
});

test('validator rejects missing fields and wrong types', () => {
  const problems = validateEntry({ id: 'x' });
  assert.ok(problems.some((p) => p.includes('"name"')));
  assert.ok(problems.some((p) => p.includes('"cardRequired"')));
  assert.ok(validateEntry(null).length > 0);
  assert.ok(validateEntry([1, 2]).length > 0);
});

test('validator rejects bad urls, ids, categories and dates', () => {
  assert.ok(validateEntry(validEntry({ url: 'not a url' })).some((p) => p.includes('valid URL')));
  assert.ok(validateEntry(validEntry({ url: 'ftp://example.com' })).some((p) => p.includes('http')));
  assert.ok(validateEntry(validEntry({ url: 'https://user:pass@example.com' }))
    .some((p) => p.includes('credentials')));
  assert.ok(validateEntry(validEntry({ id: 'Bad ID!' })).some((p) => p.includes('"id"')));
  assert.ok(validateEntry(validEntry({ category: 'nope' })).some((p) => p.includes('"category"')));
  assert.ok(validateEntry(validEntry({ lastChecked: '2026-02-31' })).some((p) => p.includes('lastChecked')));
  assert.ok(validateEntry(validEntry({ lastChecked: '2999-01-01' })).some((p) => p.includes('future')));
});

test('catalogue validation detects duplicates', () => {
  const result = validateCatalogue([validEntry(), validEntry({ name: 'Other Name' })]);
  assert.equal(result.valid, false);
  const problems = result.errors.flatMap((e) => e.problems).join(' ');
  assert.match(problems, /duplicate id/);
  assert.match(problems, /duplicate url/);
});

test('catch score rises with card, account and hard limits', () => {
  const open = validEntry({
    cardRequired: false, accountRequired: false,
    catch: 'Nothing much: the whole tool is open source and self-hostable forever.',
  });
  const fenced = validEntry({
    cardRequired: true, accountRequired: true,
    catch: 'Card charged after trial, quota caps, watermark, branding, projects pause and expire.',
  });
  assert.ok(engine.catchScore(open) < engine.catchScore(fenced));
  assert.equal(engine.catchLabel(engine.catchScore(open)), 'low');
  assert.equal(engine.catchLabel(engine.catchScore(fenced)), 'heavy');
  assert.ok(engine.catchScore(fenced) <= 10);
});

test('search matches words across name, free text, catch and tags', () => {
  const results = engine.search(engine.SEED, { query: 'postgres' });
  assert.ok(results.length >= 2);
  assert.ok(results.every((e) => JSON.stringify(e).toLowerCase().includes('postgres')));
  assert.equal(engine.search(engine.SEED, { query: 'zzzznope' }).length, 0);
});

test('filters combine: category, no-card, no-account, max-catch, tag', () => {
  const noCard = engine.search(engine.SEED, { noCard: true });
  assert.ok(noCard.every((e) => !e.cardRequired));
  assert.ok(noCard.length < engine.SEED.length);

  const noAccount = engine.search(engine.SEED, { noAccount: true });
  assert.ok(noAccount.length > 0 && noAccount.every((e) => !e.accountRequired));

  const hosting = engine.search(engine.SEED, { category: 'hosting', noCard: true });
  assert.ok(hosting.length > 0 && hosting.every((e) => e.category === 'hosting' && !e.cardRequired));

  const light = engine.search(engine.SEED, { maxCatch: 1 });
  assert.ok(light.every((e) => e.catchScore <= 1));

  const icons = engine.search(engine.SEED, { tag: 'icons' });
  assert.ok(icons.length >= 2 && icons.every((e) => e.tags.includes('icons')));
});

test('default sort is lightest catch first', () => {
  const results = engine.search(engine.SEED);
  for (let i = 1; i < results.length; i += 1) {
    assert.ok(results[i].catchScore >= results[i - 1].catchScore);
  }
});

test('addEntry appends a normalised copy and does not mutate the original', () => {
  const before = engine.SEED.length;
  const merged = engine.addEntry(engine.SEED, validEntry({ name: '  Test Tool  ', tags: ['Utility', 'utility'] }));
  assert.equal(engine.SEED.length, before);
  assert.equal(merged.length, before + 1);
  assert.equal(merged[merged.length - 1].name, 'Test Tool');
  assert.deepEqual(merged[merged.length - 1].tags, ['utility']);
});

test('addEntry rejects invalid and duplicate entries with problems', () => {
  assert.throws(
    () => engine.addEntry(engine.SEED, validEntry({ url: 'nope' })),
    (error) => Array.isArray(error.problems) && error.problems.length > 0,
  );
  const existing = engine.SEED[0];
  assert.throws(
    () => engine.addEntry(engine.SEED, validEntry({ id: existing.id, url: 'https://unique.example.com' })),
    /duplicate id/,
  );
});

test('staleness report flags old and undated entries only', () => {
  const entries = [
    validEntry({ id: 'fresh', lastChecked: '2026-12-20' }),
    validEntry({ id: 'old', name: 'Old', url: 'https://old.example.com', lastChecked: '2025-01-01' }),
    validEntry({ id: 'undated', name: 'Undated', url: 'https://undated.example.com', lastChecked: undefined }),
  ];
  const report = engine.stalenessReport(entries, { days: 90, now: '2026-12-23T00:00:00Z' });
  assert.deepEqual(report.stale.map((s) => s.id), ['old']);
  assert.ok(report.stale[0].ageDays > 90);
  assert.deepEqual(report.undated.map((s) => s.id), ['undated']);
});

test('markdown export groups by category and states every catch', () => {
  const md = engine.exportMarkdown(engine.SEED);
  assert.match(md, /^# Free resources, honest limits/);
  assert.match(md, /## hosting/);
  for (const entry of engine.SEED) {
    assert.ok(md.includes(entry.name), entry.id);
    assert.ok(md.includes(entry.catch), entry.id);
  }
  assert.match(md, /Catch score:/);
});

test('json export round-trips through the catalogue loader', () => {
  const parsed = JSON.parse(engine.exportJSON(engine.SEED));
  const entries = coerceCatalogue(parsed);
  assert.equal(entries.length, engine.SEED.length);
  assert.ok(entries.every((e) => typeof e.catchScore === 'number'));
});

test('stats counts are consistent with the catalogue', () => {
  const result = engine.stats(engine.SEED);
  assert.equal(result.total, engine.SEED.length);
  assert.equal(result.noCard + result.cardRequired, result.total);
  const labelTotal = Object.values(result.byCatchLabel).reduce((a, b) => a + b, 0);
  assert.equal(labelTotal, result.total);
  assert.equal(result.categories.reduce((sum, c) => sum + c.count, 0), result.total);
});

test('example files are valid and usable', () => {
  const custom = JSON.parse(fs.readFileSync(path.join(ROOT, 'examples/custom-entry.json'), 'utf8'));
  assert.deepEqual(validateEntry(custom), []);
  const mine = coerceCatalogue(
    JSON.parse(fs.readFileSync(path.join(ROOT, 'examples/my-catalogue.json'), 'utf8')),
  );
  assert.equal(validateCatalogue(mine, { now: '2026-12-23T00:00:00Z' }).valid, true);
  const report = engine.stalenessReport(mine, { days: 90, now: '2026-12-23T00:00:00Z' });
  assert.deepEqual(report.stale.map((s) => s.id), ['old-favourite']);
});

test('CLI list, search, show and categories work', () => {
  assert.match(runCli(['list', '--no-account']), /entries/);
  const search = JSON.parse(runCli(['search', 'postgres', '--json']));
  assert.ok(search.length >= 2);
  const shown = JSON.parse(runCli(['show', 'supabase', '--json']));
  assert.equal(shown.id, 'supabase');
  assert.match(runCli(['categories']), /hosting/);
});

test('CLI validate passes the seed and fails a broken file', () => {
  assert.match(runCli(['validate']), /OK:/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rs6-'));
  const broken = path.join(dir, 'broken.json');
  fs.writeFileSync(broken, JSON.stringify([{ id: 'x' }]));
  assert.throws(() => runCli(['validate', broken]), /Command failed/);
});

test('CLI add writes a merged catalogue; export and stale work', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rs6-'));
  const out = path.join(dir, 'merged.json');
  const added = runCli(['add', path.join(ROOT, 'examples/custom-entry.json'), '--out', out]);
  assert.match(added, /Added "Example Tool"/);
  const merged = coerceCatalogue(JSON.parse(fs.readFileSync(out, 'utf8')));
  assert.equal(merged.length, engine.SEED.length + 1);
  assert.match(runCli(['validate', out]), /OK:/);

  const md = runCli(['export', '--format', 'md']);
  assert.match(md, /Catch:/);
  // Stale entries make the CLI exit 1, so read stdout via spawnSync.
  const staleRun = spawnSync(process.execPath, [
    BIN, 'stale', '--days', '90', '--as-of', '2026-12-23', '--json',
    '--file', path.join(ROOT, 'examples/my-catalogue.json'),
  ], { encoding: 'utf8', cwd: ROOT });
  assert.equal(staleRun.status, 1);
  const stale = JSON.parse(staleRun.stdout);
  assert.deepEqual(stale.stale.map((s) => s.id), ['old-favourite']);
});

test('studio API serves entries, filters, validation and session adds', async () => {
  const server = createServer({ entries: [...engine.SEED] });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const home = await fetch(`${base}/`);
    assert.equal(home.status, 200);
    assert.match(await home.text(), /honest limits/);

    const all = await (await fetch(`${base}/api/entries?noAccount=1`)).json();
    assert.ok(all.count > 0 && all.entries.every((e) => !e.accountRequired));

    const one = await (await fetch(`${base}/api/entries/supabase`)).json();
    assert.equal(one.id, 'supabase');
    assert.equal((await fetch(`${base}/api/entries/nope`)).status, 404);

    const stats = await (await fetch(`${base}/api/stats`)).json();
    assert.equal(stats.total, engine.SEED.length);

    const bad = await fetch(`${base}/api/validate`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'x' }),
    });
    assert.equal(bad.status, 422);

    const added = await fetch(`${base}/api/entries`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validEntry()),
    });
    assert.equal(added.status, 201);
    const after = await (await fetch(`${base}/api/entries/test-tool`)).json();
    assert.equal(after.name, 'Test Tool');

    const duplicate = await fetch(`${base}/api/entries`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validEntry()),
    });
    assert.equal(duplicate.status, 422);
  } finally {
    server.close();
  }
});

test('MCP handler lists tools and answers read-only calls', () => {
  const init = mcp.handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  assert.equal(init.result.serverInfo.name, 'rs-6');
  const list = mcp.handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.ok(list.result.tools.length >= 5);
  const call = mcp.handleMessage({
    jsonrpc: '2.0', id: 3, method: 'tools/call',
    params: { name: 'search_resources', arguments: { category: 'ai', noCard: true } },
  });
  const results = JSON.parse(call.result.content[0].text);
  assert.ok(results.length > 0 && results.every((e) => e.category === 'ai' && !e.cardRequired));
  const bad = mcp.handleMessage({
    jsonrpc: '2.0', id: 4, method: 'tools/call',
    params: { name: 'get_resource', arguments: { id: 'nope' } },
  });
  assert.equal(bad.result.isError, true);
  assert.equal(mcp.handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
});

test('MCP stdio server answers over a pipe', async () => {
  const child = spawn(process.execPath, [BIN, 'mcp'], { cwd: ROOT });
  let output = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })}\n`);
  child.stdin.end();
  await new Promise((resolve, reject) => {
    child.on('close', resolve);
    child.on('error', reject);
    setTimeout(() => { child.kill(); reject(new Error('mcp timed out')); }, 5000);
  });
  const response = JSON.parse(output.trim().split('\n')[0]);
  assert.ok(response.result.tools.some((t) => t.name === 'search_resources'));
});
