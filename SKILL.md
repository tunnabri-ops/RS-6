# RS-6 skill — free resources, honest limits

Use this when someone asks for a free tool/service and the catch matters:
"free hosting with no card", "free database that won't sleep", "is X really
free?", or when building/extending a curated free-resources directory.

## How to use

From the repo root (Node.js 18+, zero dependencies):

```bash
node bin/rs6.js search <words> [--no-card] [--no-account] [--json]
node bin/rs6.js list --category database --max-catch 3
node bin/rs6.js show <id>
node bin/rs6.js stats
```

Prefer `--json` when you will process the output. Default order is lightest
catch first. Always report the `catch` text and `cardRequired` /
`accountRequired` alongside any recommendation — that is the point of the
tool. Mention the entry's `lastChecked` date when the decision matters.

## Adding or checking entries

```bash
node bin/rs6.js validate my-catalogue.json
node bin/rs6.js add entry.json --out merged.json
node bin/rs6.js stale --days 90        # exit 1 when entries need re-checking
```

An entry needs: slug `id`, `name`, http(s) `url`, a known `category`
(hosting, database, storage, design, assets, dev-tools, learning, ai, email,
monitoring), substantive `free` and `catch` text, boolean `cardRequired` and
`accountRequired`, optional `tags` and `lastChecked`. Duplicates by id, URL
or name are rejected.

## MCP

`node bin/rs6.js mcp` runs a read-only MCP stdio server with
`search_resources`, `get_resource`, `list_categories`, `stale_report` and
`validate_entry`.

## Limits to state

- Catch/limit notes are curated and can go stale; confirm on the provider's
  pricing page before depending on an entry.
- The catch score (0–10) is a keyword heuristic for sorting, not a review.
- `rs6 check` (opt-in, network) only proves a URL answers, not that the
  free tier still exists.
