# R54 — Password change and session revocation

Adds migration 010 (`actors.token_version`) and an authenticated password-change endpoint. The user must provide the current password and a new password (12–200 characters). The API hashes the new password, increments the actor token version, and returns a new token. Every protected request compares the token version to the current database value, so all prior tokens for that actor are invalidated immediately.

The customer/partner portal now includes a change-password form. Existing tokens created before R54 lack a version claim and must sign in again after deployment. Password recovery by email/SMS verification remains future work.
