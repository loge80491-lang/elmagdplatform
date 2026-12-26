# R39 — Open trip dispatch and fare queue

Adds admin-only `GET /v1/admin/mobility/trips/open`, returning up to 200 requested/offered trips with customer display name, route fields, state, fare, and creation time. The live admin dashboard now shows this queue and provides trip ID suggestions in the one-time fare form.

This is an administrative queue, not automatic captain dispatch or distance-based pricing.
