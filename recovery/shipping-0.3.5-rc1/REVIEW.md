# Elmagdeg Shipping 0.3.5-rc1 — lifecycle hardening review

Date: 2026-12-27
Parent source: recovered 0.3.4 archive. Development candidate only.

## Lifecycle controls

- Explicit allowed-transition map; rejects same-state and unlisted transitions.
- Requires an assigned active courier before picked_up, with_courier, or out_for_delivery.
- Assignment no longer implies physical pickup.
- Delivered/returned shipments cannot have their courier reassigned.
- A shipment already with a courier or out for delivery cannot be unassigned or switched away from an active courier. If that courier has been deactivated, reassignment to another active courier is permitted.
- Status updates lock the shipment row with SELECT ... FOR UPDATE before validating its current state, preventing stale concurrent transitions.
- Courier assignment locks the shipment row and selected courier row inside the transaction.
- Assignment history is recorded as a same-status event, not a fabricated status transition.

## Local verification

- PHP syntax: PASS for entrypoint and main class on PHP 8.4.24.
- Lifecycle unit checks: 18/18 PASS.
- ZIP integrity: PASS.
- Latest candidate ZIP SHA-256: `deff53d501dbe78eb732990f23ceefba18e88582f7a99e1458e830c99cd98e34`.
- GitHub patch: `recovery/shipping-0.3.5-rc1/lifecycle-hardening.patch`.

## Remaining release gates

No WordPress runtime, MySQL/InnoDB migration, admin form workflow, concurrent request test, public tracking test, checkout, carrier integration, notification, courier workflow, or end-to-end shipment test has been run. The 18 checks cover transition decisions only; they do not prove database behavior.

A dedicated isolated WordPress + MySQL/InnoDB environment is still required. Do not use shared staging because it contains protected MEP components. Do not deploy or activate this RC on production; keep production 0.3.2 unchanged until integration tests pass.
