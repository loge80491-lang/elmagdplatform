# R27 — Request parsing and cart integrity

- Request body limits now count actual bytes rather than JavaScript characters, preventing multibyte text from bypassing the 64 KiB cap.
- JSON request bodies must be objects (not arrays, strings, numbers, or null).
- Duplicate product lines are combined before stock checks and reservation, preventing a cart from validating each repeated line against the same stock independently.
- Order totals are accumulated in integer cents to avoid floating-point currency arithmetic drift.
- Product price and carrier monetary inputs are bounded to the database numeric(12,2) range before persistence.

No schema migration required.
