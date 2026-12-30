# Archived WordPress shipping plugin source audit — 2026-12-30

## Source located

The Library archive `Elmagd-All-Releases-Preservation-2026-12-25.zip` was materialized read-only and verified:
- Outer ZIP: 37 entries; CRC test passed.
- Contains seven nested `Elmagdeg Shipping` candidate ZIPs under `03-hvac-shipping-candidates/`.
- Three 0.3.2 files are byte-identical (SHA-256 `deea781c9cf45a231fb48b8682b6696547413beb3c740b13cdaabd8ad898d818`).
- 0.3.4 nested ZIP SHA-256: `68e269a9d7413471072c2b8d8c3d1cc3933bb5d1c0937eca3bfc00775a455ff9`.
- Nested ZIP CRC tests passed.

## 0.3.2 source findings

The plugin source is present: `elmagdeg-shipping.php`, `includes/class-elm-shipping.php`, `readme.txt`.
The class registers WordPress admin-post handlers for manual shipment creation, status changes, courier create/update/toggle and courier assignment. It owns shipment, event and courier tables and public tracking by tracking code.

Source scan found no:
- `register_rest_route` / `rest_api_init` route registration;
- HivePress integration or `hp_listing` hooks;
- WooCommerce order hooks;
- outbound/inbound webhook or HTTP bridge;
- automatic marketplace order-to-shipment conversion.

Thus the archived 0.3.2 plugin is a manual WordPress shipping admin/tracking plugin, not a HivePress marketplace connector.

## 0.3.2 → 0.3.4 source delta

0.3.4 adds assigned courier name/phone snapshots, schema verification for required columns and InnoDB, phone and money validation, transactional create/assign/status updates with rollback when event insertion fails, and hides event notes from public tracking. It still has no REST/HivePress/WooCommerce/webhook integration.

## Consequence

The previous blocker is now narrower and evidence-based:
- The Shipping plugin source is available and has been inspected.
- The custom HivePress REST Bridge source is not included in this preservation archive (the archive contains only the shipping candidate set in this area).
- Do not mistake the Shipping plugin's admin-post actions for a public API.
- The next adapter must be designed only after locating the actual HivePress Bridge plugin source or its registered route definitions.

No source archive was modified, no live WordPress plugin was changed, and no deployment or Firebase operation was performed.
