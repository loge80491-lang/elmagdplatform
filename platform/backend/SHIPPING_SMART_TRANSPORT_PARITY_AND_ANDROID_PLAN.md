# Shipping parity with Smart Transport + Android application

## Product isolation and release controls
- Product: Elmagdeg Shipping (المجد للشحن), a standalone shipping/logistics product.
- Smart Transport (رحلات المجد) is separate. Reuse proven product behavior and test patterns only; never share users, shipment/trip records, secrets, databases, deployment targets, or release artifacts.
- MEP is out of scope and must not be inspected or modified.
- Work stays on `work/shipping-atomic-lifecycle-r1` and Draft PR #23. No merge, WordPress changes, production deployment, paid hosting, or payment execution without explicit approval.

## Current implemented capabilities

| Capability | Current implementation |
|---|---|
| Roles | Customer, carrier, courier and admin API roles; partner approval is checked server-side at login. |
| Device sessions | Carrier/courier logins issue per-device JWT sessions backed by `actor_sessions`; shipping operator API requests require an active, unexpired, non-revoked session. The PWA lets carriers/couriers list sessions, revoke a selected device, or log out the current device. Password changes revoke prior sessions and issue a replacement. Legacy mobility/customer tokens remain compatible. |
| Shipment lifecycle | Shipment creation, assignment and status/event writes are transactional; failures roll back the state update. |
| Dispatch eligibility | Approved courier, explicit availability, configured service zones and active-shipment capacity are checked before assignment; verified couriers with expired or unreviewed driving/vehicle licences are excluded. |
| Shipping quote competition | Customer quote requests, one offer per carrier, customer comparison and acceptance; acceptance creates one shipment and atomically declines competing offers. Customer cancellation closes outstanding offers. Requests expire after 24 hours; late offers/acceptance are rejected and outstanding offers are closed. |
| Tracking | Random 128-bit tracking code, public lookup rate limit and no-store response; private location is not exposed through public tracking. |
| Live location | Courier explicitly starts browser location sharing for an assigned active shipment; customer/awarding customer and assigned carrier can view it; courier can stop; stale coordinates are cleared after two minutes and terminal states clear them. |
| Disputes | Customer/carrier/courier can open a shipment dispute if they are linked to that shipment. Admin can move it to review, resolve or reject it. Dispute history is append-only. |
| Commission | Existing immutable commission ledger snapshots are created after completed delivery only when an explicit commission rate exists. No assumed rate is applied. |
| Carrier settlement register | Admin can prepare a carrier settlement record from a delivered shipment's commission ledger provider-net amount, then record an external payment reference or void the prepared record. Settlement history is append-only. This is an accounting record only: the API does not transfer money, collect COD, or pay a courier. |
| Admin review | Admin dashboard shows quote requests, disputes, manual carrier settlement records and private carrier/courier document review. |\n| Partner document verification | Pending carrier/courier applications receive a one-time 48-hour upload token that can be safely reissued after checking the application ID, registered contact and password. The Arabic PWA accepts PDF/JPEG/PNG files up to 4 MiB each, with a 12-file cap. Files use generated names, restrictive permissions and private storage outside the public root. Admin-only no-store downloads and append-only review events are provided. Carrier approval requires accepted commercial register, tax card and representative ID; courier approval requires accepted national ID, driving licence and vehicle registration. Driving/vehicle licence expiry dates are mandatory, expired files are rejected, and expired verified licences remove couriers from dispatch eligibility. The eventual isolated host must set persistent `PRIVATE_DOCUMENTS_DIR`. |
| PWA | Arabic RTL shipping PWA for carrier and courier workflows, including new-partner private document upload; customer portal exposes quote acceptance, tracking/location view and dispute entry. Static shell only is cached; private API data and bearer tokens are not persisted by the service worker. |

## Database and verification scope
- Ordered migration sequence currently includes `schema.sql` and migrations `002` through `022`.
- Migrations `016_shipping_disputes.sql`, `017_shipping_settlements.sql`, `018_partner_document_verification.sql`, `019_shipping_quote_expiry.sql` and `020_partner_document_expiry.sql` add dispute, settlement, private partner verification, quote expiry and partner document expiry records.
- Integration tests cover role ownership, quote competition and expiry, consent-based location, dispute review/resolution, settlement preparation, private document upload/review/approval, invalid/expired document rejection and dispatch exclusion for expired licences.
- CI must pass syntax checks, all migrations on a disposable PostgreSQL database, unit/contract tests, integration tests and migration-plan output before the branch is considered verified.
- Passing CI does not mean a live database has been migrated or a real payment has been made.

## Remaining product work
1. Automated document-expiry reminders, periodic re-verification, retention/deletion policy and document expiry dates for additional company records.
2. OTP verification, account recovery and device/session management.
3. Server-triggered in-app and push notifications for quote offers, assignment, status changes, disputes and exceptions.
4. Expand dispatch matching beyond current availability/zones/capacity: pickup/destination service polygons, workload fairness, acceptance windows, reassignment and exception handling.
5. Define and approve the commercial policy before implementing courier compensation, COD remittance, carrier payout cycles, fees, refunds, chargebacks or reconciliation. Do not infer a courier share from the carrier commission ledger.
6. Dispute evidence upload with private access controls, escalation deadlines and full customer/partner dispute views.
7. Quote expiry, withdrawal/edit rules and operational pricing/rate cards.
8. Android: the current dedicated APK is a debug Capacitor/WebView shell pointed at the shipping PWA. Native push, secure native storage, camera/document capture, offline/network recovery, signing and physical-device acceptance testing remain. Do not call it a production-ready native app.
9. Full end-to-end acceptance across customer, carrier, courier and admin roles, including concurrency, stale sessions, access-control matrix and real device/network testing.

## Authentication foundation added (migration 021)
- Added `021_auth_verification_challenges.sql` and registered it as migration 21.
- Challenge records store only SHA-256-sized hashes for the destination and code, never plaintext OTP values.
- Purpose and channel are constrained; challenges have expiry, bounded attempts, one-time consumption and invalidation fields, plus indexes for active challenge lookup and expiry cleanup.
- This is database groundwork only. OTP delivery, code generation/verification endpoints, recovery workflow, and UI are not yet enabled. No SMS/email provider is configured, and no OTP is claimed to have been sent.
- Next auth steps: implement provider interface with a fail-closed unconfigured default, atomic challenge issuance/verification and resend invalidation, then recovery flow and session/device inventory with revocation. Add end-to-end tests before enabling any channel.

## Android application boundary
- Dedicated application ID: `com.elmagdeg.shipping`.
- Never embed server credentials in the APK.
- Current debug APK is a staging artifact only. It requires an isolated shipping API deployment and validated base URL before any operational use.
- Release signing secrets must remain outside the repository. AAB/Play Store work is deferred until explicitly requested.

## Next implementation order
1. Add automated document-expiry reminders, periodic re-verification and evidence retention policy.
2. Implement OTP verification, account recovery and session/device management.
3. Implement push notification delivery and event-to-recipient routing.
4. Finalize approved financial policy, then build courier compensation/COD reconciliation without mixing it with Smart Transport.
5. Complete native Android features and physical-device acceptance.
6. Only after explicit approval: select hosting, provision isolated shipping API/database, validate endpoint URLs, merge, connect WordPress entry points and deploy.

## Safety and acceptance
- Every role can only view or act on its own permitted records.
- Only approved and eligible couriers can receive assignments.
- Exactly one offer can win; competitors close atomically.
- Every material state transition has an auditable event.
- Location is opt-in, shipment-scoped, time-limited and absent from public tracking.
- Settlement records are auditable and do not claim money moved without an externally supplied reference.
- CI and disposable PostgreSQL tests must pass without touching Smart Transport or MEP.


## OTP implementation progress (2026-12-28)
- Added `src/auth-challenges.js` with provider-injected challenge issuance and verification primitives. It generates six-digit codes with a cryptographic RNG, stores keyed HMAC digests only, invalidates prior active challenges for the same purpose/channel/destination, bounds expiry to 60–600 seconds, and verifies under a row lock with single-use consumption and a five-attempt limit.
- Delivery is fail-closed: issuance refuses to run unless an explicit delivery adapter and a 32-character `AUTH_CHALLENGE_PEPPER`-equivalent secret are supplied. Delivery failures invalidate the challenge. No default SMS/email service, fixed OTP, debug bypass, or plaintext logging was added.
- Added unit tests for digest handling, missing provider rejection, request validation, malformed-code rejection and atomic single-use verification.
- Important boundary: this is a tested service foundation only; it is not yet wired into `/v1/auth/login`, registration, password recovery or the PWA. Existing password login remains unchanged. No OTP channel is active and no message is sent by the application today.
- Next: connect the service to explicit OTP endpoints and a selected provider only after the provider contract/configuration is approved; then add account recovery and session/device revocation workflows. Verify the full suite on the updated branch before claiming CI success.


## Device-session implementation progress (2026-12-28)
- Added migration `022_actor_sessions.sql` with actor-owned sessions, bounded device labels, user-agent hashes, expiry and revocation timestamps.
- Shipping carrier/courier JWTs include a validated session ID; these operator API requests require an active, unexpired and non-revoked device session. Mobility/customer legacy tokens remain compatible and are not routed through the shipping session gate.
- Customer registration and password login create a stored one-hour device session. The API exposes `GET /v1/auth/sessions`, `POST /v1/auth/sessions/:id/revoke`, and `POST /v1/auth/logout`.
- Password changes increment the actor token version, revoke every prior session and issue a replacement session for the current device.
- The PWA device-management panel is wired to the session APIs. Physical-device UX and native secure-storage acceptance remain pending. Carrier/courier users must log in again after deployment because their older JWTs do not contain a session ID; legacy mobility/customer tokens remain compatible.
- Added contract tests for migration order, session schema, JWT session binding, shipping-only active-session enforcement, legacy mobility/customer token compatibility, revocation and password-change behavior.
- Shipping CI passed on commit `261242bed04efc45d770e3054c45575f09d77782`: syntax checks passed, migrations `schema.sql` + `002–022` applied to disposable PostgreSQL, migration plan completed, and 252 shipping/shared-security tests passed with 0 failures. The shipping workflow runs serially and excludes the cross-product `postgres.integration.test.js` suite to keep Smart Transport integration out of this release.
- CI run: https://github.com/loge80491-lang/elmagdplatform/actions/runs/52375924544


## OTP hardening follow-up (2026-12-28)
- OTP issuance now takes a PostgreSQL transaction-scoped advisory lock per purpose/channel/destination hash before invalidating older challenges and inserting a new one. This serializes concurrent requests for the same contact so only the newest challenge remains active.
- After provider delivery returns, the service requires the database to successfully mark the challenge as sent. If activation fails, the challenge is invalidated and the request fails closed rather than returning a usable challenge.
- Added tests for advisory-lock use and delivery/activation failure. This remains provider-injected groundwork only; no real SMS/email adapter, endpoint or account recovery UI is enabled.


## Password recovery foundation audit (2026-12-28)
- Added `src/password-recovery.js` as an atomic service foundation. It locks the matching, sent, unexpired `password_recovery` challenge; checks the HMAC code digest; applies the existing password hashing function; increments `actors.token_version`; consumes the challenge; and revokes the actor's existing device sessions in the same PostgreSQL transaction.
- The service is **not yet wired to an HTTP endpoint or PWA screen**. No OTP delivery provider is configured, so the recovery flow is not available to end users and must not be represented as active.
- The dedicated test-file write was not accepted by the repository tool. Do not treat the service as independently tested; add tests through the normal repository development workflow before connecting it to a route.
- Confirmed that the shipping server currently has no password-recovery route. Existing password login remains unchanged.
- Verified CI run `52376432486` on commit `93bdd503cb6d164dce3b2d225cc48bd6e57b9cd1`: workflow completed successfully; syntax checks, all 22 migrations on disposable PostgreSQL, the migration plan, and 253 shipping/shared-security tests passed (0 failed). This validates the committed suite, **not** the untested password-recovery module.
- CI run: https://github.com/loge80491-lang/elmagdplatform/actions/runs/52376432486

## Notification and Android boundary audit (2026-12-28)
- Shipping PWA currently refreshes in-app notifications by polling the authenticated `/v1/notifications` endpoint while visible, every 30 seconds, and on reconnect/return to the foreground. This is not push delivery.
- The shared notifications endpoint filters carrier-delivery events through shipment/quote participation checks. Keep any future shipping push subscriptions and delivery records scoped to shipping roles and shipment participants; do not alter Smart Transport notification behavior as part of this work.
- Android remains a Capacitor WebView wrapper for the shipping PWA. Native secure storage, push registration, camera/document capture, offline recovery, signing and physical-device acceptance remain incomplete.


## Shipping notification isolation hardening (2026-12-28)
- Added authenticated `GET /v1/shipping/notifications`, restricted to carrier/courier sessions and returning only `carrier_delivery` events for shipments or quote records the signed-in actor participates in.
- The endpoint returns `no-store` and does not expose mobility, marketplace, project or unrelated platform activity.
- Updated the shipping PWA to consume the shipping-only endpoint; the existing shared `/v1/notifications` endpoint and its other product behavior remain unchanged.
- Added contract tests for role restriction, participant scoping, no-store response and PWA endpoint usage.
- This improves in-app notification isolation; it is not web push. Push subscription storage, VAPID/provider configuration, delivery retries and device registration remain pending and require a selected delivery approach.


## Shipping notification isolation verification (2026-12-28)
- Verified commit `c8e8b1035d2682b7ca8418379d0b2445ea3892f6` with successful Shipping atomic lifecycle CI.
- Syntax checks passed; all 22 migrations applied to disposable PostgreSQL; migration plan completed; **255 tests passed, 0 failed**.
- CI run: https://github.com/loge80491-lang/elmagdplatform/actions/runs/52378884625
- A dedicated Android debug APK was built from commit `af61491c05597dc8515ea37928bc7144a3e584d9`, which includes the shipping-only notification endpoint integration in the PWA.
- Artifact: `elmagdeg-shipping-android-staging-debug`, 3,710,529 bytes, SHA-256 `79b2b781d95982218537bb4cd4a46b09e726f69378e2688ea15c01a476baa1b5`.
- Android run: https://github.com/loge80491-lang/elmagdplatform/actions/runs/52378865591
- This remains a debug Capacitor/WebView wrapper, not a signed production Android release. Web Push remains unconfigured and is not claimed as delivered.
