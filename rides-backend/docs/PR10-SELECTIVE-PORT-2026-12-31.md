# PR #10 selective port into PR #51 — 2026-12-31

## Integration base

This branch is based on PR #51 head `541f0950f1b85c235c701f26f0a10f15f29d1628`.
It selectively ports the pure dispatch validation/planning layer from PR #10.

## Ported

- `dispatch-geo.ts`: coordinate validation and Haversine distance.
- `dispatch-contract.ts`: strict minimal pre-selection dispatch payload allowlist.
- `dispatch-eligibility.ts`: verified/online/unblocked/fresh-location eligibility.
- `dispatch-plan.ts`: deterministic nearest-captain planning with a 15 km boundary and a configurable cap.
- Unit tests for all four modules.
- `listNearbyTrips` now uses the shared planner and returns pickup-only dispatch data; it no longer returns destination coordinates or customer identity.
- Captain UI no longer renders destination or offers direct acceptance. It submits price offers through the trusted callable.
- Emulator integration assertions cover the absence of destination and customer identity in pre-selection results.

## Deliberately not ported

The PR #10 local staging worker, staging-client preparation script, direct-Firestore client flow, and its rules/indexes are not copied into this PR #51 path. They use a different staging data contract (`captainLocations` and per-captain inbox documents), while PR #51 uses callable dispatch and `captainPresence`. Copying them without a separate migration would create two competing dispatch architectures and could weaken the existing server-authoritative security model.

The no-Blaze worker remains a separate experimental option, not active runtime code in this branch.

## Remaining limitation

The callable still reads the newest 250 requested trips before filtering. This can omit an older nearby request when more than 250 newer open requests exist. A geospatial index or trusted dispatch inbox is still needed for scale.

## Safety

No Firebase project was contacted, no rules/functions were deployed, no billing was enabled, and no production or WordPress resources were changed. This is a source-code integration only; CI and two-device Staging validation remain required.
