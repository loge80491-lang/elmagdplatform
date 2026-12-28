# Shipping app to isolated API compatibility gate

The existing PWA/Capacitor client in `platform/backend/public/shipping-app/app.js` still targets the
shared backend contract. Do not change its API base or Capacitor deployment URL until the following
capabilities are available and integration-tested in the isolated Shipping API.

| Existing client capability | Existing client route family | Isolated API status |
| --- | --- | --- |
| Partner applications and resumable private document upload | `/v1/partners/applications...` | Not yet implemented; admin review exists, but application/upload-token and private object storage do not |
| Login/logout and session inventory/revocation | `/v1/auth/login`, `/v1/auth/logout`, `/v1/auth/sessions...` | Login/logout implemented; list/revoke-other-sessions not yet implemented |
| Carrier shipment creation and listing | `/v1/carrier/shipments...` | Implemented under `/v1/shipments` with idempotency |
| Courier dispatch profile and availability/zones/capacity | `/v1/courier/dispatch-profile` | Assignment reads availability/capacity; profile read/update API not yet implemented |
| Courier assigned shipments and state updates | `/v1/courier/shipments...` | Listing and atomic state updates implemented under `/v1/shipments` |
| Carrier assignment and eligible courier list | `/v1/carrier/shipments/assign`, `/v1/carrier/couriers/eligible` | Atomic assignment implemented; eligible-courier discovery endpoint not yet implemented |
| Quote requests and offers | `/v1/shipping/quote-requests`, `/v1/carrier/shipping-quote-*` | Not yet implemented |
| Shipping notifications | `/v1/shipping/notifications` | Outbox writes exist; delivery worker and inbox API not yet implemented |
| Store/marketplace order fulfilment | `/v1/marketplace/orders`, `/v1/courier/orders` | Must be bridged by signed idempotent integration events; no direct shared-database access |

## Release gate

- Keep the existing PWA/Android client on its current tested contract for now.
- Implement the missing Shipping-only API routes and private document storage integration.
- Add contract tests that exercise the actual PWA request payloads and response shapes.
- Verify signed marketplace fulfilment events without granting Shipping access to shared schemas.
- Only then update the PWA API base and build a new Android staging artifact.

No production URL, PWA client, or Android configuration has been switched to the new API by this branch.
