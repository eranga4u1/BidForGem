# API documentation

The controller implementations under apps/api/src/http define routes and guards. Shared request and response schemas live in packages/contracts and client methods in packages/api-client.

| Controller group | Operations                                                                                                       |
| ---------------- | ---------------------------------------------------------------------------------------------------------------- |
| auth             | Register, login, Google challenge/login/link, refresh, logout, password recovery, read/update/delete own account |
| gems             | Browse, read, create, edit, publish, delete and list owned gems                                                  |
| gems media       | Request upload, complete upload, delete media and obtain access URL                                              |
| auctions         | Browse/read auctions, create/cancel, read bid history, list own bids and place bids                              |
| notifications    | List and mark read                                                                                               |
| admin            | Update posting fee                                                                                               |
| health           | Service health                                                                                                   |

Live auction events use the Socket.IO /auctions namespace. The initial rate-limiter update introduces zero API changes.

## Email verification

- POST /auth/email-verification/request requires an access token, uses the account email, and enforces a one-minute resend cooldown. An already verified account returns success. When email delivery is disabled or unavailable, the endpoint returns 503.
- POST /auth/email-verification/confirm accepts a JSON token and returns success once for a valid link. Expired, replaced and consumed tokens return EMAIL_VERIFICATION_INVALID.
- Auth responses can include emailVerified. This field records email ownership separately from seller and gemstone verification.

Auction creation accepts optional reserveHidden. Hidden amounts are returned to the seller in authenticated auction detail. Public list, detail and bid responses mask the amount.

Public bid history and bid:placed socket events return an auction-scoped alias in bidderDisplayName. Signing-key rotation changes these aliases.

### Seller ratings

GET /auctions/:id/seller-rating returns the seller average and rating count. An authenticated buyer with an accepted bid receives their score and can rate. PUT requires an accepted bid and accepts a score from 1 to 5. Repeated submissions update one rating per bidder and auction.

### Manual seller verification

GET /seller-verification/me returns the private verification status and contact/fee instructions. Admin-only GET /seller-verification/admin/:id retrieves the seller status by ID. Admin-only POST /seller-verification/admin/:id records identity or licence approval or rejection. Approval requires evidence and payment references and an actual fee amount; licence approval requires a future expiry. Rejection requires a seller-facing reason. The public gem detail exposes only identityVerified and licensedDealer.
