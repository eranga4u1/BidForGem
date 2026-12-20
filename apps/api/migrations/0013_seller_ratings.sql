CREATE TABLE seller_ratings (
  auction_id uuid PRIMARY KEY REFERENCES auctions(id),
  seller_id uuid NOT NULL REFERENCES users(id),
  score integer NOT NULL CHECK (score BETWEEN 1 AND 5)
);
CREATE INDEX seller_ratings_seller_id_idx ON seller_ratings (seller_id);
