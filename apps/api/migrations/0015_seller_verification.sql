ALTER TABLE users
  ADD COLUMN identity_verified_at timestamptz,
  ADD COLUMN dealer_licence_expires_at timestamptz;

CREATE TABLE seller_verification_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL REFERENCES users(id),
  reviewer_id uuid NOT NULL REFERENCES users(id),
  kind text NOT NULL CHECK (kind IN ('identity', 'licence')),
  decision text NOT NULL CHECK (decision IN ('approved', 'rejected')),
  evidence_reference text,
  payment_reference text,
  fee_minor_units integer,
  licence_expires_at timestamptz,
  reason text,
  reviewed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX seller_verification_reviews_seller_idx ON seller_verification_reviews(seller_id);
