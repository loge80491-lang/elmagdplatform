# R32 — Privacy-scoped trip location sharing

Adds migration `007_mobility_location.sql` and two endpoints:
- Captain: `POST /v1/mobility/trips/{id}/location` with `{ "latitude": 30.0, "longitude": 31.0 }`. Only the assigned captain may update location while the trip is `accepted`, `arriving`, or `in_progress`. Rate limited to 20 updates per minute per source IP.
- Customer: `GET /v1/mobility/trips/{id}/location`. Only the owning customer may read the assigned captain's latest location while the trip is active. Completed/cancelled trips do not return location.

The portal asks the captain to share browser geolocation only after clicking the explicit share-location button. Browser geolocation requires HTTPS and user permission. The customer can request the latest location from the trip card. This is periodic/manual location snapshot sharing, not background tracking, route navigation, or a map view.
