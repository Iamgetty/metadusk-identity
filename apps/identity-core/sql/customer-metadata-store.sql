CREATE TABLE IF NOT EXISTS dii_customer_metadata (
  tenant_id text NOT NULL,
  namespace text NOT NULL,
  record_id text NOT NULL,
  owner_id text,
  secret_hash text,
  payload jsonb NOT NULL,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, namespace, record_id)
);
CREATE INDEX IF NOT EXISTS dii_customer_metadata_owner_idx
  ON dii_customer_metadata (tenant_id, namespace, owner_id);
CREATE INDEX IF NOT EXISTS dii_customer_metadata_expiry_idx
  ON dii_customer_metadata (expires_at) WHERE expires_at IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS dii_customer_metadata_federation_audience_uq
  ON dii_customer_metadata (tenant_id, (payload->>'audience'))
  WHERE namespace='federation' AND payload->>'status'='active';
