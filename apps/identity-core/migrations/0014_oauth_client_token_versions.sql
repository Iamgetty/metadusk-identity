ALTER TABLE applications
  ADD COLUMN IF NOT EXISTS token_version bigint NOT NULL DEFAULT 1
  CHECK (token_version > 0);

ALTER TABLE service_identities
  ADD COLUMN IF NOT EXISTS token_version bigint NOT NULL DEFAULT 1
  CHECK (token_version > 0);
