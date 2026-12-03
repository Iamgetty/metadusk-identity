ALTER TABLE identities ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;
CREATE TABLE IF NOT EXISTS identity_account_tokens (
 token_hash bytea PRIMARY KEY, identity_id text NOT NULL REFERENCES identities(id) ON DELETE CASCADE,
 purpose text NOT NULL CHECK(purpose IN ('password_reset','email_verification')),
 expires_at timestamptz NOT NULL, consumed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS identity_account_tokens_identity_idx ON identity_account_tokens(identity_id,purpose,expires_at);
CREATE TABLE IF NOT EXISTS identity_mfa_credentials (
 identity_id text PRIMARY KEY REFERENCES identities(id) ON DELETE CASCADE,
 secret_ciphertext bytea NOT NULL, secret_nonce bytea NOT NULL CHECK(octet_length(secret_nonce)=12),
 secret_tag bytea NOT NULL CHECK(octet_length(secret_tag)=16), enabled_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS identity_mfa_enrollments (
 challenge_id text PRIMARY KEY, identity_id text NOT NULL REFERENCES identities(id) ON DELETE CASCADE,
 secret_ciphertext bytea NOT NULL, secret_nonce bytea NOT NULL CHECK(octet_length(secret_nonce)=12),
 secret_tag bytea NOT NULL CHECK(octet_length(secret_tag)=16), attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS identity_mfa_enrollments_expiry_idx ON identity_mfa_enrollments(expires_at);
CREATE TABLE IF NOT EXISTS identity_recovery_codes (
 identity_id text NOT NULL REFERENCES identities(id) ON DELETE CASCADE,
 code_hash bytea NOT NULL CHECK(octet_length(code_hash)=32), created_at timestamptz NOT NULL DEFAULT now(),
 used_at timestamptz, PRIMARY KEY(identity_id,code_hash)
);
CREATE TABLE IF NOT EXISTS identity_mfa_login_challenges (
 token_hash bytea PRIMARY KEY CHECK(octet_length(token_hash)=32),
 identity_id text NOT NULL REFERENCES identities(id) ON DELETE CASCADE,
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 expires_at timestamptz NOT NULL, consumed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS identity_mfa_login_challenges_expiry_idx ON identity_mfa_login_challenges(expires_at);
