'use strict';

const { CATEGORIES } = require('./catalogue');

const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseDate(value) {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  // Reject overflow dates such as 2026-02-31.
  if (date.toISOString().slice(0, 10) !== value) return null;
  return date;
}

// Validates one entry. Returns an array of human-readable problems;
// an empty array means the entry is valid.
function validateEntry(entry, options = {}) {
  const errors = [];
  const categories = options.categories || CATEGORIES;
  const now = options.now ? new Date(options.now) : new Date();

  if (!isPlainObject(entry)) {
    return ['entry must be a JSON object'];
  }

  const requireString = (field, minLength) => {
    const value = entry[field];
    if (typeof value !== 'string' || value.trim().length < minLength) {
      errors.push(`"${field}" is required and must be at least ${minLength} characters`);
      return null;
    }
    return value.trim();
  };

  const id = requireString('id', 2);
  if (id && !ID_PATTERN.test(id)) {
    errors.push('"id" must be lowercase letters, digits and single hyphens (e.g. "my-tool")');
  }

  requireString('name', 2);

  const url = requireString('url', 8);
  if (url) {
    let parsed = null;
    try {
      parsed = new URL(url);
    } catch {
      errors.push('"url" is not a valid URL');
    }
    if (parsed) {
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        errors.push('"url" must start with http:// or https://');
      }
      if (!parsed.hostname.includes('.')) {
        errors.push('"url" hostname must contain a dot (e.g. example.com)');
      }
      if (parsed.username || parsed.password) {
        errors.push('"url" must not embed credentials');
      }
    }
  }

  const category = requireString('category', 2);
  if (category && !categories.includes(category)) {
    errors.push(`"category" must be one of: ${categories.join(', ')}`);
  }

  requireString('free', 10);
  requireString('catch', 10);

  for (const field of ['cardRequired', 'accountRequired']) {
    if (typeof entry[field] !== 'boolean') {
      errors.push(`"${field}" is required and must be true or false`);
    }
  }

  if (entry.tags !== undefined) {
    if (!Array.isArray(entry.tags) || entry.tags.some((t) => typeof t !== 'string' || !t.trim())) {
      errors.push('"tags" must be an array of non-empty strings');
    }
  }

  if (entry.lastChecked !== undefined) {
    const date = parseDate(entry.lastChecked);
    if (!date) {
      errors.push('"lastChecked" must be a real date in YYYY-MM-DD form');
    } else if (date.getTime() > now.getTime() + 24 * 60 * 60 * 1000) {
      errors.push('"lastChecked" must not be in the future');
    }
  }

  return errors;
}

// Normalises a valid entry: trims strings, lower-cases tags, fills defaults.
function normaliseEntry(entry, options = {}) {
  const today = (options.now ? new Date(options.now) : new Date()).toISOString().slice(0, 10);
  return {
    id: entry.id.trim(),
    name: entry.name.trim(),
    url: entry.url.trim(),
    category: entry.category.trim(),
    free: entry.free.trim(),
    catch: entry.catch.trim(),
    cardRequired: entry.cardRequired,
    accountRequired: entry.accountRequired,
    tags: [...new Set((entry.tags || []).map((t) => t.trim().toLowerCase()))],
    lastChecked: entry.lastChecked || today,
  };
}

// Validates a whole catalogue, including duplicate id / URL / name checks.
// Returns { valid, errors: [{ index, id, problems }] }.
function validateCatalogue(entries, options = {}) {
  if (!Array.isArray(entries)) {
    return { valid: false, errors: [{ index: -1, id: null, problems: ['catalogue must be an array of entries'] }] };
  }
  const errors = [];
  const seenIds = new Map();
  const seenUrls = new Map();
  const seenNames = new Map();

  entries.forEach((entry, index) => {
    const problems = validateEntry(entry, options);
    if (isPlainObject(entry)) {
      const track = (map, key, label) => {
        if (typeof key !== 'string' || !key) return;
        const normalised = key.trim().toLowerCase().replace(/\/+$/, '');
        if (map.has(normalised)) {
          problems.push(`duplicate ${label} "${key}" (first seen at index ${map.get(normalised)})`);
        } else {
          map.set(normalised, index);
        }
      };
      track(seenIds, entry.id, 'id');
      track(seenUrls, entry.url, 'url');
      track(seenNames, entry.name, 'name');
    }
    if (problems.length > 0) {
      errors.push({ index, id: isPlainObject(entry) && entry.id ? entry.id : null, problems });
    }
  });

  return { valid: errors.length === 0, errors };
}

// Accepts a bare array, { entries: [...] }, or a single entry object.
function coerceCatalogue(data) {
  if (Array.isArray(data)) return data;
  if (isPlainObject(data) && Array.isArray(data.entries)) return data.entries;
  if (isPlainObject(data) && typeof data.name === 'string') return [data];
  throw new Error('expected a JSON array of entries, { "entries": [...] }, or a single entry object');
}

module.exports = { validateEntry, validateCatalogue, normaliseEntry, coerceCatalogue, parseDate };
