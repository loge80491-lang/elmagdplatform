# R21 — Customer and partner onboarding

The `/portal` login page now includes:
- Customer self-registration through `POST /v1/auth/register`; successful registration signs the customer in and opens their workspace.
- Partner application through `POST /v1/partners/applications` for captain, courier, carrier, or merchant; the UI displays the application ID and explains that administrative approval is required before partner services become available.
- Both forms require a phone or email and enforce the server's 12–200 character password policy.

No public admin registration is added. Partner applications remain pending until an approved admin reviews them. Phone/email verification and account recovery are not yet implemented.
