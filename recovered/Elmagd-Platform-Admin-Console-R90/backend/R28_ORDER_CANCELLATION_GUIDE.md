# R28 — Customer order cancellation and stock release

Adds `POST /v1/marketplace/orders/{id}/cancel` for the owning customer. Cancellation is allowed only while the order is `placed` or `confirmed`. The API locks the order row, changes its state once, restores the quantities from the immutable order item snapshot to the corresponding products, appends an audit event, and commits all changes in one transaction. A repeated or late cancellation is rejected with a conflict.

The customer portal now exposes cancellation only for eligible marketplace orders. This is inventory release only; there is no payment capture/refund integration in this release.
