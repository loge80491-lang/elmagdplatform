# Elmagdeg Shipping 0.3.5-rc1 — lifecycle hardening review

Date: 2026-12-27
Parent source: recovered 0.3.4 archive. Development candidate only.

## Completed source and documentation work

- Explicit allowed-transition map; rejects same-state and unlisted transitions.
- Requires an assigned active courier before picked_up, with_courier, or out_for_delivery.
- Assignment no longer implies physical pickup.
- Delivered/returned shipments cannot have their courier reassigned.
- A shipment already with a courier or out for delivery cannot be unassigned or switched away from an active courier. If that courier has been deactivated, reassignment to another active courier is permitted.
- Status updates lock the shipment row with SELECT ... FOR UPDATE before validating its current state.
- Courier assignment locks the shipment row and selected courier row inside the transaction.
- Assignment history is recorded as a same-status event, not a fabricated status transition.
- Admin status selector displays only valid next states; terminal returned shipments show no update control.
- Admin note input is limited to 500 characters.
- Added Arabic operations guide documenting lifecycle, privacy, COD limitations, feature gaps, and pre-launch checklist.

## Local verification

- PHP syntax: PASS for entrypoint and main class on PHP 8.4.24.
- Lifecycle unit checks: 18/18 PASS.
- ZIP integrity: PASS.
- Latest candidate ZIP SHA-256: `d8401d13d61776c999617ec748bfb2110a8c0b9f77cb9331ce8eca752dfaaffe`.
- GitHub source patches:
  - `recovery/shipping-0.3.5-rc1/lifecycle-hardening.patch`
  - `recovery/shipping-0.3.5-rc1/admin-ui-next-status.patch`
- Arabic guide: `recovery/shipping-0.3.5-rc1/OPERATIONS-AR.md`.

## Deliberately deferred per project boundary

WordPress runtime, MySQL/InnoDB migration, admin form workflow, concurrent request test, public tracking test, and end-to-end shipment lifecycle test have not been run. These remain deferred, not passed.

## Other feature gaps

No courier logins/app, merchant portal, carrier API, GPS, automated notifications, online payment, COD settlement, or automatic shipping-zone pricing is included.

Do not deploy or activate this RC on production; keep production 0.3.2 unchanged. Do not use shared staging because it contains protected MEP components.
