# R59 — HTTP smoke tests for deployed entry points

The PostgreSQL-backed API integration test now verifies live/readiness health routes, root landing page, admin portal, customer/partner portal, tracking page, Content Security Policy, and request ID headers against the running HTTP server. This validates that static assets are included in the server package and that runtime middleware is active.
