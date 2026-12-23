# Changelog

## 1.0.0 — 2026-12-23

- Seed catalogue of 43 free developer/creator resources, each with what is
  free, the catch, card/account requirements, tags and a last-checked date.
- Search and filtering by text, category, tag, no-card, no-account and
  maximum catch score.
- Catch score transparency rating (0–10) with low/mild/moderate/heavy labels.
- Entry and catalogue validator: required fields, URL shape, slug and
  category checks, real-date checks, duplicate id/URL/name detection.
- Add-your-own entry from JSON with validation, writing a merged catalogue.
- Markdown and JSON directory export.
- Staleness report for entries not checked within N days.
- CLI (`list`, `search`, `show`, `categories`, `stats`, `validate`, `add`,
  `export`, `stale`, `check`, `serve`, `mcp`); `check` is an explicit
  opt-in network link check.
- Local web studio on 127.0.0.1 with filters, export and a validated
  add-entry form (session-only additions).
- MCP stdio server with read-only tools.
- Automated test suite (`npm test`), no network required.
