# Mobility service implementation status — R98

## Source branch
- Repository: `loge80491-lang/elmagdplatform`
- Branch: `ops/export-r90-source`
- Validated commit: `b447004c7d7944115e1d6693a227cf1772e9be67`
- Source location: `recovered/Elmagd-Platform-Admin-Console-R90/backend/`

## Implemented in the recovered backend

- **R91 — captain presence:** authenticated online/offline state, coordinate validation, last-seen heartbeat, and freshness window.
- **R92 — nearest dispatch:** nearest approved online captain receives one expiring offer at a time; rejection, timeout, or going offline advances to the next eligible captain; acceptance is transactional.
- **R93 — route quote and pricing:** OSRM-compatible routing returns road distance and duration; admin-configured base/km/minute/minimum formula; quote displayed before trip creation and stored on the trip.
- **R94 — pickup verification:** six-digit code encrypted at rest, shown only to the rider, expires after 30 minutes, and is consumed after successful captain verification. Direct start-state bypass is blocked.
- **R95 — cash and ratings:** cash receipt confirmation by assigned captain after completion; commission accrual only after cash is marked paid; one rating per participant.
- **R96 — cancellation and incidents:** reasoned rider cancellation, captain cancellation with automatic redispatch, and emergency/safety incident reporting with admin acknowledgement and resolution.
- **R97 — in-app notifications:** authenticated participant-scoped event polling every 12 seconds with client-side deduplication. This is polling, not push delivery.
- **R98 — live location contract:** rider tracking reads the same latitude/longitude/update fields returned by the captain location endpoint; rider portal polls active trip location every 15 seconds and links to a map.

## Required runtime configuration

- `DATABASE_URL`
- `JWT_SECRET`
- `OSRM_BASE_URL`: an operator-managed OSRM-compatible HTTPS routing endpoint.
- Apply migrations through `019_mobility_cancellation_incidents.sql`.

The CI integration suite uses a local route-provider stub; it does not prove that a production routing provider is configured or reachable.

## Validation

- Successful GitHub Actions run: https://github.com/loge80491-lang/elmagdplatform/actions/runs/52003370225
- The successful workflow applied PostgreSQL migrations, passed syntax/unit tests and PostgreSQL release checks, and built the API container.

## Not production-ready / outstanding

- No production API deployment or connected production database has been verified.
- No live end-to-end ride between real customer and captain accounts has been performed.
- SMS/phone OTP is not implemented; current authentication uses the existing login flow.
- Secure driver-license/vehicle document upload and human verification workflow are not complete.
- The rider portal uses live coordinate polling and an external map link; there is no embedded interactive map with a moving marker.
- Notifications are in-app polling, not Web Push/SMS.
- Payment is cash-only; no card, wallet, gateway capture, or settlement integration exists.
- Incident reports are routed to the platform admin queue; they do not contact emergency services.
- Cancellation reasons are recorded; automatic cancellation-fee charging is not implemented.

Do not announce this as a launched ride-hailing service until the outstanding production dependencies and live end-to-end checks are complete.
