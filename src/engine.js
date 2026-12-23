'use strict';

const { SEED } = require('./catalogue');
const { validateEntry, validateCatalogue, normaliseEntry, parseDate } = require('./validate');

// Catch score: 0 (no catch worth mentioning) to 10 (heavy strings attached).
// It is a transparency heuristic, not a quality judgement: a great product
// can still score high if its free tier is tightly fenced.
//
//   card required up front ......... +3.0
//   account required ............... +1.5
//   catch mentions a hard limit .... +1.0 each, up to +3.0
//     (cap, quota, metered, expires, sleep, watermark, branding,
//      non-commercial, pause, throttled, rate limit)
//   catch mentions a soft limit .... +0.5 each, up to +1.5
//     (paid, upgrade, licence/license, public, self-host, limited)
//   catch text is very short ....... +1.0  (undocumented catch = risk)
const HARD_KEYWORDS = [
  'cap', 'quota', 'metered', 'expire', 'sleep', 'watermark', 'branding',
  'non-commercial', 'pause', 'throttl', 'limit', 'billed', 'charged',
  'locked', 'exhaust',
];
const SOFT_KEYWORDS = [
  'paid', 'upgrade', 'licence', 'license', 'public', 'self-host',
  'advertis', 'attribution', 'forbid', 'restrict',
];

function catchScore(entry) {
  let score = 0;
  if (entry.cardRequired) score += 3;
  if (entry.accountRequired) score += 1.5;
  const text = String(entry.catch || '').toLowerCase();
  const hardHits = HARD_KEYWORDS.filter((word) => text.includes(word)).length;
  const softHits = SOFT_KEYWORDS.filter((word) => text.includes(word)).length;
  score += Math.min(hardHits * 1.0, 3.0);
  score += Math.min(softHits * 0.5, 1.5);
  if (text.trim().length < 40) score += 1;
  return Math.round(Math.min(score, 10) * 10) / 10;
}

function catchLabel(score) {
  if (score <= 2) return 'low';
  if (score <= 4.5) return 'mild';
  if (score <= 7) return 'moderate';
  return 'heavy';
}

function decorate(entry) {
  const score = catchScore(entry);
  return { ...entry, catchScore: score, catchLabel: catchLabel(score) };
}

// filters: { query, category, noCard, noAccount, maxCatch, tag, sort }
// sort: 'catch' (default, lightest catch first), 'name', 'category'
function search(entries, filters = {}) {
  const query = (filters.query || '').trim().toLowerCase();
  const tag = (filters.tag || '').trim().toLowerCase();

  const results = entries.filter((entry) => {
    if (filters.category && entry.category !== filters.category) return false;
    if (filters.noCard && entry.cardRequired) return false;
    if (filters.noAccount && entry.accountRequired) return false;
    if (tag && !(entry.tags || []).some((t) => t.toLowerCase() === tag)) return false;
    if (filters.maxCatch !== undefined && filters.maxCatch !== null
        && catchScore(entry) > Number(filters.maxCatch)) return false;
    if (query) {
      const haystack = [
        entry.name, entry.category, entry.free, entry.catch,
        ...(entry.tags || []),
      ].join(' ').toLowerCase();
      if (!query.split(/\s+/).every((word) => haystack.includes(word))) return false;
    }
    return true;
  }).map(decorate);

  const sort = filters.sort || 'catch';
  if (sort === 'name') results.sort((a, b) => a.name.localeCompare(b.name));
  else if (sort === 'category') {
    results.sort((a, b) => a.category.localeCompare(b.category) || a.catchScore - b.catchScore);
  } else {
    results.sort((a, b) => a.catchScore - b.catchScore || a.name.localeCompare(b.name));
  }
  return results;
}

function getById(entries, id) {
  const found = entries.find((entry) => entry.id === id);
  return found ? decorate(found) : null;
}

function categoryCounts(entries) {
  const counts = {};
  for (const entry of entries) counts[entry.category] = (counts[entry.category] || 0) + 1;
  return Object.entries(counts)
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => a.category.localeCompare(b.category));
}

function stats(entries) {
  const decorated = entries.map(decorate);
  const average = decorated.length
    ? Math.round((decorated.reduce((sum, e) => sum + e.catchScore, 0) / decorated.length) * 10) / 10
    : 0;
  return {
    total: entries.length,
    categories: categoryCounts(entries),
    noCard: entries.filter((e) => !e.cardRequired).length,
    noAccount: entries.filter((e) => !e.accountRequired).length,
    cardRequired: entries.filter((e) => e.cardRequired).length,
    averageCatchScore: average,
    byCatchLabel: {
      low: decorated.filter((e) => e.catchLabel === 'low').length,
      mild: decorated.filter((e) => e.catchLabel === 'mild').length,
      moderate: decorated.filter((e) => e.catchLabel === 'moderate').length,
      heavy: decorated.filter((e) => e.catchLabel === 'heavy').length,
    },
  };
}

// Returns a NEW catalogue with the entry added. Throws an Error whose
// `problems` property lists every validation failure, duplicates included.
function addEntry(entries, rawEntry, options = {}) {
  const problems = validateEntry(rawEntry, options);
  if (problems.length === 0) {
    const candidate = normaliseEntry(rawEntry, options);
    const check = validateCatalogue([...entries, candidate], options);
    if (!check.valid) {
      problems.push(...check.errors.flatMap((e) => e.problems));
    } else {
      return [...entries, candidate];
    }
  }
  const error = new Error(`invalid entry: ${problems.join('; ')}`);
  error.problems = problems;
  throw error;
}

// Entries whose lastChecked is older than `days` before `now`.
// Entries without a parseable lastChecked are reported as undated.
function stalenessReport(entries, options = {}) {
  const days = options.days === undefined ? 90 : Number(options.days);
  const now = options.now ? new Date(options.now) : new Date();
  const stale = [];
  const undated = [];

  for (const entry of entries) {
    const checked = parseDate(entry.lastChecked);
    if (!checked) {
      undated.push({ id: entry.id, name: entry.name, lastChecked: entry.lastChecked || null });
      continue;
    }
    const ageDays = Math.floor((now.getTime() - checked.getTime()) / (24 * 60 * 60 * 1000));
    if (ageDays > days) {
      stale.push({ id: entry.id, name: entry.name, lastChecked: entry.lastChecked, ageDays });
    }
  }
  stale.sort((a, b) => b.ageDays - a.ageDays);
  return { thresholdDays: days, asOf: now.toISOString().slice(0, 10), stale, undated };
}

function exportJSON(entries) {
  return `${JSON.stringify({ entries: entries.map(decorate) }, null, 2)}\n`;
}

function exportMarkdown(entries, options = {}) {
  const title = options.title || 'Free resources, honest limits';
  const decorated = search(entries, { sort: 'category' });
  const lines = [
    `# ${title}`,
    '',
    'Every entry states what is free and what the catch is, before you click.',
    'Catch score runs 0 (no strings) to 10 (heavy strings). Limits change:',
    'check the provider page before depending on any entry.',
    '',
  ];
  let currentCategory = null;
  for (const entry of decorated) {
    if (entry.category !== currentCategory) {
      currentCategory = entry.category;
      lines.push(`## ${currentCategory}`, '');
    }
    const flags = [
      entry.cardRequired ? 'card required' : 'no card',
      entry.accountRequired ? 'account required' : 'no account',
    ].join(' · ');
    lines.push(
      `### [${entry.name}](${entry.url})`,
      '',
      `- **Free:** ${entry.free}`,
      `- **Catch:** ${entry.catch}`,
      `- **Catch score:** ${entry.catchScore}/10 (${entry.catchLabel}) · ${flags}`,
      `- **Last checked:** ${entry.lastChecked || 'unknown'}`,
      '',
    );
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

module.exports = {
  SEED,
  catchScore,
  catchLabel,
  decorate,
  search,
  getById,
  categoryCounts,
  stats,
  addEntry,
  stalenessReport,
  exportJSON,
  exportMarkdown,
};
