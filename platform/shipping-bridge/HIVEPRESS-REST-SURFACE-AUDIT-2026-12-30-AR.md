# HivePress live REST surface audit — 2026-12-30

Read-only inspection of `https://elmagdeg.com` through the connected WordPress site.

## Confirmed

1. The site's REST-visible post types include `hp_listing` (label: Listings) and `hp_listing_attribute` (Attributes).
2. `hp_listing` supports title, editor, thumbnail, autosave, likes/sharing and custom fields. Its REST-visible taxonomy is `hp_listing_category`.
3. The `hp_listing` collection query returned zero records (`total=0`, `total_pages=0`) for the connected caller's REST view, even when requesting the edit context and all statuses exposed by the listing operation.
4. The `hp_listing_category` taxonomy contains 32 terms, all returned with `count=0`.
5. Remote abilities search returned no HivePress-specific abilities. WooCommerce order/shipping abilities are explicitly `not_published` on this site.

## What this establishes — and what it does not

- HivePress is installed and registers a Listings post type.
- The REST surface available to this connected account exposes no listing records and no HivePress transaction/order API.
- The zero count is not proof that no records exist in the underlying database; the connected REST surface may omit records due to permissions, status, plugin visibility, or a different storage path.
- No evidence currently establishes a native sale/order/checkout record or a confirmed-sale event in HivePress.
- The REST bridge plugin being active does not, by itself, establish that it supports order/transaction events. Its source and registered routes still need direct inspection.

## Shipping integration decision

Do not implement a webhook from `hp_listing` creation/update. A listing is an advertisement, not proof of a completed sale or a request to ship.

Before coding an adapter, inspect the actual source of:
- `elmagd-hivepress-rest/elmagd-hivepress-rest` version 1.1.0
- `elmagd-hp-attribute-rest/elmagd-hp-attribute-rest` version 1.0.0
- `elmagdeg-shipping/elmagdeg-shipping` version 0.3.2

If the connected WordPress code surface cannot read those plugin files or their registered REST routes, obtain their source from the repository/archive or a read-only plugin export. Do not modify or replace the live plugins to discover their behavior.

A future integration needs an explicit trusted transaction/fulfilment record (stable sale ID, seller confirmation, payment/COD approval, recipient and pickup/delivery details, and consent), then signed timestamped delivery into Shipping API with replay protection and idempotency.

## Changes and deployments

No WordPress content, plugin, route, database, shipping API, Firebase, billing or Production deployment was changed by this audit.
