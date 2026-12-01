ALTER TABLE oauth_signing_keys
  ADD CONSTRAINT oauth_signing_keys_ed25519_public_only
  CHECK (
    jsonb_typeof(public_jwk) = 'object'
    AND public_jwk->>'kty' = 'OKP'
    AND public_jwk->>'crv' = 'Ed25519'
    AND public_jwk->>'x' ~ '^[A-Za-z0-9_-]{43} (public_jwk ?| ARRAY['d','p','q','dp','dq','qi','oth','k'])
  );

    AND (NOT (public_jwk ? 'use') OR public_jwk->>'use' = 'sig')
    AND (NOT (public_jwk ? 'alg') OR public_jwk->>'alg' = 'EdDSA')
    AND (NOT (public_jwk ? 'kid') OR public_jwk->>'kid' = kid)
    AND NOT (public_jwk ?| ARRAY['d','p','q','dp','dq','qi','oth','k'])
  );
