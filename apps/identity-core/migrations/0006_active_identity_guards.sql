CREATE OR REPLACE FUNCTION enforce_active_identity_authority()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  identity_status text;
  organisation_status text;
  owner_status text;
BEGIN
  IF TG_TABLE_NAME = 'identity_sessions' THEN
    SELECT status INTO identity_status FROM identities WHERE id=NEW.identity_id FOR SHARE;
    IF identity_status IS DISTINCT FROM 'active' THEN
      RAISE EXCEPTION 'sessions require an active identity' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'applications' OR TG_TABLE_NAME = 'organisations' OR TG_TABLE_NAME = 'federation_resources' THEN
    SELECT status INTO identity_status FROM identities WHERE id=NEW.owner_identity_id FOR SHARE;
    IF identity_status IS DISTINCT FROM 'active' THEN
      RAISE EXCEPTION 'identity-owned resources require an active owner' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'organisation_memberships' THEN
    SELECT status INTO identity_status FROM identities WHERE id=NEW.identity_id FOR SHARE;
    SELECT status INTO organisation_status FROM organisations WHERE id=NEW.organisation_id FOR SHARE;
    IF identity_status IS DISTINCT FROM 'active' OR organisation_status IS DISTINCT FROM 'active' THEN
      RAISE EXCEPTION 'memberships require an active identity and organisation' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'service_identities' THEN
    SELECT o.status,i.status INTO organisation_status,owner_status
      FROM organisations o JOIN identities i ON i.id=o.owner_identity_id
      WHERE o.id=NEW.organisation_id FOR SHARE OF o,i;
    IF organisation_status IS DISTINCT FROM 'active' OR owner_status IS DISTINCT FROM 'active' THEN
      RAISE EXCEPTION 'service identities require an active organisation and owner' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS identity_sessions_require_active_identity ON identity_sessions;
CREATE TRIGGER identity_sessions_require_active_identity BEFORE INSERT OR UPDATE OF identity_id ON identity_sessions
FOR EACH ROW EXECUTE FUNCTION enforce_active_identity_authority();

DROP TRIGGER IF EXISTS applications_require_active_owner ON applications;
CREATE TRIGGER applications_require_active_owner BEFORE INSERT OR UPDATE OF owner_identity_id ON applications
FOR EACH ROW EXECUTE FUNCTION enforce_active_identity_authority();

DROP TRIGGER IF EXISTS organisations_require_active_owner ON organisations;
CREATE TRIGGER organisations_require_active_owner BEFORE INSERT OR UPDATE OF owner_identity_id ON organisations
FOR EACH ROW EXECUTE FUNCTION enforce_active_identity_authority();

DROP TRIGGER IF EXISTS memberships_require_active_authority ON organisation_memberships;
CREATE TRIGGER memberships_require_active_authority BEFORE INSERT OR UPDATE OF identity_id,organisation_id ON organisation_memberships
FOR EACH ROW EXECUTE FUNCTION enforce_active_identity_authority();

DROP TRIGGER IF EXISTS service_identities_require_active_authority ON service_identities;
CREATE TRIGGER service_identities_require_active_authority BEFORE INSERT OR UPDATE OF organisation_id ON service_identities
FOR EACH ROW EXECUTE FUNCTION enforce_active_identity_authority();

DROP TRIGGER IF EXISTS federation_resources_require_active_owner ON federation_resources;
CREATE TRIGGER federation_resources_require_active_owner BEFORE INSERT OR UPDATE OF owner_identity_id ON federation_resources
FOR EACH ROW EXECUTE FUNCTION enforce_active_identity_authority();

CREATE INDEX IF NOT EXISTS oauth_issued_tokens_identity_expiry_idx
  ON oauth_issued_tokens(identity_id,expires_at) WHERE expires_at>now();
