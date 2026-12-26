# R45 — Project workflow transition rules

Project state changes are now enforced by a conditional state machine:
- requested → under_review or cancelled
- under_review → quoted, approved, or cancelled
- quoted → approved or cancelled
- approved → in_progress or cancelled
- in_progress → completed or cancelled
- completed/cancelled are terminal states

Invalid transitions return the existing conflict response. This prevents accidental skipping of review/approval stages from the admin dashboard.
