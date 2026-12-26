# R67 PostgreSQL Test Harness Fix

The R66 PostgreSQL HTTP integration test attempted partner approval before creating its admin session. R67 creates and authenticates the test admin immediately after the reusable request helper, before the first partner application. A static regression test locks this ordering.

This is a test-harness correction; it does not alter production account behavior or database schema.
