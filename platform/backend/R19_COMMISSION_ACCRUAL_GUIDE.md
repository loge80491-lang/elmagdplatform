# R19 — Completion-triggered commission ledger snapshots

When a marketplace order reaches `delivered`, or a carrier shipment reaches `delivered`, the API attempts to create the immutable commission ledger snapshot using the active approved rate. Mobility does the same when a trip reaches `completed`, but only if a fare amount has been set. The database function enforces one ledger row per service/record and returns the existing row on repeat calls.

If no rate is configured or the completed record has no gross amount, the operational status update still succeeds and the response returns `commission: null`. Other database errors are not suppressed. A ledger entry is an accounting snapshot only; it does not collect, transfer, or settle money.

Mobility fares remain unset until an explicit pricing/fare-setting workflow is implemented. No fare or commission percentage is invented.
