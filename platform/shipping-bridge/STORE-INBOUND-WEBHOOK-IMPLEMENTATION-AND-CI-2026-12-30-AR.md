# Store → Shipping signed inbound bridge — implementation and CI report — 2026-12-30

## Implemented on the development branch
Branch: `work/shipping-rides-parity-20261230`
Latest source commit: `8f9546d1129ebfdda8bde21a15d0df9c3696aba6`
PR: #41, merged into `main` as `7ddb384fe1258eb609f69c51523a46472b456c22`.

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


### Outbound store callback delivery
- Extended the existing durable outbox worker to send `shipping.store_order.shipment_created` and linked shipment lifecycle events (`shipping.shipment.*`) to WordPress.
- Status callbacks are emitted only for shipments found in `shipping.store_order_links`; ordinary independent shipments are not forwarded to the store.
- Callback envelopes include event ID, issuer `elmagdeg-shipping`, event type, issue time, schema version and mapped store order/shipment/tracking details.
- Signs the exact raw JSON bytes using HMAC-SHA256 over `timestamp + "." + body`; sends key ID, timestamp and signature headers.
- Requires HTTPS and an exact configured hostname allowlist; redirects are rejected; requests have a 10-second timeout.
- Only a 2xx response acknowledges delivery. Missing configuration, non-2xx responses and network failures stay in the retry/dead-letter mechanism.
- Runtime variables are documented but intentionally not configured: `STORE_ORDER_WEBHOOK_URL`, `STORE_ORDER_WEBHOOK_KEY_ID`, `STORE_ORDER_WEBHOOK_SECRET`, `STORE_ORDER_WEBHOOK_ALLOWED_HOSTS`.
- The WordPress receiver is still absent, so no real callback has been sent.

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
- Extended outbox integration test verifies HMAC generation, HTTPS allowlist target, successful callback acknowledgement, 503 retry behavior, and forwarding of linked shipment status with store order ID and tracking code.
- Added the new migration table to schema-isolation assertions and wired the integration test into the Shipping CI workflow.

## CI result
Latest CI results:
- Shipping API push run `52737675352`: **success**
- Shipping API PR run `52737684565`: **success**
- R90 preflight run `52737684535`: **success**
- Android debug build run `52737684547`: **success**

All steps passed, including:
- syntax checks;
- Shipping-only migrations on disposable PostgreSQL;
- schema isolation and restricted DB privileges;
- lifecycle invariants;
- authentication and partner workflows;
- durable notification outbox;
- signed store webhook and order idempotency integration test.

Run URLs:
- https://github.com/loge80491-lang/elmagdplatform/actions/runs/52737675352
- https://github.com/loge80491-lang/elmagdplatform/actions/runs/52737684565
- https://github.com/loge80491-lang/elmagdplatform/actions/runs/52737684535
- https://github.com/loge80491-lang/elmagdplatform/actions/runs/52737684547

Android debug artifact:
- Artifact ID: `18235162589`
- Name: `elmagdeg-shipping-android-staging-debug`
- Size: 3,728,362 bytes
- SHA-256: `00e46ad835eeef19424de9c9ff5cf13bc725110f1511ca7a2dd2d97d9ed24e0e`
- Expires: 2027-01-13 11:12:17 UTC
- Artifact URL: https://api.github.com/repos/loge80491-lang/elmagdplatform/actions/artifacts/18235162589
- Debug build only. Existing Capacitor URL still opens `https://elmagdeg.com/` root; it is not proof that the PWA/API is live or connected.


### Live WordPress source boundary (read-only check)
- Current plugin inventory: 48 total, 44 active, 4 inactive.
- Confirmed active: HivePress 1.8.8, Elmagd HivePress REST Bridge 1.1.0, Elmagd HivePress Attribute REST Support 1.0.0, and Elmagdeg Shipping 0.3.2.
- No WooCommerce or separate checkout/payment/order plugin appeared in the current plugin inventory.
- The connected WordPress tools expose plugin metadata but not arbitrary PHP source files for these active custom plugins. The REST audit previously found listing/taxonomy surfaces, not a proven order/transaction entity.
- Therefore the WordPress sender is deliberately not guessed or hooked to listing creation. A HivePress listing is not automatically a paid/confirmed store order.

## Still not activated / not proven
1. No WordPress/HivePress sender plugin has been connected. The live source for the active HivePress REST bridge plugins was not available in the repository/archive review, so no WordPress code was changed.
2. Runtime secrets are intentionally not set: `STORE_WEBHOOK_KEYS_JSON` and `STORE_DEFAULT_CARRIER_ID` must be configured separately in an isolated Staging runtime.
3. No webhook was sent from the live store. No production or staging database was changed by this work.
4. Only `store.order.ready_for_shipping` is accepted. Cancellation, address changes and reverse status callbacks are deliberately not enabled.
5. The signed, retryable outbound callback sender is implemented and tested with a mocked receiver. The matching WordPress receiver/acknowledgement endpoint remains to be implemented after the active plugin source is recovered.
6. No deployment, billing change, Firebase Functions invocation, or PR merge occurred.

## Next safe step
Recover/inspect the exact active WordPress bridge source and confirm the store's payment/fulfilment states and payload. Then implement the WordPress sender on Staging using the matching HMAC contract and stable event IDs. Configure independent Staging secrets and the approved default carrier only after the Staging runtime exists. Add outbound callback/acknowledgement only after the WordPress receiver is present and testable.
