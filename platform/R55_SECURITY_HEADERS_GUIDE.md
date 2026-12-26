# R55 — Browser security headers

All API and static responses now set:
- Content Security Policy limited to same-origin scripts/styles/connections, with no objects or framing.
- `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, strict-origin referrer policy.
- Same-origin resource/opener policies.
- Permissions Policy allows geolocation only for this origin (needed for explicit captain trip-location sharing); camera and microphone are disabled.
- JSON responses use `Cache-Control: no-store`.

TLS/HSTS must be configured at the public reverse proxy. No permissive CORS policy is enabled.
