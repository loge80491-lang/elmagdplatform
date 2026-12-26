# R46 — Project workflow PostgreSQL integration coverage

Extends the PostgreSQL HTTP integration test to create a customer project request, create/login an admin, reject an invalid direct transition to `completed`, then exercise the valid sequence `under_review → quoted → approved → in_progress → completed`. It verifies the owner can retrieve the resulting project. The migration ledger assertion now includes migration 008.

These tests run in CI with PostgreSQL 16. They remain skipped locally unless `TEST_DATABASE_URL` is available.
