#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const engine = require('../src/engine');
const { validateCatalogue, coerceCatalogue } = require('../src/validate');
const { serve } = require('../src/server');
const { runStdio } = require('../src/mcp');

const HELP = `rs6 - free resources, honest limits

Usage:
  rs6 list [--category X] [--no-card] [--no-account] [--max-catch N]
           [--tag T] [--sort catch|name|category] [--json] [--file catalogue.json]
  rs6 search <words...> [--no-card] [--no-account] [--json]
  rs6 show <id> [--json]
  rs6 categories
  rs6 stats [--json]
  rs6 validate [file.json]        Validate a catalogue/entry file (default: seed)
  rs6 add <entry.json> [--out merged.json] [--file catalogue.json]
  rs6 export [--format md|json] [--out file] [--file catalogue.json]
  rs6 stale [--days 90] [--as-of YYYY-MM-DD] [--json]
  rs6 check [--file catalogue.json]   Opt-in live link check (uses the network)
  rs6 serve [--port 4173] [--host 127.0.0.1]
  rs6 mcp                         MCP stdio server (read-only tools)
  rs6 help
`;

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const [key, inline] = arg.slice(2).split('=', 2);
      if (inline !== undefined) flags[key] = inline;
      else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) flags[key] = argv[++i];
      else flags[key] = true;
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function loadCatalogue(flags) {
  if (!flags.file) return engine.SEED;
  const data = JSON.parse(fs.readFileSync(flags.file, 'utf8'));
  return coerceCatalogue(data);
}

function printEntries(entries) {
  for (const entry of entries) {
    const flags = [
      entry.cardRequired ? 'card' : 'no-card',
      entry.accountRequired ? 'account' : 'no-account',
    ].join(', ');
    console.log(`${entry.name}  [${entry.category}]  catch ${entry.catchScore}/10 (${entry.catchLabel}; ${flags})`);
    console.log(`  ${entry.url}`);
    console.log(`  Free:  ${entry.free}`);
    console.log(`  Catch: ${entry.catch}`);
  }
  console.log(`\n${entries.length} entr${entries.length === 1 ? 'y' : 'ies'}`);
}

function filtersFrom(flags, query) {
  return {
    query: query || '',
    category: flags.category || '',
    noCard: Boolean(flags['no-card']),
    noAccount: Boolean(flags['no-account']),
    maxCatch: flags['max-catch'],
    tag: flags.tag || '',
    sort: flags.sort || 'catch',
  };
}

async function checkLinks(entries) {
  const results = [];
  for (const entry of entries) {
    try {
      const response = await fetch(entry.url, {
        method: 'GET',
        redirect: 'follow',
        signal: AbortSignal.timeout(10000),
        headers: { 'User-Agent': 'rs6-link-check/1.0' },
      });
      results.push({ id: entry.id, url: entry.url, status: response.status, ok: response.ok });
      if (response.body) await response.body.cancel().catch(() => {});
    } catch (error) {
      results.push({ id: entry.id, url: entry.url, status: null, ok: false, error: error.message });
    }
  }
  return results;
}

async function main(argv) {
  const [command, ...rest] = argv;
  const { positional, flags } = parseArgs(rest);

  switch (command) {
    case undefined:
    case 'help':
    case '--help':
    case '-h':
      console.log(HELP);
      return 0;

    case 'list':
    case 'search': {
      const entries = loadCatalogue(flags);
      const query = command === 'search' ? positional.join(' ') : '';
      if (command === 'search' && !query) throw new Error('usage: rs6 search <words...>');
      const results = engine.search(entries, filtersFrom(flags, query));
      if (flags.json) console.log(JSON.stringify(results, null, 2));
      else printEntries(results);
      return 0;
    }

    case 'show': {
      if (!positional[0]) throw new Error('usage: rs6 show <id>');
      const found = engine.getById(loadCatalogue(flags), positional[0]);
      if (!found) throw new Error(`no entry with id "${positional[0]}"`);
      if (flags.json) console.log(JSON.stringify(found, null, 2));
      else printEntries([found]);
      return 0;
    }

    case 'categories': {
      for (const { category, count } of engine.categoryCounts(loadCatalogue(flags))) {
        console.log(`${category}\t${count}`);
      }
      return 0;
    }

    case 'stats': {
      const result = engine.stats(loadCatalogue(flags));
      if (flags.json) console.log(JSON.stringify(result, null, 2));
      else {
        console.log(`${result.total} entries, average catch score ${result.averageCatchScore}/10`);
        console.log(`${result.noCard} need no card, ${result.noAccount} need no account, ${result.cardRequired} require a card`);
        console.log(`catch labels: low ${result.byCatchLabel.low}, mild ${result.byCatchLabel.mild}, `
          + `moderate ${result.byCatchLabel.moderate}, heavy ${result.byCatchLabel.heavy}`);
      }
      return 0;
    }

    case 'validate': {
      const entries = positional[0]
        ? coerceCatalogue(JSON.parse(fs.readFileSync(positional[0], 'utf8')))
        : engine.SEED;
      const result = validateCatalogue(entries);
      if (result.valid) {
        console.log(`OK: ${entries.length} entr${entries.length === 1 ? 'y' : 'ies'} valid, no duplicates.`);
        return 0;
      }
      for (const { index, id, problems } of result.errors) {
        console.error(`entry ${index}${id ? ` (${id})` : ''}:`);
        for (const problem of problems) console.error(`  - ${problem}`);
      }
      return 1;
    }

    case 'add': {
      if (!positional[0]) throw new Error('usage: rs6 add <entry.json> [--out merged.json]');
      const raw = JSON.parse(fs.readFileSync(positional[0], 'utf8'));
      const merged = engine.addEntry(loadCatalogue(flags), raw);
      const added = merged[merged.length - 1];
      if (flags.out) {
        fs.writeFileSync(flags.out, `${JSON.stringify({ entries: merged }, null, 2)}\n`);
        console.log(`Added "${added.name}" (catch ${engine.catchScore(added)}/10). `
          + `Wrote ${merged.length} entries to ${flags.out}.`);
      } else {
        console.log(JSON.stringify({ entries: merged }, null, 2));
      }
      return 0;
    }

    case 'export': {
      const format = flags.format || 'md';
      const entries = loadCatalogue(flags);
      let output;
      if (format === 'md' || format === 'markdown') output = engine.exportMarkdown(entries);
      else if (format === 'json') output = engine.exportJSON(entries);
      else throw new Error('--format must be md or json');
      if (flags.out) {
        fs.writeFileSync(flags.out, output);
        console.log(`Wrote ${entries.length} entries to ${flags.out}.`);
      } else {
        process.stdout.write(output);
      }
      return 0;
    }

    case 'stale': {
      const report = engine.stalenessReport(loadCatalogue(flags), {
        days: flags.days === undefined ? 90 : Number(flags.days),
        now: flags['as-of'] ? `${flags['as-of']}T00:00:00Z` : undefined,
      });
      if (flags.json) console.log(JSON.stringify(report, null, 2));
      else {
        console.log(`As of ${report.asOf}, entries not checked in over ${report.thresholdDays} days: ${report.stale.length}`);
        for (const item of report.stale) {
          console.log(`  ${item.id} (${item.name}) - last checked ${item.lastChecked}, ${item.ageDays} days ago`);
        }
        for (const item of report.undated) {
          console.log(`  ${item.id} (${item.name}) - no valid lastChecked date`);
        }
      }
      return report.stale.length || report.undated.length ? 1 : 0;
    }

    case 'check': {
      console.error('Checking links over the network (opt-in)...');
      const results = await checkLinks(loadCatalogue(flags));
      for (const result of results) {
        console.log(`${result.ok ? 'OK  ' : 'FAIL'} ${result.id} ${result.status || result.error} ${result.url}`);
      }
      const failed = results.filter((r) => !r.ok).length;
      console.log(`\n${results.length - failed}/${results.length} reachable. `
        + 'A reachable link does not prove the free tier still exists.');
      return failed ? 1 : 0;
    }

    case 'serve': {
      const port = flags.port === undefined ? 4173 : Number(flags.port);
      const host = flags.host || '127.0.0.1';
      const server = await serve({ port, host, entries: loadCatalogue(flags) });
      const address = server.address();
      console.log(`RS-6 studio at http://${address.address}:${address.port} (Ctrl+C to stop)`);
      return new Promise(() => {}); // serve until interrupted
    }

    case 'mcp':
      runStdio(loadCatalogue(flags));
      return new Promise(() => {});

    default:
      console.error(`unknown command "${command}"\n`);
      console.log(HELP);
      return 2;
  }
}

if (require.main === module) {
  main(process.argv.slice(2))
    .then((code) => { if (typeof code === 'number') process.exitCode = code; })
    .catch((error) => {
      console.error(`error: ${error.message}`);
      if (error.problems) for (const problem of error.problems) console.error(`  - ${problem}`);
      process.exitCode = 1;
    });
}

module.exports = { main, parseArgs, checkLinks };
