# R90 Release Notes — 2026-12-26

## Changes
- Includes the R89 marketplace unit-price correction and atomic transaction/audit improvements.
- Makes merchant store creation atomic with its `store.created` audit event.
- Makes merchant product creation atomic with its `product.created` audit event.
- Makes merchant product updates lock the owned product row, re-check ownership in the update, and atomically record before/after values in `product.updated`.
- Adds regression tests for the marketplace catalog audit trail.
- Retains the isolated Render staging blueprint as draft-only with automatic deployment disabled.

## Validation
See `R90-QA-RESULT-2026-12-26.md` for exact local test results and limitations.

## Status
Software package only. Not deployed and not production-approved. Real PostgreSQL staging integration, rollback/concurrency validation, and staging health checks remain mandatory gates.
