# R41 — Central account management

Adds admin-only `GET /v1/admin/actors` with validated kind/state filters and a maximum 200-row result. Admin accounts are excluded from this listing. The live dashboard now displays non-admin account names, roles, contact fields, states, and a suspend/reactivate action. State changes use the R22 endpoint and are recorded in the platform event log; R10 database-backed authorization blocks suspended users on their next request.
