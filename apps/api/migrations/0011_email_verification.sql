ALTER TABLE users
  ADD COLUMN email_verified_at timestamptz,
  ADD COLUMN email_verification_token_hash text,
  ADD COLUMN email_verification_expires_at timestamptz;

CREATE UNIQUE INDEX users_email_verification_token_hash_uq
  ON users (email_verification_token_hash);
