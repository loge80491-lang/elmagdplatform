# R62 — Project quotations and customer decisions

Adds migration 012 and an auditable quote workflow:
- Admin creates an EGP quote for a project under review or already quoted.
- Customer can list quotes only for their own project and accept/decline an offered quote.
- Accepting moves the project to `approved`; declining leaves it in `quoted` so the admin may issue another offer.
- At most one quote per project can be accepted, enforced by a partial unique index.
- Admin and customer interfaces expose quote creation and decisions.

This is a quotation record only; no online payment, contract signature, or funds transfer is included.

When a customer accepts one offer, any other still-open offers on that project are automatically marked declined in the same transaction, preventing multiple competing offers from remaining actionable.
