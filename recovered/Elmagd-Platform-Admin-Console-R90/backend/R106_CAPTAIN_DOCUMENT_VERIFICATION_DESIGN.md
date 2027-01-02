# R106 — Secure captain document verification design

Status: superseded design baseline. The implementation was added in R108–R114 and is committed in the current draft PR; it remains disabled until isolated staging storage and migration gates are completed. See `R112_DOCUMENT_STORAGE_OPERATIONS.md` for the current implementation contract and activation checklist.

## Purpose

Replace the R105 fail-closed captain approval gate with a document-backed review workflow. A captain must not become approved, online, or eligible for dispatch solely because vehicle details were entered in an application.

## Storage boundary

Use an S3-compatible **private** object-storage bucket through a server-side adapter. The adapter must be provider-neutral so the operator can choose AWS S3, Cloudflare R2, or another compatible service later. No provider account, bucket, credentials, or billing plan is assumed or created by this change.

Required runtime configuration (names are proposed):
- `DOCUMENT_STORAGE_ENDPOINT` — HTTPS endpoint.
- `DOCUMENT_STORAGE_REGION`.
- `DOCUMENT_STORAGE_BUCKET`.
- `DOCUMENT_STORAGE_ACCESS_KEY_ID`.
- `DOCUMENT_STORAGE_SECRET_ACCESS_KEY`.
- `DOCUMENT_UPLOAD_URL_TTL_SECONDS` — short-lived signed upload URL.
- `DOCUMENT_ENCRYPTION` — server-side encryption mode required by the selected provider.

If any required setting is absent, document upload and review-preview endpoints must fail closed with a clear service-unavailable response. Never fall back to a public bucket, local temporary directory, or database plaintext blob.

## Document workflow

1. Captain application remains pending and contains only whitelisted vehicle profile metadata.
2. Authenticated applicant requests an upload intent for one of the allowed document types. The server creates a random object key; clients cannot choose a bucket or object path.
3. Server returns a short-lived signed PUT URL bound to the expected MIME type and size. Browser uploads directly to private storage over HTTPS.
4. Applicant calls the completion endpoint. Server performs a storage HEAD request and verifies object existence, expected content type, and maximum size before recording the document as submitted.
5. Admin review endpoint lists document metadata only. A separate admin-only preview endpoint returns a very short-lived signed GET URL; raw document bytes and signed URLs are never stored in audit events or logs.
6. Admin marks each document verified or rejected with a mandatory reason for rejection. All decisions are audited.
7. Captain approval transaction locks the application and checks that the required identity and vehicle documents are verified. Until then it returns a conflict and leaves the actor pending.

## Initial document types

- `identity_document`
- `vehicle_document`
- `driving_license` (optional in the first workflow; can be made mandatory after local legal and operational requirements are confirmed)

The initial technical approval gate requires one verified identity document and one verified vehicle document. The platform operator must confirm the exact accepted document forms and retention policy before enabling real uploads.

## Security requirements

- Private bucket; public access and public ACLs disabled.
- HTTPS only; short-lived, single-object signed URLs; server-generated opaque object keys.
- Allowlist PDF, JPEG, and PNG only; enforce a conservative size ceiling at both intent creation and storage completion.
- Do not trust client MIME claims alone; inspect file signatures before verification.
- No document content, ID numbers, signed URLs, or storage credentials in logs, analytics, or service-event payloads.
- Admin-only preview and review actions; record reviewer ID, timestamp, decision, and reason.
- Encrypt at rest using the storage provider's server-side encryption and in transit using TLS.
- Define deletion, retention, and rejected-application cleanup before production enablement.
- Rate-limit upload-intent and completion endpoints; prevent duplicate active uploads of the same document type.
- Keep the approval check in the database transaction so concurrent requests cannot bypass verification.

## Proposed database model

A new `partner_documents` table should store only metadata:
- document UUID and applicant actor UUID;
- document type;
- opaque storage object key;
- MIME type, byte size, and checksum;
- state: `upload_pending`, `submitted`, `verified`, or `rejected`;
- submission and review timestamps;
- reviewer actor UUID and bounded rejection reason.

Use unique constraints for the object key and an index by applicant/state. Avoid storing original filenames or extracted identity data unless a separate, justified requirement is approved.

## API contract to implement

- `POST /v1/captain/documents/upload-intent`
- `POST /v1/captain/documents/:id/complete`
- `GET /v1/admin/captain-documents?state=submitted`
- `GET /v1/admin/captain-documents/:id/preview`
- `POST /v1/admin/captain-documents/:id/review`

The admin review payload accepts only `verified` or `rejected`; rejection requires a reason. Applicants can view their own document status but cannot mark documents verified.

## Required automated tests

- Missing storage configuration fails closed.
- Applicant cannot create intents for another actor or unsupported document type.
- Oversized and disallowed MIME uploads are rejected.
- Completion rejects missing objects, mismatched MIME types, and oversized objects.
- Applicant cannot access another applicant's metadata or preview URL.
- Non-admin cannot review documents or obtain preview URLs.
- A captain with missing or rejected required documents cannot be approved.
- A captain with both required documents verified can be approved once; concurrent approval attempts cannot duplicate the transition.
- Signed URLs and object keys are absent from logs and audit payloads.
- Full integration tests use a mocked S3-compatible adapter; no real document or cloud credentials are used in CI.

## Release gate

This design does not activate uploads. Implementation requires choosing/configuring an S3-compatible storage provider, confirming accepted document types and retention policy, and testing the full workflow on isolated staging. R105's approval block remains in force until then.
