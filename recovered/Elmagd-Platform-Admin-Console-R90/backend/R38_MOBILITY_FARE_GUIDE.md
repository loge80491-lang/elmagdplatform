# R38 — Admin-set mobility fare

Adds admin-only `POST /v1/admin/mobility/trips/{id}/fare` with `{ "amount": 120, "currency": "EGP" }`. The amount must be positive and within database numeric range. It can be set only once, while the trip is `requested` or `offered`, before captain acceptance. The change is recorded in service events and the fare is visible to both trip participants through their scoped trip list.

This is a manual fare entry, not an automatic distance/time quote. No fare is prefilled, and no payment is collected. When a fare and an active commission rate both exist, the R19 completion workflow can create the commission snapshot after the trip is completed.
