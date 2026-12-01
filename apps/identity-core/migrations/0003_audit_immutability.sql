CREATE OR REPLACE FUNCTION prevent_identity_audit_event_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'identity audit events are append-only' USING ERRCODE = '55000';
END;
$$;

DROP TRIGGER IF EXISTS identity_audit_events_immutable ON identity_audit_events;
CREATE TRIGGER identity_audit_events_immutable
BEFORE UPDATE OR DELETE ON identity_audit_events
FOR EACH ROW EXECUTE FUNCTION prevent_identity_audit_event_mutation();
