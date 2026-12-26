# R24 — Public shipment tracking page

Adds a same-origin `/track` page for entering a shipment tracking code and displaying the public tracking response: code, current recorded state, created time, updated time, and delivered time. It uses the existing rate-limited `GET /v1/track/{tracking_code}` endpoint and does not expose sender/recipient contact details, addresses, or internal records.

This is status lookup, not live GPS tracking. The displayed state changes only when an authorized carrier/courier updates the shipment.
