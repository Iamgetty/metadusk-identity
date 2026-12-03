ALTER TABLE identities
  DROP CONSTRAINT IF EXISTS identities_status_check;

ALTER TABLE identities
  ADD CONSTRAINT identities_status_check
  CHECK (status IN ('active','suspended','pending_deletion','closed'));

ALTER TABLE identities
  ADD COLUMN IF NOT EXISTS deletion_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS deletion_scheduled_for timestamptz;

ALTER TABLE identities
  ADD CONSTRAINT identities_deletion_schedule_consistency
  CHECK (
    (status = 'pending_deletion'
      AND deletion_requested_at IS NOT NULL
      AND deletion_scheduled_for IS NOT NULL
      AND deletion_scheduled_for >= deletion_requested_at + interval '30 days')
    OR
    (status <> 'pending_deletion'
      AND deletion_requested_at IS NULL
      AND deletion_scheduled_for IS NULL)
  );

CREATE INDEX IF NOT EXISTS identities_pending_deletion_due_idx
  ON identities(deletion_scheduled_for, id)
  WHERE status = 'pending_deletion';
