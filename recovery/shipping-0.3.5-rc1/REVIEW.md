# Elmagdeg Shipping 0.3.5-rc1 — lifecycle hardening review

Date: 2026-12-27
Parent source: recovered 0.3.4 archive. Development candidate only.

## Lifecycle controls

- Explicit allowed-transition map; rejects same-state and unlisted transitions.
- Requires an assigned active courier before with_courier or out_for_delivery.
- Assignment no longer implies physical pickup.
- Delivered/returned shipments cannot have their courier reassigned.
- Status updates now lock the shipment row with SELECT ... FOR UPDATE before validating the current state, preventing stale concurrent transitions.
- Courier assignment locks the shipment row and active courier row inside the transaction.
- Assignment history is recorded as a same-status event, not a fabricated status transition.

## Local verification

- PHP syntax: PASS for entrypoint and main class on PHP 8.4.24.
- Lifecycle unit checks: 18/18 PASS.
- ZIP integrity: PASS.
- Updated candidate ZIP SHA-256: `1d5ad8d60d5272a3031248a6564c95b4200b440577154547e8d5cbf6b25ffa4b`.
- GitHub patch for the transaction/locking hardening: `recovery/shipping-0.3.5-rc1/lifecycle-hardening.patch`.

## Remaining release gates

No WordPress runtime, MySQL/InnoDB migration, admin form workflow, concurrent request test, public tracking test, checkout, carrier integration, notification, courier workflow, or end-to-end shipment test has been run. The 18 checks cover transition decisions only; they do not prove database behavior.

A dedicated isolated WordPress + MySQL/InnoDB environment is still required. Do not use shared staging because it contains protected MEP components. Do not deploy or activate this RC on production; keep production 0.3.2 unchanged until integration tests pass.
