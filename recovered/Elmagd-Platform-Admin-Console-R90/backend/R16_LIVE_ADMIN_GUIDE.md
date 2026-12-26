# R16 — Live central admin interface

Adds a same-origin web admin page at `/admin`, served by the API process. The interface signs in through `/v1/auth/login`, verifies the returned actor is an approved admin, then loads `/v1/admin/overview`. It displays operational counts, account states, service states, existing commission ledger aggregates, pending partner applications, and pending stores. Admins can approve partner applications and stores using the existing protected API endpoints.

The UI stores the access token only in `sessionStorage`, clears it on logout, and never stores the password. The API static routes are an allowlist (`/admin`, `/admin-live.js`, `/admin-live.css`) and do not expose arbitrary files. The Docker image includes these static assets.

Open `https://YOUR_API_HOST/admin` after deploying R15/R16. This is an operational admin view, not a customer/captain/courier/merchant app. No CORS wildcard is enabled; serve the UI from the API origin. Do not expose it over plain HTTP on a public network.
