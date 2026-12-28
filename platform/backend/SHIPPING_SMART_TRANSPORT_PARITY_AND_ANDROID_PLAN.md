# Shipping parity with Smart Transport + Android application

## Decision and isolation
- Product: Elmagdeg Shipping (المجد للشحن), a standalone shipping/logistics product.
- Smart Transport (رحلات المجد) is a separate product. Reuse proven product behavior and test patterns only; do not share users, trip/shipment records, secrets, databases, deployment targets, or release artifacts.
- MEP is out of scope.
- This work remains on the shipping branch and is not deployed or merged automatically.

## Capability parity matrix

| Capability learned from Smart Transport | Shipping adaptation | Current evidence / gap |
|---|---|---|
| Separate customer and provider roles | Customer, carrier company, courier, merchant, admin | API has actor kinds; carrier/courier onboarding exists |
| Provider identity and document review | Carrier/courier verification, document checklist, approval/rejection, expiry/re-review | Current partner application is pending approval; document workflow needs implementation |
| Customer signup and sign-in | Customer account, carrier/courier accounts, recovery and session management | Password login/register exists; OTP and recovery need implementation |
| Eligibility-aware dispatch | Assign only active, approved, available couriers with matching service/coverage/capacity | Approved-courier list exists; availability, service zone and capacity gates need implementation |
| Live location and privacy | Courier location updates while on an active job; customer sees only the assigned shipment's permitted location; retention and consent controls | No live GPS tracking yet |
| Request lifecycle | Created → quoted/accepted → assigned → picked up → in transit → delivered/failed/returned/cancelled | Basic shipment states exist; quote/accept and policy-complete transitions need implementation |
| Offers and competing bids | Carrier/courier offers with deadlines; customer/company acceptance atomically closes competing offers | No complete offer/bid lifecycle yet |
| Notifications | In-app and push notifications for assignment, offer, status, exceptions and support | Notification read endpoint exists; delivery channels and push registration need implementation |
| Audit and support | Immutable event timeline, dispute/evidence attachments, support escalation and admin audit | Event writes exist for selected actions; full coverage needed |
| Payments and settlement | Configurable COD, delivery fees, commissions, carrier/courier settlements, reconciliation and refunds | Delivery fee/COD and optional commission hooks exist; end-to-end settlement is not complete |
| Admin operations | Approve providers, manage service zones, rates, assignments, disputes, roles and operational dashboards | Admin backend exists in part; shipping-specific controls require parity review |
| Quality gates | End-to-end role journeys, authorization matrix, concurrency/idempotency, notification and location privacy tests | 14 targeted tests pass on the current draft; this is not full product parity |

## Android application
- Deliver a dedicated Android app package (APK for controlled installation; AAB only if/when Play Store distribution is requested).
- Reuse the shipping API and the shipping UI/domain layer; never embed server secrets in the APK.
- Support Arabic RTL, secure session storage, role-specific carrier/courier screens, notifications, camera/document upload, and location permission only during an active delivery and with clear user consent.
- Add Android build/signing through CI. Keep signing keys and passwords out of the repository; release signing requires a separately controlled secret setup.
- The existing /shipping-app/ is a PWA only. It is not an Android APK and does not satisfy this deliverable.

## Implementation sequence
1. Audit every shipping endpoint and role permission; add a capability/authorization matrix.
2. Complete carrier/courier onboarding, document verification, approval and account recovery.
3. Complete eligible dispatch, availability/service zones/capacity and atomic assignment.
4. Complete quote/offer competition and shipment state machine with audit events.
5. Add consent-based active-job location, privacy/retention rules and push notifications.
6. Complete admin operations, COD/fees/commission/settlement and exception/dispute workflows.
7. Build Android app, notification/location integrations and CI APK artifact.
8. Run end-to-end tests across customer, carrier, courier, merchant and admin roles; test Android installation on a physical device.
9. Only after explicit approval: merge, configure hosting, connect the WordPress entry points, and deploy.

## Acceptance criteria
- Every role can complete its permitted journey and cannot access another role's records.
- Only approved, eligible and available couriers receive assignments.
- Accepting an offer closes all competing offers atomically.
- Every state change, assignment, offer decision and settlement adjustment has an auditable event.
- Location is disclosed only for an active authorized shipment, with consent and defined retention.
- Push notifications are tied to server-side events and do not expose private shipment data.
- Android APK installs and passes login, carrier/courier journeys, offline/network recovery, notification permission and location-permission tests.
- CI runs database migrations and end-to-end shipping tests without touching Smart Transport or MEP.