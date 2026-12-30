# Store → Shipping signed inbound bridge — implementation and CI report — 2026-12-30

## Implemented on the development branch
Branch: `work/shipping-rides-parity-20261230`
Latest source commit: `530e5ad1e004299f27c2d07b24054cd2fe226092`
PR: #41, open, Draft, not merged.

### API receiver
- Added `POST /v1/integrations/store/events` to the isolated Shipping API.
- Verifies `X-Elmagd-Key-Id`, 10-digit Unix timestamp, and HMAC-SHA256 over the exact bytes `timestamp + "." + raw request body`.
- Uses constant-time signature comparison and a five-minute timestamp window for both the signed header and event `issued_at`.
- Reads the raw body with a 64 KiB cap; limits requests per signing key.
- Accepts only issuer `elmagdeg-store`, schema version 1, and event type `store.order.ready_for_shipping`.
- Requires a stable source order ID and validated sender, recipient, pickup, destination and package description fields.
- Never trusts a carrier ID supplied by WordPress. Requires a configured `STORE_DEFAULT_CARRIER_ID` that resolves to an approved carrier in the isolated Shipping database; otherwise fails closed with 503.
- Stores signed inbound events in `shipping.integration_inbox` with a raw-body SHA-256 digest.
- Uses a transaction-scoped advisory lock per store order, unique `(issuer, store_order_id)` mapping, and unique shipment link to prevent duplicate shipments.
- Creates shipment, shipment event, order link and `shipping.store_order.shipment_created` outbox record atomically.
- Identical retries return the original shipment. Reuse of an event ID with different bytes or an order ID with changed payload returns 409.

### Database and tests
- Added immutable migration `008_store_order_links.sql` for order/shipment mapping and inbox body hashes.
- Added `tests/store-webhook.integration.test.cjs` covering:
  - unsigned and invalid-signature requests;
  - stale timestamps;
  - unsupported event types;
  - valid shipment creation;
  - exact event replay;
  - new event ID for the same unchanged order;
  - same event ID with changed body;
  - same order ID with changed payload;
  - exactly one shipment and one outbox event.
- Added the new migration table to schema-isolation assertions and wired the integration test into the Shipping CI workflow.

## CI result
Workflow: Shipping isolated API verification  
Run ID: `52736535005`  
Result: **success**  
All steps passed, including:
- syntax checks;
- Shipping-only migrations on disposable PostgreSQL;
- schema isolation and restricted DB privileges;
- lifecycle invariants;
- authentication and partner workflows;
- durable notification outbox;
- signed store webhook and order idempotency integration test.

Run URL: https://github.com/loge80491-lang/elmagdplatform/actions/runs/52736535005

## Still not activated / not proven
1. No WordPress/HivePress sender plugin has been connected. The live source for the active HivePress REST bridge plugins was not available in the repository/archive review, so no WordPress code was changed.
2. Runtime secrets are intentionally not set: `STORE_WEBHOOK_KEYS_JSON` and `STORE_DEFAULT_CARRIER_ID` must be configured separately in an isolated Staging runtime.
3. No webhook was sent from the live store. No production or staging database was changed by this work.
4. Only `store.order.ready_for_shipping` is accepted. Cancellation, address changes and reverse status callbacks are deliberately not enabled.
5. The Shipping outbox still records the new event; a signed, retryable outbound callback to WordPress and the matching WordPress acknowledgement endpoint remain to be implemented after the store receiver contract and source are confirmed.
6. No deployment, billing change, Firebase Functions invocation, or PR merge occurred.

## Next safe step
Recover/inspect the exact active WordPress bridge source and confirm the store's payment/fulfilment states and payload. Then implement the WordPress sender on Staging using the matching HMAC contract and stable event IDs. Configure independent Staging secrets and the approved default carrier only after the Staging runtime exists. Add outbound callback/acknowledgement only after the WordPress receiver is present and testable.
