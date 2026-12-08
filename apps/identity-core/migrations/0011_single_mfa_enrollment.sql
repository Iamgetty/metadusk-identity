-- Only one live enrollment challenge may exist per identity. Older pending
-- challenges are discarded before enforcing the invariant.
DELETE FROM identity_mfa_enrollments
WHERE challenge_id NOT IN (
  SELECT DISTINCT ON (identity_id) challenge_id
  FROM identity_mfa_enrollments
  WHERE expires_at > now()
  ORDER BY identity_id, created_at DESC, challenge_id DESC
);

CREATE UNIQUE INDEX IF NOT EXISTS identity_mfa_enrollments_one_per_identity_idx
  ON identity_mfa_enrollments(identity_id);
