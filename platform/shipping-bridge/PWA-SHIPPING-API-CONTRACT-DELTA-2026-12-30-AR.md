# PWA ↔ Shipping API contract delta — corrected source comparison — 2026-12-30

## Scope
Reviewed current branch source:
- `platform/backend/public/shipping-app/app.js`
- `platform/backend/public/shipping-app/index.html`
- `platform/backend/public/shipping-app/quote.js`
- `platform/backend/public/shipping-app/quote.html`
- `platform/backend/public/shipping-app/track.js`
- `platform/backend/public/shipping-app/track.html`
- `platform/backend/public/shipping-app/admin-disputes.js`
- `platform/backend/public/shipping-app/admin-disputes.html`
- `platform/shipping-api/src/server.js`

This is a static source/route comparison. It does not prove that the PWA or API is deployed, that endpoints are reachable, or that live end-to-end behavior works.

## Confirmed implemented in source (not live-deployment claims)

### Carrier and courier PWA
- Password login, logout, session listing and revocation.
- Partner application submission, credential-verified upload-token recovery, private document upload.
- Carrier shipment creation with an idempotency key.
- Carrier/courier shipment lists, courier eligibility, assignment, dispatch profile and status transitions.
- Carrier quote-request discovery, quote-offer submission and offer history.
- In-app notification inbox/read state.
- Courier location sharing start/stop and carrier-side location viewing.
- Partner/courier shipment dispute submission.

### Customer quote and tracking pages
- `quote.html` / `quote.js` implement guest quote request creation, access-token-based offer lookup, offer acceptance, shipment creation/tracking link, and customer dispute creation/history.
- API source contains matching customer quote create, offer-list, accept and dispute routes.
- `track.html` / `track.js` call `GET /v1/tracking/:trackingCode`; the page uses the privacy-limited tracking response and displays tracking events.
- The source paths are under `/shipping-app/`. This does not establish that the website currently serves those files.

### Admin dispute review
- Dedicated `admin-disputes.html` / `admin-disputes.js` page exists.
- API source includes admin dispute listing and review transitions, with admin-role checks and transactional event recording.
- This is source presence only; no live admin session or deployed review operation was exercised.

## Remaining gaps and blockers

1. **Store-to-Shipping integration is only partially implemented.** The API now has `POST /v1/integrations/store/events`, which accepts signed `elmagdeg-store` `store.order.ready_for_shipping` events, verifies the exact raw-body HMAC and timestamp, rejects replay/conflicting payloads, and creates one linked shipment transactionally. Its integration test covers signature rejection, stale timestamps, replay, duplicate order linking, and payload conflicts. However, no WordPress/HivePress sender is implemented or deployed, no verified HivePress paid/confirmed-sale hook has been identified, and the outbound callback receiver/secret is not configured. Therefore this is not a live marketplace fulfilment bridge. The separate `/v1/marketplace/*` REST routes remain explicitly closed with 404 and the courier marketplace panel remains hidden. Do not create shipments from listings, inquiries, or unconfirmed orders.
2. **OTP/contact verification/password recovery are absent.** Current PWA login is password-based; no SMS provider or challenge/recovery routes are active. Do not simulate OTP.
3. **Push notifications are absent.** Durable in-app notification/outbox code exists, but no push provider/token-consent lifecycle is configured.
4. **Runtime Staging remains unavailable in the current connected setup.** The connected WordPress site is self-hosted/Jetpack rather than Atomic/Flex and the staging-site operation reported that hosting features are not active. Hostinger hosting-management actions are not exposed in the current tool connection. Therefore no deployed PWA/API runtime or live E2E verification can be claimed.
5. **Exact quote and tracking contract coverage must be judged from the current CI evidence and the test source.** Static route matching alone is not a substitute for live end-to-end testing. Avoid repeating already-passing tests; identify only uncovered response/error branches if further test work is needed.

## Safe next sequence
1. Keep the Android Capacitor URL and API base unchanged until the `/shipping-app/` PWA and isolated API are actually deployed and verified on Staging.
2. Preserve the guest quote, tracking, customer-dispute and admin-dispute source already present; do not rebuild those features as if missing.
3. Keep marketplace order fulfilment hidden pending the signed bridge and source/contract tests.
4. Select an SMS provider before implementing OTP and recovery; select a push provider before implementing push.
5. Only after Staging hosting/runtime is available, configure an isolated API/database, private document storage outside the public webroot, and a supervised outbox worker; then run the deployment-gated E2E suite and build a new APK against the verified Staging route.

## Safety / change record
- Static source review only; no live API calls or production writes in this audit.
- No Firebase Functions invoked.
- No billing, secrets, Firebase project, or Production changes.
- No deployment and no PR merge.
- PR 41 was merged into `main` as commit `7ddb384fe1258eb609f69c51523a46472b456c22`. This document correction is isolated on a new documentation branch and does not change runtime code.
