# Shipping API — isolated container staging

This package prepares a self-hostable, isolated staging runtime. It does not deploy to the live WordPress site and does not configure Production credentials.

## Included
- Node 22 container for the independent Shipping API.
- Dedicated PostgreSQL 16 database named `shipping_staging`; no host database port is published.
- One-shot migration service with explicit database identity confirmation.
- Persistent private-document volume outside the public web root.
- Separate durable outbox worker with a process-presence health check and graceful stop window.
- API health check and loopback-only host binding (`127.0.0.1:8080`).

The worker health check verifies that the expected Node worker process is present in the container. It does not prove that callbacks are being delivered or that the outbox has no backlog; monitor delivery failures and dead-letter counts separately.

## Required private runtime values
Set these in the host's secret manager or an untracked local environment file. Never commit them:
- `SHIPPING_DATABASE_PASSWORD`: unique random hexadecimal password. The compose file embeds this value in a PostgreSQL connection URI, so use URI-safe hexadecimal characters only.
- `SESSION_TOKEN_PEPPER`: independent random secret, at least 32 characters.

Generate two independent values on the host (do not reuse either value):
```sh
openssl rand -hex 32
openssl rand -hex 32
```

The hexadecimal output avoids URI-reserved characters in `SHIPPING_DATABASE_PASSWORD`. Keep both values in the host's secret manager or an untracked environment file with restrictive permissions; never paste them into chat or commit them.

Store webhook secrets and outbound callback settings remain intentionally unset until the WordPress receiver is installed on an isolated test site and the exact HTTPS callback host is approved.

## First isolated boot
1. Build the API image: `docker compose -f compose.staging.yaml build`.
2. Apply schema only to the explicitly named staging database: `docker compose -f compose.staging.yaml --profile tools run --rm migrate`.
3. Start API and worker: `docker compose -f compose.staging.yaml up -d api outbox-worker`.
4. Verify locally on the host: `curl --fail http://127.0.0.1:8080/healthz`.
5. Check service health: `docker compose -f compose.staging.yaml ps`. The worker's health status only checks process presence, not successful event delivery.
6. Place a TLS reverse proxy in front of loopback port 8080 before any remote access. Do not publish port 8080 directly to the internet.

## Important boundaries
- This compose stack is for an isolated test host only; it does not create cloud hosting.
- The WordPress PWA route `/shipping-app/` must be deployed separately to a staging WordPress/site origin.
- Configure the Android shell URL only after that exact route and the API have passed HTTPS smoke tests.
- The local PostgreSQL role is scoped to this dedicated staging container. For a shared managed PostgreSQL host, provision a dedicated database and least-privilege role separately; do not reuse another project or database.
- Do not run migrations against Production or a shared platform database.
- The inbox webhook receiver, store-order bridge, account bootstrap, physical-device tests, and end-to-end order lifecycle remain separate acceptance gates.
