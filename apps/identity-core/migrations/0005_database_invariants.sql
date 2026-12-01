ALTER TABLE identities
  ADD CONSTRAINT identities_email_normalized_lower
  CHECK (email_normalized = lower(email_normalized));

ALTER TABLE identity_sessions
  ADD CONSTRAINT identity_sessions_sha256_digest_length
  CHECK (octet_length(token_hash) = 32);

ALTER TABLE applications
  ADD CONSTRAINT applications_redirect_uris_array
  CHECK (CASE WHEN jsonb_typeof(redirect_uris) = 'array'
    THEN jsonb_array_length(redirect_uris) BETWEEN 1 AND 20 ELSE false END);

ALTER TABLE oauth_authorization_codes
  ADD CONSTRAINT oauth_authorization_codes_scopes_nonempty
  CHECK (cardinality(scopes) BETWEEN 1 AND 50),
  ADD CONSTRAINT oauth_authorization_codes_pkce_s256_shape
  CHECK (code_challenge ~ '^[A-Za-z0-9_-]{43}$');

ALTER TABLE oauth_consents
  ADD CONSTRAINT oauth_consents_scopes_nonempty
  CHECK (cardinality(scopes) BETWEEN 1 AND 100);

ALTER TABLE oauth_pending_consents
  ADD CONSTRAINT oauth_pending_consents_payload_object
  CHECK (jsonb_typeof(payload) = 'object');

ALTER TABLE oauth_signing_keys
  ADD CONSTRAINT oauth_signing_keys_public_jwk_only
  CHECK (jsonb_typeof(public_jwk) = 'object' AND NOT (public_jwk ? 'd')),
  ADD CONSTRAINT oauth_signing_keys_external_reference_only
  CHECK (position('PRIVATE KEY' in upper(private_key_reference)) = 0);

ALTER TABLE service_identities
  ADD CONSTRAINT service_identities_scopes_nonempty
  CHECK (cardinality(scopes) BETWEEN 1 AND 20);

ALTER TABLE federation_resources
  ADD CONSTRAINT federation_resources_client_ids_nonempty
  CHECK (cardinality(client_ids) BETWEEN 1 AND 20),
  ADD CONSTRAINT federation_resources_scopes_nonempty
  CHECK (cardinality(scopes) BETWEEN 1 AND 50),
  ADD CONSTRAINT federation_resources_https_audience
  CHECK (audience LIKE 'https://%');

ALTER TABLE identity_audit_events
  ADD CONSTRAINT identity_audit_events_metadata_object
  CHECK (jsonb_typeof(metadata) = 'object');
