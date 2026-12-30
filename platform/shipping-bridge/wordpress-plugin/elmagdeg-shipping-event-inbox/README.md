# Elmagdeg Shipping Event Inbox — WordPress plugin

**Version:** 0.1.0  
**State:** source-only, not installed, not enabled, not deployed.

## Purpose

Expose the WordPress REST endpoint:

`POST /wp-json/elmagdeg-shipping/v1/events`

The endpoint accepts signed callbacks from the isolated Elmagdeg Shipping outbox worker, verifies the exact raw request body with HMAC-SHA256, enforces a five-minute timestamp window, validates the event envelope, and stores events in a dedicated inbox table with a unique `event_id`.

It deliberately does **not** update WooCommerce orders, HivePress listings, payment state, customer data, or shipping fees. The current store source-of-truth for sale orders has not yet been established, so this receiver is an auditable inbox only.

## Secret configuration

Define the keyring in `wp-config.php` (or an equivalent server-side secret injection mechanism), before WordPress loads:

```php
define('ELMAGDEG_SHIPPING_WEBHOOK_KEYS', [
    'staging-key-2026-01' => 'REPLACE_WITH_A_RANDOM_SECRET_OF_AT_LEAST_32_CHARACTERS',
]);
```

Use a different secret and key ID for every environment. Do not commit secrets, place them in JavaScript, or expose them in the WordPress admin UI. The key ID must match `STORE_ORDER_WEBHOOK_KEY_ID` in the Shipping worker, and the secret must match `STORE_ORDER_WEBHOOK_SECRET`.

The sender must allowlist the exact WordPress hostname in `STORE_ORDER_WEBHOOK_ALLOWED_HOSTS`. Its callback URL must use HTTPS.

## Accepted envelope

- `issuer`: `elmagdeg-shipping`
- `schema_version`: `1`
- `event_id`: UUID
- `event_type`: `shipping.store_order.shipment_created` or a linked shipment lifecycle event (`shipping.shipment.created`, `assigned`, `picked_up`, `in_transit`, `delivered`, `failed`, `returned`, or `cancelled`). The current worker only forwards shipment lifecycle events when a matching linked store order exists.
- `issued_at`: ISO-8601 timestamp
- `data.storeOrderId`: stable source order identifier

Signature headers:

- `X-Elmagd-Key-Id`
- `X-Elmagd-Timestamp`
- `X-Elmagd-Signature: sha256=<hex>`

The signature is HMAC-SHA256 over `timestamp + "." + exact_raw_request_body`. The receiver does not re-serialize JSON before checking the signature.

## Idempotency and retry behavior

The table `{wp_prefix}elmagdeg_shipping_inbox` has a unique key on `event_id`. Duplicate deliveries with the same immutable event content return HTTP 200 with `duplicate: true`. Reuse of an event ID with changed event type or data returns HTTP 409.

The sender refreshes `issued_at` on each delivery attempt. Therefore the receiver's deduplication hash intentionally excludes `issued_at` and compares issuer, event type, schema version, and data. The exact request is still authenticated before this comparison.

## Installation gate

Do not install this plugin on the live site yet. Before installation:
1. Confirm the exact Staging WordPress environment and backup/rollback path.
2. Configure a Staging-only key in both systems using secret storage.
3. Run PHP lint and request-level tests for valid signature, invalid signature/key ID, stale header and envelope timestamps, duplicate delivery, changed-payload conflict, unsupported event, oversized body, missing order reference, and database write failure.
4. Verify the callback reaches this endpoint from the isolated Staging Shipping worker and that retries settle as expected.
5. Keep order mutation disabled until the actual store order source, payment/fulfilment policy, and order-to-shipment mapping are verified.

## Current limitations

- No admin event viewer or replay button.
- No WooCommerce/HivePress hooks or order writes.
- No live endpoint, secret, or Staging URL configured.
- No deployment, plugin activation, Production change, or PR merge has occurred.
- Requires PHP 8.1+.
