# Shipping app to isolated API compatibility gate

The existing PWA/Capacitor client in `platform/backend/public/shipping-app/app.js` must remain on its current tested contract. Do not change its API base or Capacitor deployment URL until all remaining compatibility work and deployment-gated E2E checks pass.

## Current source and CI status

| Capability | Current verified status |
| --- | --- |
| Partner registration and private documents | PWA-compatible application signup, credential-verified upload-token resume, role-specific private uploads, admin review/download, and document-gated approval exist in source and have integration coverage. Configure persistent `PRIVATE_DOCUMENTS_DIR` outside the public web root before deployment. |
| Login/logout and session inventory/revocation | Native endpoints exist. Login accepts PWA `identity` and `device_label` and returns `actor` and `token` aliases. This is not OTP/contact verification or password recovery. |
| Carrier shipment creation/listing | Legacy PWA nested sender/recipient/pickup/destination payload, package description, snake_case fee fields, mandatory idempotency key, and carrier-scoped subject adapter are implemented and covered. PWA list alias returns shipment addresses and assigned courier summary. |
| Courier dispatch and shipment lifecycle | Dispatch-profile fields, courier list/status aliases, carrier assignment alias, owner scoping, and database-enforced transitions are implemented and covered by CI. |
| Quotes and guest customer flow | Guest quote creation, offer lookup/acceptance, customer access token, tracking, and customer disputes exist in source. Existing CI covers selected customer and lifecycle paths; complete PWA actor-by-actor response/error contract verification and live E2E remain release gates. |
| Courier location | Explicit sharing start/update/stop, owner-scoped reads, expiry/clearing behavior, and terminal-state cleanup have integration coverage. |
| Disputes | Carrier/courier/customer dispute flows and admin review endpoints/UI exist in source; CI covers customer ownership/authorization and admin state transitions. Staging browser/session verification remains outstanding. |
| Notifications | Durable in-app inbox and retryable outbox worker exist and have integration coverage. Push provider delivery and device-token consent lifecycle are not implemented. |
| Store-to-Shipping inbound receiver | `POST /v1/integrations/store/events` accepts only signed `elmagdeg-store` `store.order.ready_for_shipping` events. It verifies HMAC over timestamp plus exact raw body, a five-minute timestamp window, event shape, inbox replay/conflict behavior, and one unique order-to-shipment link. Migration `008_store_order_links.sql` and CI integration tests cover the receiver. |
| WordPress/HivePress outbound sender | Not implemented or deployed. The live site audit found HivePress but no WooCommerce. No trusted transaction/confirmed-sale source has been established. A HivePress listing or inquiry must never create a shipment. The receiver test is not proof of a live store-to-shipping integration. |
| Shipping-to-WordPress callback | Outbox sender supports signed HTTPS delivery with host allowlisting, retries and dead-letter behavior, but no actual WordPress endpoint/key is configured or verified. |
| OTP/contact verification/password recovery | Not implemented. Password login remains the only active authentication method. Do not simulate OTP; select and approve an SMS provider before implementation. |
| Runtime Staging | Not available in the current connected setup. CI containers and APK artifacts are not a deployed runtime and do not prove reachable API/PWA endpoints. |

## Release gate

- Keep the existing PWA/Android client on its current contract.
- Configure persistent private document storage outside the public web root and supervise the outbox worker with retry/dead-letter alerting.
- Identify the actual HivePress sale/transaction source and define a trusted confirmed-sale/fulfilment event. Do not create shipments from listings, inquiries, unpaid orders, or unapproved seller actions.
- Implement and test the WordPress/HivePress outbound sender against the isolated receiver, then verify the reverse callback path and idempotent order/tracking updates. Do not grant shared-database access.
- Complete contract tests against actual PWA request/response/error shapes for every actor workflow, especially quote/tracking and remaining authentication flows.
- Obtain an isolated Staging runtime with independent database, private document storage, HTTPS and supervised worker; deploy PWA/API there and run end-to-end tests.
- Only after those checks pass may the PWA API base and Android staging URL be changed and a new APK built.

## Safety boundaries

No production URL, PWA client, or Android configuration has been switched to the isolated API by this branch. No Production deployment, shared-database migration, Firebase Functions, billing, or secret changes are authorized by this gate. PR #41 remains a review candidate until the release gates above are satisfied.
