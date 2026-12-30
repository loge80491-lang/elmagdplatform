# PWA ↔ Shipping API contract delta — focused source comparison — 2026-12-30

## Scope
Static source-to-source comparison of:
- `platform/backend/public/shipping-app/app.js`
- `platform/backend/public/shipping-app/index.html`
- `platform/shipping-api/src/server.js`
- `platform/shipping-api/CLIENT_MIGRATION_GATE.md`

No endpoint was called against a live service. No tests were rerun. No runtime compatibility is claimed.

## Confirmed matching route families in source
The API source contains matching route handlers/aliases for the PWA's currently active carrier/courier flows:
- Authentication login/logout/session inventory and session revocation.
- Partner application creation, credential-verified upload-token recovery, and private document upload.
- Carrier shipment creation with the legacy PWA payload adapter and required Idempotency-Key.
- Carrier/courier shipment lists, courier eligibility, assignment, dispatch profile, and carrier legacy status updates.
- Carrier quote request discovery, quote offer submission, and carrier offer history.
- Notification inbox/read state.
- Courier location start/stop and carrier location read.
- Partner dispute creation.
- Public tracking API exists at `GET /v1/tracking/:trackingCode`.

This is static route presence and documented compatibility coverage, not proof of deployed or live end-to-end behavior.

## Explicit remaining gaps
1. **Marketplace fulfilment is not implemented in the isolated Shipping API.** PWA source retains a click handler for `POST /v1/marketplace/orders/:id/status`, but the API source has no matching route. The courier order panel is hidden by the PWA refresh flow, so this dormant handler must not be exposed until a signed, timestamped, replay-protected and idempotent store/marketplace bridge is delivered.
2. **OTP/contact verification/password recovery are absent.** The existing client still uses password login; no SMS provider or challenge/recovery endpoints are active.
3. **Push notifications are absent.** The durable in-app notification inbox/outbox exists, but no push provider is configured.
4. **Customer dispute submission and dedicated admin dispute UI remain absent.** Current PWA exposes partner dispute creation only.
5. **Guest quote experience is not represented in the inspected carrier/courier PWA.** API has customer quote create/read/accept routes, but those are a separate customer-side client flow and need their own screen and exact response contract tests.
6. **Tracking URL integration remains separate.** PWA links to `/track?code=...`; API source provides `/v1/tracking/:trackingCode`. A web route/page or explicit adapter must be verified; static source review did not establish that the website's `/track` page is deployed and wired to this API.
7. **Quote contract coverage is not fully closed.** Carrier quote list and offer endpoints exist, but the migration gate still calls out direct verification of some quote response shapes. Source review alone does not replace those tests.

## Safe next implementation order
1. Keep the existing PWA API base and Android URL unchanged.
2. Finish exact contract tests for carrier quote list/offer submission/history and customer quote create/read/accept.
3. Keep marketplace order UI hidden until the signed event bridge and matching shipment-side state contract exist.
4. Build customer tracking page adapter and test it against the privacy-limited tracking response.
5. Implement OTP/recovery only after selecting and configuring an SMS provider; do not simulate OTP locally.
6. Add push only after selecting a provider and defining consent/token lifecycle.
7. After these gates, configure isolated Staging API/database, persistent private document storage and supervised outbox worker; only then switch a Staging client and build a new APK.

## Safety / change record
- Static inspection only; no live API requests or production writes.
- No Firebase Functions invoked.
- No billing, secrets, Firebase project, or Production changes.
- No deployment and no PR merge.
- PR 41 remains Draft and open.
