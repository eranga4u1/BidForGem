ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE users ADD COLUMN google_subject text UNIQUE;

CREATE TABLE google_auth_challenges (
  nonce_hash text PRIMARY KEY,
  purpose text NOT NULL,
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE INDEX google_auth_challenges_expires_at_idx ON google_auth_challenges (expires_at);
