CREATE TABLE IF NOT EXISTS oauth_pending_consents (
  request_hash bytea PRIMARY KEY,
  identity_id text NOT NULL REFERENCES identities(id) ON DELETE CASCADE,
  client_id text NOT NULL REFERENCES applications(client_id) ON DELETE CASCADE,
  payload jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS oauth_pending_consents_expiry_idx ON oauth_pending_consents(expires_at);

CREATE TABLE IF NOT EXISTS oauth_issued_tokens (
  jti text PRIMARY KEY,
  identity_id text NOT NULL REFERENCES identities(id) ON DELETE CASCADE,
  client_id text NOT NULL REFERENCES applications(client_id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS oauth_issued_tokens_subject_client_idx ON oauth_issued_tokens(identity_id,client_id,expires_at);
