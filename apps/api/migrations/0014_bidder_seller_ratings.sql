ALTER TABLE seller_ratings ADD COLUMN bidder_id uuid REFERENCES users(id);

UPDATE seller_ratings AS rating
SET bidder_id = auction.winner_id
FROM auctions AS auction
WHERE auction.id = rating.auction_id;

ALTER TABLE seller_ratings
  ALTER COLUMN bidder_id SET NOT NULL,
  DROP CONSTRAINT seller_ratings_pkey,
  ADD PRIMARY KEY (auction_id, bidder_id);
