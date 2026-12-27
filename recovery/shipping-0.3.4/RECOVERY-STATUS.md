# Elmagdeg Shipping 0.3.4 — recovery record

The preserved release archive was located in the ChatGPT Library, inspected, and committed to this GitHub recovery branch.

- Original inner archive: `03-hvac-shipping-candidates/elmagdeg-shipping-0.3.4.zip`
- Committed repository path: `recovery/shipping-0.3.4/elmagdeg-shipping-0.3.4.zip`
- Archive SHA-256: `68e269a9d7413471072c2b8d8c3d1cc3933bb5d1c0937eca3bfc00775a455ff9`
- Git blob SHA: `2a0dc82ea18526fb5adf40a03ea4c313ad9bd8af`
- Upload commit: `d5a38dea43713833f9246b16b341126530efecff`

## Static checks

- Outer preservation ZIP integrity: PASS.
- Inner 0.3.4 ZIP integrity: PASS; 5 entries.
- PHP syntax: PASS for the plugin entrypoint and class file.
- Public tracking query selects only tracking code, destination area, status, update timestamp, and event status/timestamp. Internal shipment/event notes are not returned publicly.
- Shipment creation, status changes, and courier assignment use transactions and roll back if event logging fails.
- Schema upgrade verifies required tables/columns and InnoDB before recording the DB version.
- Sender/recipient phone numbers and non-negative monetary amounts are validated.

## Release limits

This is recovered development source, not a verified production release. No WordPress runtime/database migration, browser workflow, checkout, carrier integration, courier login, or connected end-to-end shipment test has been performed. Do not replace the active site's 0.3.2 plugin until isolated WordPress testing and compatibility review pass.

The ZIP is now present in this GitHub branch. This branch is a recovery branch only; no production deployment or activation has occurred.
