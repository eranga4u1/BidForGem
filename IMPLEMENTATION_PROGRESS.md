# Implementation progress

Phase 1 has started. The tracked application inventory and implementation order are in FEATURE_AUDIT.md and IMPLEMENTATION_PLAN.md.

The authentication rate limiter now expires and periodically removes stale buckets during requests. The sliding-window limits and successful-login reset remain in place. This change requires zero migrations, API contract changes, dependencies or environment variables.

All other incomplete items remain open. See SECURITY_AUDIT.md and INTEGRATION_REQUIREMENTS.md for production dependencies.

### Email verification

Users can request a 24-hour verification link from the web profile and confirm it from the email. The API stores token hashes and consumes the current token atomically. Migration 0011 is additive. Shared contracts and the API client support the new workflow. Existing login, bidding and listing access continue under their current requirements. Email verification starts on request from Profile. Android users can request a link from Profile and confirm it in the browser. Profile refreshes the verification status when opened or when the app returns to the foreground. Seller onboarding and live email delivery validation are pending.

### Hidden auction reserve

Sellers can hide the reserve amount in web auction creation and Android creation and reposting. Closing still uses the stored reserve. The remaining Phase 1 gaps are tracked in FEATURE_AUDIT.md.

### Public bidder privacy

Public bid history and live bidding now show an auction-scoped alias in the existing bidder display field. Web and Android use that field. The database continues to record the actual bidder for auction integrity.

### Seller ratings

Web and Android auction pages show the seller’s average score and rating count. Every buyer with an accepted bid can give or update one 1–5 star rating per auction, including while bidding is active and when someone else wins. Payment, delivery confirmation, verified-purchase reviews, written reviews and moderation remain open.

### Manual seller verification

Profile on web and Android now shows the seller ID, administrator contact, processing fee and review statuses. The administrator web portal accepts the seller ID and records distinct identity and licence decisions, evidence and actual payment references, fee received, licence expiry, and rejection reasons. Document submission and payment collection take place directly with the administrator outside this app. Public listing and auction screens show the identity and valid licence badges only after their corresponding approval. Reviews are recorded in an append-only database history. Production contact and processing fee configuration are pending.

Seller verification is voluntary. Unverified sellers retain their ordinary listing and auction access, subject to existing marketplace rules. The processing fee applies only to sellers who request verification. Bidder feedback and optional evidence-backed badges are separate reputation signals.
