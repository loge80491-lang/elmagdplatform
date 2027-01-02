# R65 deployment and database safety

R65 is a prepared software release, not a deployed service. The archive contains the standalone platform API and web assets. The Render Blueprint remains preparation only.

Before any deployment: connect a source repository, provision a verified disposable PostgreSQL staging database, run migrations there, execute the CI/release checks, verify health endpoints, and confirm backups and restore procedures. Do not apply migrations to production without a verified backup and explicit approval.
