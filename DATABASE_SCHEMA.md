# Database schema

PostgreSQL via Drizzle. The canonical SQL history is apps/api/migrations/0001 through 0015. The typed shape is apps/api/src/db/schema.ts.

| Tables                                | Purpose                                                            |
| ------------------------------------- | ------------------------------------------------------------------ |
| users, google_auth_challenges         | Accounts, roles, provider identity and one-time sign-in challenges |
| refresh_tokens, password_reset_tokens | Session renewal and recovery                                       |
| gems, media                           | Seller listings and associated media                               |
| auctions, bids                        | Auction terms, state and bid records                               |
| notifications, app_settings           | User notifications and marketplace settings                        |
| _migrations                           | Applied SQL migration history                                      |

Money is stored in integer minor units and carat weight in thousandths. There is no schema change in the initial rate-limiter update.

Migration 0011 adds nullable email verification time, token hash and expiry columns on users and a unique index for token lookup. Existing users can request verification from their web profile. Only the token hash is stored, and confirmation clears it atomically.

Migration 0012 adds a reserve_hidden flag to auctions. Existing rows default to visible reserves.

Migration 0013 adds seller_ratings, one row per auction, with an indexed seller reference and a score constrained to 1–5.

Migration 0014 attributes existing ratings to their auction winners, then changes the primary key to the auction and bidder pair.

Migration 0015 adds separate identity verification and licence expiry fields on users and the seller_verification_reviews decision history. All existing users default to unverified.
