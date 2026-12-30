# Shipping + platform CI verification — 2026-12-30

## Scope and source revision
Repository: `loge80491-lang/elmagdplatform`
Branch: `work/shipping-rides-parity-20261230`
Source commit tested: `6dd1ddc7c280a2dbb5d17a3884d713cb59b1c39a`
A documentation-only correction was subsequently committed as `b4663957e473bc123f9377f2e41d424dce5e706b`; no application source or workflow files were changed by that documentation commit.

## Workflow results on source commit 6dd1ddc

| Workflow | Run ID | Result |
|---|---:|---|
| Shipping Android APK (Staging) | 52733902294 | success |
| Elmagd Platform R90 preflight | 52733902194 | success |
| Shipping isolated API verification | 52733902204 | success |

### Shipping isolated API verification
Job `shipping-api` completed successfully. Recorded completed steps include:
- API and script syntax checks.
- Shipping PWA, customer quote PWA and admin-dispute PWA JavaScript syntax checks.
- Shipping-only migrations against a disposable database.
- Shipping schema isolation and restricted database privileges.
- Lifecycle invariants.
- Authentication and partner workflows.
- Durable notification outbox verification.

### R90 platform preflight
Job `verify-release` completed successfully. Recorded steps include:
- R90 archive checksum verification and backend extraction.
- Syntax, unit, migration-plan and release checks.
- Applying R90 migrations to disposable PostgreSQL 17.
- Running the PostgreSQL integration suite.
- Building the API container.

This is CI validation using disposable test infrastructure. It is not a production or Staging deployment, and it does not prove a live customer environment is configured.

### Android debug artifact
- Run: `52733902294`
- Artifact ID: `18232029882`
- Artifact name: `elmagdeg-shipping-android-staging-debug`
- ZIP size: 3,728,677 bytes
- ZIP SHA-256: `623c62a03c07756179da54b9366783976493c65d8590d00671981c78b998cab4`
- Created: 2026-12-30 10:48:40 UTC
- Expires: 2027-01-13 10:48:39 UTC

This is a debug artifact, not a signed release. The checked-in Capacitor configuration still points to `https://elmagdeg.com/`, while the PWA source is rooted at `/shipping-app/`. Therefore this successful build must not be described as a verified shipping-app runtime connection. Do not change the URL until the PWA route and isolated API are deployed and checked on Staging.

## Deployment and release status
- No PWA/API deployment was performed.
- No Production site, database, Firebase project, Functions, billing or secrets were changed.
- No paid hosting was provisioned.
- PR 41 remains Draft and unmerged.
- Staging hosting remains blocked by the connected WordPress site's hosting capability and the unavailable Hostinger hosting-management actions.

## Next safe action
Continue source-level bridge and integration-contract work without exposing marketplace fulfilment. Once an isolated Staging host is available, deploy the PWA/API and database there, verify health, private document storage and the outbox worker, then run live E2E and build a new Staging APK against the verified route.
