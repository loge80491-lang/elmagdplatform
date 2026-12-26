# R30 — In-app activity notifications

Adds authenticated `GET /v1/notifications`. Results are scoped to records the current actor participates in across mobility trips, carrier shipments, and marketplace orders; platform events are shown only to the actor who performed them. The portal displays the latest 30 notifications from the most recent 100 API results.

This is an in-app activity feed refreshed when the user loads or refreshes their workspace. It is not push notification, SMS, email, or real-time WebSocket delivery.
