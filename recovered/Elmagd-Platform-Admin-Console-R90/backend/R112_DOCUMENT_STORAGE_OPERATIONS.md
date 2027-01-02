# R112 — Captain document storage operations and staging gate

Status: implementation is committed; provider activation and database migration remain disabled until the final staging phase.

## API workflow

1. A pending captain signs in. The portal exposes only the document upload/status workflow for that account.
2. The API creates an opaque object key from the authenticated actor ID, an allow-listed document type, and a server-generated UUID.
3. The API returns a short-lived S3-compatible POST policy. The policy binds the exact key, MIME type, encryption headers, and expiry. Its `content-length-range` caps the complete multipart HTTP request (file plus multipart framing) at 10 MiB + 64 KiB; S3 evaluates the whole request body, not the individual file part. The completion endpoint separately requires the stored object size to equal the exact declared file size, and rejects mismatches.
4. The browser posts the file directly to the private object endpoint. File bytes never pass through the API's 64 KiB JSON parser.
5. The completion endpoint verifies object HEAD metadata, exact size, full object bytes (maximum 10 MiB), file signature, and SHA-256 before marking metadata submitted.
6. Admins can list submitted documents and obtain a 60-second private preview URL. A review decision is recorded transactionally.
7. A captain is approved only when both `identity_document` and `vehicle_document` have state `verified`. The optional `driving_license` does not replace either required document.

## Required environment configuration

Set only in the backend's secret manager, never in source control or browser code:

- `DOCUMENT_STORAGE_ENDPOINT`: HTTPS S3-compatible endpoint, without credentials, query, or fragment.
- `DOCUMENT_STORAGE_REGION`: provider's SigV4 region value.
- `DOCUMENT_STORAGE_BUCKET`: private bucket name.
- `DOCUMENT_STORAGE_ACCESS_KEY_ID`
- `DOCUMENT_STORAGE_SECRET_ACCESS_KEY`
- `DOCUMENT_UPLOAD_URL_TTL_SECONDS`: optional, defaults to 120; accepted range 60–300.
- `DOCUMENT_ENCRYPTION`: optional `AES256` (default) or `aws:kms`.
- `DOCUMENT_KMS_KEY_ID`: required only for `aws:kms`.

If any required setting is missing or invalid, document operations fail closed with a service-unavailable response. Do not put secrets in GitHub Actions variables, PR comments, logs, tickets, or chat.

## Bucket and browser requirements

Before enabling upload in staging, an operator must provision a dedicated private bucket and verify:

- Public access blocks and private ACL/bucket policy; no anonymous object reads or writes.
- Server-side encryption is required by bucket policy, consistent with the configured `DOCUMENT_ENCRYPTION`.
- SigV4 POST object policies and path-style HTTPS requests are supported by the selected provider.
- CORS permits only the staging portal origin(s) actually used, with `POST` and the required `Content-Type` and `x-amz-*` request headers. Do not use wildcard origins with credentials. Expose only response headers needed by the upload client.
- The provider accepts the signed multipart request-size `content-length-range` policy. Verify that requests above the 10 MiB + 64 KiB hard request cap are rejected at the storage boundary; the API completion check independently rejects any object whose stored size differs from the exact declared file size.
- Configure provider-side lifecycle handling for abandoned uploads and object deletion/retention only after the business/legal retention period is formally selected. No retention period is assumed by this implementation.

The browser sends a multipart form POST to the returned URL using the returned `fields`, then appends the file under `file_field`. The returned URL and fields are short-lived secrets and must not be logged or persisted.

## Data handling and security boundaries

- Database rows contain metadata and an opaque object key only; never store document bytes, original filenames, identity numbers, public URLs, or signed URLs.
- Applicants can create/complete only their own documents while their captain account is pending.
- Pending captains do not gain access to trip, presence, dispatch, or other approved-captain APIs.
- Admin endpoints require an approved admin actor. Preview URLs expire after 60 seconds.
- The API checks actual file size, MIME metadata, file signature, and SHA-256 before submission.
- Admin review accepts only submitted documents. Rejection requires a 3–500 character reason.
- Approval remains fail-closed unless the two required document types are verified in the same database transaction.

## Staging activation checklist

Do not run these steps until the previously agreed final backend/Neon stage:

1. Confirm the website staging origin is isolated from production and configure the bucket CORS for that exact origin.
2. Provision private storage and secrets outside GitHub/source control.
3. Review provider policy, encryption, lifecycle, data residency, and retention with the account owner.
4. Apply migration `020_captain_documents.sql` to the staging database only.
5. Provision an admin through the existing one-time secure operator procedure; do not insert guessed admin credentials.
6. Test a dummy captain and synthetic non-personal files for valid upload, wrong MIME, wrong signature, oversized POST rejection, expired URL, cross-account access denial, admin preview expiry, rejection/re-upload, and two-document approval.
7. Confirm no document is publicly readable, no secrets or signed URLs appear in logs, and production remains unchanged.

## Current state

- R109–R111 code and UI are on the isolated draft PR.
- GitHub Actions run `52016744679` passed syntax/unit tests, PostgreSQL release checks, and container build.
- PR preflight run `52016748746` passed.
- No storage provider, bucket, credentials, CORS, Neon migration, backend deployment, or production activation has been performed.


## R114 — immutable submitted-object finalization

The upload-intent key is temporary and remains writable only for the short lifetime of its signed POST policy. The completion route now:

1. Verifies the temporary object's HEAD metadata, exact declared size, file signature, and SHA-256.
2. Generates a fresh server-only object key under the authenticated applicant and document type.
3. Copies the verified bytes to that new key using a server-authenticated S3-compatible PUT with the configured server-side encryption.
4. Reads back the finalized object's HEAD metadata and confirms exact size and MIME type.
5. In a short database transaction, locks the pending metadata row, confirms its state and original temporary key have not changed, then atomically switches `object_key` to the finalized key and marks the document submitted.
6. Deletes the temporary upload object after the database commit. A failed transaction attempts to delete the newly finalized object. Failed best-effort cleanup is not treated as successful deletion; configure provider lifecycle cleanup for abandoned temporary objects and monitor storage for orphaned objects.

The applicant's original signed POST policy cannot write to the new finalized key. Admin preview and review use the finalized key after submission. Keep the bucket private and retain server-side encryption. The server's storage credentials must have only the bucket/object permissions needed for signed reads, HEAD, PUT finalization, and DELETE cleanup; do not grant public access.

R114 does not provision a storage provider or credentials and does not activate this flow in production. Complete the isolated staging provider-policy and lifecycle tests before enabling uploads.
