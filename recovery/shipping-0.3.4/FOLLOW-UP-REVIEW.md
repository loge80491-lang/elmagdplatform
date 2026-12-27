# Elmagdeg Shipping 0.3.4 — follow-up review

Review date: 2026-12-27
Scope: source inspection only; no WordPress installation or database was available in the isolated workspace.

## Confirmed from source

- Admin mutation handlers require `manage_options` and verify action-specific nonces.
- Public tracking selects only tracking code, destination area, current status, update time, and event status/time. It does not select sender/recipient contact details or internal notes.
- Shipment creation, status changes, and courier assignment use InnoDB transactions and write history events within the same transaction.
- The plugin registers an admin-only workflow and a public tracking shortcode.

## Gaps to resolve before operational use

1. **Status transition policy is incomplete.** The handler validates that a requested status is in the allowed status list, and prevents changing a delivered shipment except to returned. It does not otherwise enforce a valid sequence. For example, a shipment can be moved directly from new to delivered. Define and enforce an explicit transition map before real shipments are processed.
2. **No courier or merchant self-service.** There are no courier accounts, courier-facing screens, merchant portal, or customer shipment creation workflow.
3. **No carrier integration or notifications.** Statuses are manually administered; no external carrier API, SMS, email, or WhatsApp notification integration is present.
4. **No financial settlement workflow.** COD and shipping amounts are recorded, but the plugin does not reconcile collections, balances, payouts, or refunds.
5. **Operational runtime is unverified.** No WordPress runtime, database migration, browser form submission, shortcode rendering, or end-to-end shipment lifecycle test has been run.

## Environment check

The isolated workspace has PHP CLI 8.4.24. WP-CLI, Docker, and Podman are not installed, so a genuine isolated WordPress/database test cannot be run here. PHP syntax checks and static source review are not substitutes for runtime testing.

## Release decision

**Do not deploy or activate 0.3.4 on production.** Keep the existing production version unchanged. Next engineering step: define the allowed status-transition map, implement it with tests, then run the complete plugin against a dedicated isolated WordPress + MySQL/InnoDB environment. Do not use the shared staging site because it contains protected MEP components.
