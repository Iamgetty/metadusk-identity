CREATE TABLE IF NOT EXISTS identity_schema_migrations (
  version text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS identities (
  id text PRIMARY KEY, email text NOT NULL, email_normalized text NOT NULL UNIQUE,
  display_name text NOT NULL, password_hash text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended','closed')),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS identities_status_idx ON identities(status);
CREATE TABLE IF NOT EXISTS identity_sessions (
  token_hash bytea PRIMARY KEY, identity_id text NOT NULL REFERENCES identities(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL, revoked_at timestamptz,
  CHECK(expires_at>created_at)
);
CREATE INDEX IF NOT EXISTS identity_sessions_identity_expiry_idx ON identity_sessions(identity_id,expires_at DESC);
CREATE INDEX IF NOT EXISTS identity_sessions_expiry_idx ON identity_sessions(expires_at) WHERE revoked_at IS NULL;
CREATE TABLE IF NOT EXISTS applications (
  client_id text PRIMARY KEY, owner_identity_id text NOT NULL REFERENCES identities(id) ON DELETE RESTRICT,
  name text NOT NULL, client_type text NOT NULL CHECK(client_type IN ('public','confidential')),
  redirect_uris jsonb NOT NULL, scopes text[] NOT NULL DEFAULT '{}', secret_hash bytea,
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','revoked')),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK((client_type='public' AND secret_hash IS NULL) OR (client_type='confidential' AND (secret_hash IS NULL OR octet_length(secret_hash)=32)))
);
CREATE INDEX IF NOT EXISTS applications_owner_status_idx ON applications(owner_identity_id,status);
CREATE TABLE IF NOT EXISTS organisations (
  id text PRIMARY KEY, name text NOT NULL, owner_identity_id text NOT NULL REFERENCES identities(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended','closed')),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS organisations_owner_idx ON organisations(owner_identity_id);
CREATE TABLE IF NOT EXISTS organisation_memberships (
  organisation_id text NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  identity_id text NOT NULL REFERENCES identities(id) ON DELETE RESTRICT,
  role text NOT NULL CHECK(role IN ('owner','admin','developer','member')),
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended','removed')),
  joined_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(organisation_id,identity_id)
);
CREATE INDEX IF NOT EXISTS organisation_memberships_identity_idx ON organisation_memberships(identity_id,status);
CREATE TABLE IF NOT EXISTS service_identities (
  id text PRIMARY KEY, organisation_id text NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  name text NOT NULL, scopes text[] NOT NULL, secret_hash bytea,
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','revoked')),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(secret_hash IS NULL OR octet_length(secret_hash)=32)
);
CREATE INDEX IF NOT EXISTS service_identities_org_status_idx ON service_identities(organisation_id,status);
CREATE TABLE IF NOT EXISTS oauth_authorization_codes (
  code_hash bytea PRIMARY KEY, client_id text NOT NULL REFERENCES applications(client_id) ON DELETE CASCADE,
  identity_id text NOT NULL REFERENCES identities(id) ON DELETE CASCADE, redirect_uri text NOT NULL,
  scopes text[] NOT NULL, code_challenge text NOT NULL, nonce text NOT NULL, auth_time timestamptz NOT NULL,
  expires_at timestamptz NOT NULL, redeemed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS oauth_codes_expiry_idx ON oauth_authorization_codes(expires_at);
CREATE TABLE IF NOT EXISTS oauth_consents (
  identity_id text NOT NULL REFERENCES identities(id) ON DELETE CASCADE,
  client_id text NOT NULL REFERENCES applications(client_id) ON DELETE CASCADE,
  scopes text[] NOT NULL, granted_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz,
  PRIMARY KEY(identity_id,client_id)
);
CREATE TABLE IF NOT EXISTS oauth_signing_keys (
  kid text PRIMARY KEY, public_jwk jsonb NOT NULL, private_key_reference text NOT NULL,
  status text NOT NULL CHECK(status IN ('active','retiring','revoked')),
  created_at timestamptz NOT NULL DEFAULT now(), retired_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS oauth_one_active_signing_key_idx ON oauth_signing_keys((status)) WHERE status='active';
CREATE TABLE IF NOT EXISTS oauth_token_revocations (
  jti text PRIMARY KEY, client_id text, token_use text NOT NULL,
  expires_at timestamptz NOT NULL, revoked_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS oauth_revocations_expiry_idx ON oauth_token_revocations(expires_at);
CREATE TABLE IF NOT EXISTS federation_resources (
  id text PRIMARY KEY, owner_identity_id text NOT NULL REFERENCES identities(id) ON DELETE RESTRICT,
  name text NOT NULL, audience text NOT NULL, client_ids text[] NOT NULL, scopes text[] NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','revoked')),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS federation_active_audience_unique_idx ON federation_resources(audience) WHERE status='active';
CREATE INDEX IF NOT EXISTS federation_owner_idx ON federation_resources(owner_identity_id);
CREATE TABLE IF NOT EXISTS federation_token_revocations (
  jti text PRIMARY KEY, client_id text NOT NULL, expires_at timestamptz NOT NULL,
  revoked_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS federation_revocations_expiry_idx ON federation_token_revocations(expires_at);
CREATE TABLE IF NOT EXISTS identity_audit_events (
  event_id bigserial PRIMARY KEY, actor_identity_id text REFERENCES identities(id) ON DELETE SET NULL,
  event_type text NOT NULL, subject_type text, subject_id text, request_id text,
  ip_address inet, user_agent text, metadata jsonb NOT NULL DEFAULT '{}', occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS identity_audit_subject_idx ON identity_audit_events(subject_type,subject_id,occurred_at DESC);
CREATE INDEX IF NOT EXISTS identity_audit_actor_idx ON identity_audit_events(actor_identity_id,occurred_at DESC);
