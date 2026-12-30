# R88 Archive and Marketplace/Carrier Compatibility Audit — 2026-12-30

## Exact archive inspected
Library artifact:
`/Releases/Elmagd-Platform-Admin-Console-R88.zip`
SHA-256 verified locally:
`975054afc2238eca0e44ab722c07a4876294e8048d25b4ae2404e83fc36168da`
Matches the saved SHA-256 sidecar.
ZIP integrity: PASS; 275 entries; `ZipFile.testzip()` returned no corrupt member.

## What R88 actually is
The release manifest identifies R88 as a standalone Node.js API + PostgreSQL + responsive web portals. It is not a WordPress plugin package, HivePress extension, or Android Studio project.

Inspected key files:
- `backend/src/server.js`
- `backend/API_CONTRACT.md`
- `backend/tests/r53-integration-coverage.test.js`
- `R53_MARKETPLACE_AND_SHIPPING_INTEGRATION.md`
- `R88-QA-RESULT-2026-12-26.md`
- `RELEASE_MANIFEST.json`

No HivePress plugin source, `register_rest_route` WordPress adapter, AndroidManifest, Gradle project, Kotlin/Java MainActivity, Flutter `pubspec.yaml`, or React Native Android project exists in this archive.

## Marketplace and carrier functionality found
R88 contains separate API resources for:
- Marketplace stores, merchant products and customer orders.
- Carrier shipments, courier assignment and public tracking.
- Merchant and courier order status transitions.
- Carrier and courier shipment status transitions.
- Internal `service_events` records and commission accrual.
- Actor/role checks and public tracking rate limiting.

Relevant routes found in `backend/src/server.js`:
- `POST /v1/marketplace/orders`
- `POST /v1/marketplace/orders/assign`
- `POST /v1/marketplace/orders/{id}/status`
- `POST /v1/carrier/shipments`
- `POST /v1/carrier/shipments/assign`
- `POST /v1/carrier/shipments/{id}/status`
- `GET /v1/track/{trackingCode}`

Marketplace order creation and carrier shipment creation use `withIdempotency`, a payload SHA-256 check, response replay, DB transactions and internal event insertion. Marketplace order creation locks product rows and reserves stock using server-side prices.

## Important R88 defects / limitations
1. **Checkout price snapshot defect:** the archived `backend/src/server.js` uses `unit_price:unit` although the computed variable is `unitCents`. This can throw a ReferenceError during marketplace order creation. The Library contains `r88_unit_price_fix.patch`, which changes the snapshot to `unit_price:unitCents/100` and adds a regression test. That patch is separate and is NOT included in the R88 ZIP inspected here. Do not use R88 checkout as-is.
2. **Integration tests were skipped:** R88 QA records 205 passed, 0 failed, 1 skipped; the skipped test is the PostgreSQL integration suite because `TEST_DATABASE_URL` was not configured. The R53 end-to-end order/carrier flows are therefore not proven against PostgreSQL by that QA run.
3. **Status/event atomicity:** the inspected order/shipment status handlers update the record and then insert `service_events` via separate pool queries without one encompassing transaction. A failure between the two can leave a state change without its corresponding event.
4. **No outbound integration outbox:** `service_events` is an internal event/audit table, not a signed, retryable, idempotent webhook delivery mechanism. The archive contains no WordPress/HivePress inbound adapter or event relay to the separate Shipping API.
5. **No live deployment evidence:** R88 QA states no database was created/modified and no Render deployment or live health check occurred.

## Relationship to the current Shipping API project
R88 is a historical/parallel combined platform backend with mobility, marketplace and carrier delivery in one Node.js/PostgreSQL application. The current Shipping API workline is intentionally isolated from the Smart Transport backend and has its own PostgreSQL schema and outbox/inbox design.

Therefore:
- Do not copy R88's shared database or mobility components into the isolated Shipping API.
- Do not treat R88's `carrier_shipments` as the current Shipping API's shipment store.
- Do not build a HivePress adapter from R88; it has no HivePress code.
- R88 can be used as a behavioral reference for merchant order creation, stock reservation, courier assignment and shipment tracking, after its checkout defect and transaction gaps are resolved in a separate workcopy.

## HivePress source recovery result
The full Library ZIP inventory (1,116 ZIP artifacts) was scanned by filename. No HivePress-named plugin archive or WordPress plugin source package was found among those ZIPs. Exact Library searches for both installed plugin names surfaced the platform status report, but not source files.

This is a bounded result, not proof that no source exists in any external backup or unindexed storage. The installed live plugin inventory still confirms the two plugins are active, but the current connected WordPress tools expose plugin metadata rather than arbitrary plugin PHP source.

## Safe next step
Continue searching the remaining non-ZIP Library artifacts and known WordPress backup/export records for the exact plugin source or a full site backup. Until source is recovered, do not replace either HivePress plugin, do not create a speculative substitute, and do not change Production. Keep the current Shipping API isolated; no Firebase Functions, paid hosting, database migration, or deployment is authorized by this audit.


## Additional WordPress export search
The Library inventory also contains two WordPress XML exports dated 2026-12-23:
- `WordPress.2026-12-23.xml`
- `WordPress.2026-12-23(1).xml`

The materialized copy identifies itself as a WordPress eXtended RSS (WXR) export and explicitly states it contains posts, pages, comments and categories, not a complete site backup. Exact text searches in both XML files for `Elmagd HivePress REST Bridge` and `hivepress` returned zero matches. These exports therefore do not supply the missing PHP plugin source and cannot be treated as full site backups.

The Library ZIP inventory contains 1,116 ZIP artifacts; the filename scan found the platform R1–R88 archives and the standalone shipping plugin packages, but no HivePress-named plugin ZIP. This narrows the recovery gap to a separate source archive, a full filesystem backup, or an accessible repository/hosting backup not represented by the currently indexed Library artifacts.


## Newer archived baseline recovered: R90
A later R90 archive was recovered from the isolated GitHub branch `recovery/r90-bridge-20261226` using its existing archive-verification workflow.

- Workflow run: `51940817045`, completed successfully.
- Artifact: `Elmagd-Platform-Admin-Console-R90-recovery` (artifact ID `17908992150`).
- Nested R90 ZIP size: 251,618 bytes; 283 entries; `ZipFile.testzip()` passed.
- SHA-256: `3132d65535d780fd934a8e807c5d18355d3c0312bf41dac02da739116a4afc36`, matching the R90 sidecar and the workflow's expected checksum.

### R90 compared with R88
R90 is the newer combined Node.js/PostgreSQL platform baseline. It includes:
- The R89/R90 marketplace unit-price correction: order item snapshots now use `unitCents/100`; the R88 `unit_price:unit` defect is covered by `r88-unit-price-regression.test.js`.
- A shared `withTransaction` helper with BEGIN/COMMIT/ROLLBACK and connection release.
- Atomic record-state + `service_events` + commission handling for mobility, marketplace orders and carrier shipments.
- Atomic courier assignment and marketplace catalog create/update audit writes; merchant product update locks and re-checks ownership.
- Commission accrual protected by a savepoint.

R90's own QA report records 220 total / 219 passed / 0 failed / 1 skipped. The skipped case is still PostgreSQL integration because `TEST_DATABASE_URL` was not configured. The report explicitly says no PostgreSQL database, deployment, live health check, real rollback/concurrency test or Docker build was performed. R90 is therefore a stronger software package than R88, not a deployed/production-approved service.

### R90 does not close the WordPress/HivePress bridge gap
The R90 archive is still a Node.js/PostgreSQL application with combined mobility, marketplace and carrier delivery. It contains:
- no HivePress or WordPress plugin source;
- no `register_rest_route` or `hp_listing` integration;
- no `integration_outbox` or outbound webhook relay;
- no Android native project or APK.

Its `service_events` table is an internal event/audit log, not a delivery outbox for WordPress or the separate Shipping API. It cannot be used as proof that HivePress orders automatically create isolated Shipping API shipments.

R90 includes a draft Render staging blueprint, but it has not been applied. It is explicitly excluded from the current plan: no Render resource creation or paid/external hosting is authorized.

## Updated recovery conclusion
R90 is the latest recovered combined-platform ZIP found in the inspected GitHub recovery branch, but neither R88 nor R90 is the missing HivePress plugin source. The exact two active WordPress plugin PHP sources remain unrecovered from the current Library/GitHub artifacts. Keep the current isolated Shipping API and the WordPress Production plugins unchanged until the actual plugin source or a complete filesystem backup is found.
