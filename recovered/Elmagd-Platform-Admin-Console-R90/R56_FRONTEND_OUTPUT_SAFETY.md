# R56 — Frontend output encoding and CSV safety

- Admin open-trip datalist now HTML-escapes trip IDs, customer display names, and state values before assigning `innerHTML`.
- Commission CSV export prefixes cells beginning with spreadsheet formula characters (`=`, `+`, `-`, `@`) with an apostrophe before quoting, reducing CSV formula injection risk.
- Other dynamic HTML tables already use the shared `esc()` helper.
