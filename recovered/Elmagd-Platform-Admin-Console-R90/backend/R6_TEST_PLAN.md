# R6 verification plan

- [ ] Apply `schema.sql` and `002_atomic_workflows.sql` to a disposable PostgreSQL instance.
- [ ] Verify unapproved captain/courier calls fail with authorization errors.
- [ ] Race two captain accepts for one trip; exactly one succeeds.
- [ ] Race two courier assignments for one shipment and one marketplace order; exactly one succeeds per record.
- [ ] Complete a source record and configure a non-overlapping rate; accrue twice and confirm one unchanged ledger row.
- [ ] Attempt ledger UPDATE and DELETE; both must fail.
- [ ] Attempt overlapping effective commission periods; insert must fail.
- [ ] Verify missing commission configuration fails closed and creates no ledger entry.
- [ ] Verify no SQL path marks a ledger row settled or claims payment collection.

Static package checks do not replace these database integration tests. No PostgreSQL server was available in this build environment, so the checklist remains unexecuted.
