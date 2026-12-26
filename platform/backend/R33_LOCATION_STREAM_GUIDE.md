# R33 — Ongoing browser location sharing

The captain portal can now start/stop browser geolocation watching for an active assigned trip. Updates are throttled client-side to at most one every six seconds and remain protected by the R32 server-side per-IP limit. The customer portal polls the active trip location every 15 seconds and offers a map link to the last coordinate.

Sharing requires an explicit captain action, browser permission, and HTTPS. The browser watch is stopped on logout or when the captain presses stop. This is best-effort browser tracking while the portal remains open; it is not native background tracking, guaranteed GPS continuity, navigation, or a dispatch map.
