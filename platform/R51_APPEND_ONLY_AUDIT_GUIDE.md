# R51 — Enforced append-only audit and commission records

Adds migration 009 with database triggers that reject UPDATE and DELETE on `service_events`, reject TRUNCATE on `service_events`, and reject TRUNCATE on `commission_ledger`. The existing commission row trigger already rejects UPDATE/DELETE. Corrections must be represented by new compensating events/entries rather than rewriting history.

The PostgreSQL integration suite now verifies that event and commission audit records cannot be mutated or truncated by ordinary SQL operations.
