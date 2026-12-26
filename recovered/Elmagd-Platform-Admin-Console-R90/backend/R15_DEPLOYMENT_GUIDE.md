# R15 — Standalone deployment foundation

## Included
- Docker image for the Node API running as the unprivileged `node` user.
- Docker Compose PostgreSQL 16 service with a persistent volume and health check.
- One-shot migration service applying schema plus migrations 002–006 in order.
- API starts only after successful database health and migration completion.
- Admin provisioning script creates/updates a single admin identity from explicit environment variables; no public admin signup route is added.

## Local deployment
1. Install Docker Engine and the Compose plugin on the target host.
2. Copy `.env.example` to `.env`; generate strong unique values for `POSTGRES_PASSWORD` (hex characters recommended for URL safety) and `JWT_SECRET`. Never commit `.env`.
3. Run `docker compose up --build -d`.
4. Confirm `docker compose ps` shows db and api healthy and migrate exited successfully.
5. Provision the first admin securely from the backend container with the environment values `ADMIN_DISPLAY_NAME`, `ADMIN_EMAIL`, and a password of at least 16 characters. For example, run a one-off container using the same compose network and DATABASE_URL; do not expose these credentials in shell history or logs.
6. Put the API behind HTTPS/TLS at a reverse proxy before public access. Do not expose PostgreSQL to the internet.

## Caveats
- This deployment configuration has not been executed in a real Docker host or PostgreSQL instance here.
- The compose stack is a single-host baseline, not a high-availability production architecture. Backups, restore drills, monitoring, firewalling, TLS proxy configuration, secrets management, and edge rate limiting remain operational requirements.
- Re-running the migration runner skips already-applied files and detects changed migration contents; review SQL extension privileges and existing production data before applying to an existing database.
