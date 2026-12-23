# RS-6 — free resources, honest limits

A directory engine for genuinely free developer and creator resources where
every entry states the catch **before** you click: what is free, what the
limit is, whether a card is required, and whether an account is required.

Ships with a seed catalogue of 43 well-known free resources across hosting,
databases, storage, design, assets, dev tools, learning, AI, email and
monitoring — plus the tooling to search it, extend it with your own entries,
validate contributions, export it, and notice when its notes go stale.

Zero dependencies. Node.js 18 or newer.

> Inspired by [Moh4696/300-free-resource-websites](https://github.com/Moh4696/300-free-resource-websites).
> RS-6 is an original implementation with its own catalogue, written from
> general knowledge; no code, list or text was copied from that project.

## Quick start

```bash
git clone <this-repo>
cd RS-6
node bin/rs6.js list --no-card --no-account
node bin/rs6.js search postgres
node bin/rs6.js serve          # local studio at http://127.0.0.1:4173
npm test
```

Or install the CLI from a checkout:

```bash
npm install -g .
rs6 stats
```

## What each entry looks like

```json
{
  "id": "supabase",
  "name": "Supabase",
  "url": "https://supabase.com",
  "category": "database",
  "free": "Hosted Postgres with auth, storage and realtime on a free tier.",
  "catch": "Free projects pause after a period of inactivity and size is capped.",
  "cardRequired": false,
  "accountRequired": true,
  "tags": ["postgres", "auth"],
  "lastChecked": "2026-12-23"
}
```

## Catch score

Every entry gets a transparency rating from 0 (no strings) to 10 (heavy
strings). It is a heuristic, not a quality judgement — a great product can
score high if its free tier is tightly fenced:

| Signal | Points |
| --- | --- |
| Card required up front | +3.0 |
| Account required | +1.5 |
| Each hard-limit keyword in the catch (cap, quota, expire, sleep, watermark, …), up to 3 | +1.0 |
| Each soft-limit keyword (paid, licence, public, self-host, …), up to 3 | +0.5 |
| Catch text under 40 characters (undocumented catch = risk) | +1.0 |

Labels: `low` (≤2), `mild` (≤4.5), `moderate` (≤7), `heavy` (>7).
Default sorting is lightest catch first.

## CLI

```bash
rs6 list [--category hosting] [--no-card] [--no-account] [--max-catch 3] [--tag icons] [--json]
rs6 search postgres branching
rs6 show supabase
rs6 categories
rs6 stats
rs6 validate [catalogue.json]                 # schema + duplicate checks
rs6 add examples/custom-entry.json --out my-catalogue.json
rs6 export --format md --out DIRECTORY.md     # or --format json
rs6 stale --days 90                           # exits 1 if anything is stale
rs6 check                                     # opt-in live link check (network)
rs6 serve [--port 4173]                       # local web studio
rs6 mcp                                       # MCP stdio server (read-only)
```

Any command that reads the catalogue accepts `--file your-catalogue.json`
(an array of entries, or `{ "entries": [...] }`) to work on your own list
instead of the seed. See `examples/` for the formats.

`rs6 check` is the only command that touches the network. It fetches each
entry's URL and reports the HTTP status. A reachable link does **not** prove
the free tier still exists — it only proves the site answers.

## Local studio

`rs6 serve` starts a small web UI on `127.0.0.1` (default port 4173):
search, category/constraint filters, catch scores, Markdown/JSON export,
and an add-your-own form that validates before accepting. Entries added in
the studio live in memory for that session only; use `rs6 add --out` to
persist a catalogue to a file.

API: `GET /api/entries` (filters `q`, `category`, `noCard`, `noAccount`,
`maxCatch`, `tag`, `sort`), `GET /api/entries/:id`, `GET /api/categories`,
`GET /api/stats`, `GET /api/stale?days=90`, `GET /api/export.md`,
`GET /api/export.json`, `POST /api/validate`, `POST /api/entries`.

## MCP server

`rs6 mcp` speaks MCP over stdio with read-only tools, so an agent can query
the directory without mutating it:

- `search_resources` — query/category/noCard/noAccount/maxCatch/tag filters
- `get_resource` — one entry by id
- `list_categories`
- `stale_report`
- `validate_entry` — check a proposed entry without adding it

## Library use

```js
const rs6 = require('./src'); // or require('rs-6') when installed

rs6.search(rs6.SEED, { category: 'database', noCard: true });
rs6.catchScore(rs6.SEED[0]);
const mine = rs6.addEntry(rs6.SEED, { /* entry */ }); // throws with .problems
rs6.stalenessReport(mine, { days: 90 });
rs6.exportMarkdown(mine);
```

## Validation rules

An entry is valid when: `id` is a lowercase slug; `name`, `free` and `catch`
are present and substantive; `url` is a real http(s) URL with a dotted
hostname and no embedded credentials; `category` is one of the known
categories; `cardRequired`/`accountRequired` are booleans; `tags` are
non-empty strings; `lastChecked` (optional) is a real, non-future
`YYYY-MM-DD` date. Catalogue validation additionally rejects duplicate ids,
URLs and names.

## Honest limits

- **The limits are curated notes, and they go stale.** Free tiers change
  often and quietly. Each entry carries a `lastChecked` date and
  `rs6 stale` flags entries older than a threshold, but nothing here
  re-verifies a provider's pricing page for you. Always confirm on the
  provider's own page before depending on an entry.
- **The catch score is a keyword heuristic**, not a review. It can
  under-score a nasty catch phrased gently and over-score an honest one
  phrased bluntly. Read the catch text; the score only sorts.
- **Link checking is opt-in and shallow.** `rs6 check` proves a URL answers,
  not that the free tier, limits or card policy are unchanged.
- **The studio was API-tested, not visually browser-tested.** Its HTTP API
  is covered by the automated test suite; the page itself has not been
  checked in a real browser.
- The seed catalogue reflects the author's general knowledge at the
  `lastChecked` date. It is a starting point, not an audit.

## Development

```bash
npm test    # node --test, no network access needed
```

## Licence

MIT — see [LICENSE](LICENSE).
