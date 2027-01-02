# Elmagd Platform R9

Built on R8 without replacing prior releases.

- Added privileged admin approval endpoints for partner applications and marketplace stores.
- Added role-scoped state transitions for merchant order preparation and courier fulfilment.
- Added carrier/courier shipment state transitions.
- Added participant-scoped event history endpoints.
- Added PostgreSQL migration 004 with supporting indexes, timestamp triggers and marketplace fulfilment states.
- Added operational setup guide and contract tests.

Validation in this environment: Node syntax checks passed; 9/9 Node tests passed; ZIP integrity checked. PostgreSQL migration was not applied and no live database/server was provisioned, so database integration and real cross-device workflows remain unverified.
