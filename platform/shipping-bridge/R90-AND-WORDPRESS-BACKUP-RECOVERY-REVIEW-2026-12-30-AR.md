# R90 + WordPress Backup Recovery Review — 2026-12-30

## Additional Library artifacts inspected
- `/WordPress.2026-12-23.xml`
- `/WordPress.2026-12-23(1).xml`
- `/Releases/Elmagd-Platform-Admin-Console-R90.zip`
- `/Releases/Elmagd-Platform-Admin-Console-R90-recovery.zip`

The WordPress XML exports were searched for the exact HivePress bridge names and generic `hivepress`; no matches were returned. These are WordPress content exports, not complete wp-content/plugin backups, so they cannot contain or prove absence of plugin PHP source.

The R90 ZIP is intact (283 entries) but contains no PHP files, HivePress, WordPress plugin, AndroidManifest, or Android project. The recovery ZIP contains one archive entry and no HivePress/Android source.

## R90 package state
R90 QA report states:
- `npm run check`: pass.
- `npm test`: 220 total, 219 passed, 0 failed, 1 skipped.
- `npm run release-check`: pass.
- `npm run migrate:plan`: read-only pass, 13 migrations.
- PostgreSQL integration skipped because `TEST_DATABASE_URL` was not configured.
- No database connection/migration, service provisioning, deployment, or live health check was performed.

R90 includes the R89 marketplace unit-price correction and atomic catalog audit work. The checkout snapshot defect recorded against R88 is not present in the R90 release notes.

## Remaining code-level risks observed in R90
This is an archive inspection, not a new runtime test:
1. Marketplace order and carrier shipment state handlers update their state and then insert `service_events` within a transaction wrapper; these paths use `withTransaction`, which provides atomicity in the code path.
2. R90 does not implement a signed, retryable, replay-protected WordPress/HivePress webhook adapter or a bridge to the isolated Shipping API.
3. R90 is a combined Node/PostgreSQL platform containing mobility, marketplace and carrier delivery. It is not interchangeable with the separate current Shipping API workline and must not be merged into it without an explicit architecture decision.
4. PostgreSQL integration and real concurrency/rollback behavior remain unverified because the database integration suite was skipped.

## HivePress source recovery status
The Library inventory scan covered 1,116 ZIP artifacts and 580 non-ZIP files. No HivePress plugin ZIP/source package or Android source project was identified by filename. The only WordPress exports found were the two XML files above; neither contains the exact plugin name or generic HivePress text in indexed content.

GitHub repository and code searches across the connected Elmagd repositories did not locate the source of:
- `Elmagd HivePress REST Bridge 1.1.0`
- `Elmagd HivePress Attribute REST Support 1.0.0`

The live WordPress plugin inventory confirms both are installed and active, but connected WordPress tools currently expose plugin metadata, not arbitrary plugin PHP source. Therefore their internal routes, hooks, permission callbacks, and data transformations remain unaudited.

## Android source recovery
No native Android project was found in the inspected R88/R90 archives or the inspected primary repository trees. The existing `platform/backend/shipping-android` Capacitor wrapper is not evidence of the original Android app and must not replace it.

## Decision
- Keep Production untouched.
- Keep the current isolated Shipping API and Smart Transport systems separate.
- Do not fabricate HivePress endpoints or replace the two active plugins without their actual source and a safe rollback package.
- Do not substitute the Capacitor wrapper for the original Android app.
- Continue only when a source backup/repository containing the actual plugin/app code is found; no Firebase Functions, paid hosting, deployment, or Production mutation is authorized.
