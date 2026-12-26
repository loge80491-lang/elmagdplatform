# R25 — Admin audit and commission ledger export

Adds admin-only, bounded read endpoints:
- `GET /v1/admin/commission-ledger?service_code=&limit=100&offset=0` returns detailed immutable commission snapshots, capped at 200 rows per request.
- `GET /v1/admin/events?service_code=&limit=100` returns recent operational audit events, capped at 200 rows.

The live admin dashboard now shows detailed commission entries and recent events, with CSV export of the currently loaded ledger page. This is a read/export feature only. It does not edit immutable ledger entries, settle balances, or transfer funds.
