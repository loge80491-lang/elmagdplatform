# R52 — PostgreSQL integration test isolation fix

The expected SQL errors in the PostgreSQL integration tests now run behind SAVEPOINTs and roll back to those savepoints before the next assertion. This ensures the tests for second-captain rejection, append-only event UPDATE/TRUNCATE, and commission ledger UPDATE/TRUNCATE actually reach the intended database triggers/functions rather than merely failing because the surrounding transaction was already aborted.
