ALTER TABLE identity_mfa_credentials
  ADD COLUMN IF NOT EXISTS last_used_counter bigint
  CHECK (last_used_counter IS NULL OR last_used_counter >= 0);
