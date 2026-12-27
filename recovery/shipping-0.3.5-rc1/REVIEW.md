# Elmagdeg Shipping 0.3.5-rc1 — lifecycle patch

Date: 2026-12-27
Parent source: recovered 0.3.4 archive. This is a development candidate, not a production release.

## Changes

- Added an explicit allowed-transition map:
  - new -> picked_up or failed
  - picked_up -> with_courier or failed
  - with_courier -> out_for_delivery or failed
  - out_for_delivery -> delivered or failed
  - failed -> with_courier, out_for_delivery, or returned
  - delivered -> returned
  - returned -> terminal
- Rejected same-state updates and all unlisted transitions.
- Requires an assigned active courier before with_courier or out_for_delivery.
- Courier assignment no longer automatically changes a new shipment to with_courier; assignment is not proof of physical pickup.
- Prevents courier reassignment on delivered/returned shipments.

## Local checks

- PHP lint: PASS for plugin entrypoint and main class.
- Standalone lifecycle tests: 18/18 PASS.
- ZIP integrity: PASS.
- Candidate archive SHA-256: cc4b9b4c2dcfaaeb3fc2c85598548014f39499f8349a2d3d33a9d45889d2226b

## Not yet verified

No WordPress runtime, MySQL/InnoDB migration, admin form workflow, concurrency/race test, public tracking test, checkout, courier workflow, or end-to-end shipment test. These require a dedicated isolated WordPress + MySQL environment. Shared staging is excluded because it contains protected MEP components.

## Release gate

Do not deploy or activate this RC on production. Keep production 0.3.2 unchanged until isolated integration tests and compatibility review pass.
