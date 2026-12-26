# R14 — Central admin overview API

Adds `GET /v1/admin/overview`, restricted to currently approved admin accounts. It returns grouped counts for actor kinds/states, mobility trips, carrier shipments, marketplace orders; aggregated commission ledger snapshots by service; and bounded queues of pending partner applications and stores.

This is an API data endpoint, not a finished admin dashboard. It reports ledger entries only; it does not calculate unrecorded commissions, set rates, collect money, or settle balances. Results are capped for pending queues at 100 each. Apply existing schema/migrations through 006 before using it.
