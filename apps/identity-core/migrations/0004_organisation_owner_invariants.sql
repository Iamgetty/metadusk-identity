ALTER TABLE organisation_memberships
  ADD CONSTRAINT organisation_owner_membership_must_be_active
  CHECK (role <> 'owner' OR status = 'active');

ALTER TABLE organisations
  ADD CONSTRAINT organisations_owner_membership_fk
  FOREIGN KEY (id,owner_identity_id)
  REFERENCES organisation_memberships(organisation_id,identity_id)
  DEFERRABLE INITIALLY DEFERRED;

CREATE OR REPLACE FUNCTION protect_organisation_owner_membership()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.role = 'owner' AND EXISTS (
    SELECT 1 FROM organisations
    WHERE id = OLD.organisation_id AND owner_identity_id = OLD.identity_id
  ) AND (NEW.role <> 'owner' OR NEW.status <> 'active') THEN
    RAISE EXCEPTION 'organisation owner membership cannot be demoted or suspended'
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS organisation_owner_membership_protected ON organisation_memberships;
CREATE TRIGGER organisation_owner_membership_protected
BEFORE UPDATE ON organisation_memberships
FOR EACH ROW EXECUTE FUNCTION protect_organisation_owner_membership();
