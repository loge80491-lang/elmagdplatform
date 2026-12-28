-- R96: optional expiry dates for partner documents; expired required licences cannot authorize approval or dispatch.
ALTER TABLE partner_verification_documents
  ADD COLUMN IF NOT EXISTS expires_on date;
CREATE INDEX IF NOT EXISTS partner_verification_documents_expiry_idx
  ON partner_verification_documents(expires_on)
  WHERE expires_on IS NOT NULL;
