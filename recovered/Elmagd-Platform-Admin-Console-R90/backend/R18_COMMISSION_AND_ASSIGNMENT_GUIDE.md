# R18 — Commission controls and partner assignment

- Adds admin-only commission settings read/write endpoints for mobility, carrier delivery, and marketplace. New settings close the prior active period and begin a new effective period in one transaction. No percentage is preselected; the administrator must explicitly enter one.
- Adds carrier-only listing of approved couriers and merchant-only listing of owned stores.
- Extends the live admin page with commission settings and the service portal with carrier shipment assignment fields and merchant store references.

Endpoints:
- `GET/POST /v1/admin/commission-settings`
- `GET /v1/carrier/couriers/approved`
- `GET /v1/merchant/stores/mine`

Commission settings do not themselves collect funds. Existing commission ledger accrual remains separate and requires a completed record with a known gross amount. Mobility fare remains unset until a pricing policy is implemented. No payment gateway or automatic settlement is included.
