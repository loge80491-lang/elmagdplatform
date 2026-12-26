# R58 — Runtime and health-check hardening

- Adds `/health/live` for process liveness and `/health/ready` for database readiness; `/health` remains as a compatibility readiness check.
- Docker Compose now checks `/health/ready`.
- Sets request/header/keep-alive/socket timeouts and a per-socket request cap.
- Handles SIGINT and SIGTERM with graceful HTTP shutdown and PostgreSQL pool closure.
