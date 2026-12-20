# Test report

## Phase 1 authentication rate-limit update

- Rate limiter regression test passed (1 test). Covers expiration, an active bucket surviving cleanup, and explicit reset.
- Authentication and password reset suites passed (31 tests).
- API TypeScript check passed.
- Prettier and git diff whitespace checks passed for the source changes.
- Workspace baseline suite started before the patch. Contracts (28), API client (6) and web (11) passed. All 217 API test assertions passed, but the workspace command exited with code 1 because the bid and auction-close concurrency suites timed out in PostgreSQL teardown.
- Live payment, export, mobile device and production infrastructure tests are outstanding. No financial transactions were executed.

## Email verification

The HTTP integration test passed against PGlite with a recording email provider. It exercises the additive migration, authentication, request cooldown, expiry, token replacement, simultaneous redemption, and profile verification state. Live email delivery has yet to be tested.

Post-change checks also passed for 50 authentication and HTTP regression tests, 11 web tests, 6 shared API-client tests and 28 contract tests. API and web type checks and targeted lint checks passed.

## Android email verification

Mobile TypeScript and Android Expo bundle export passed. The installed-app flow and live email delivery still need device testing.

## Hidden auction reserve

The targeted service integration test passed with migration 0012. It verifies seller visibility and masking in public list and buyer detail responses. Workspace type checking and git diff whitespace checks passed.

## Public bidder privacy

All 23 auction service tests and 19 HTTP and Socket.IO tests passed. Tests confirm that history and live events use the same alias, the same bidder gets a different alias in another auction, and the public event omits account identity. The API type check and source formatting checks passed.

## Local smoke test

The development API ran against disposable embedded PostgreSQL. Health, registration, listing publication, seller-only hidden reserve access, bid placement, and bidder aliases in history passed over local HTTP. Next.js returned HTTP 200 for the home and email verification routes. The email verification route rendered its confirmation control. Verification and rate limiting integration tests passed with test email delivery. Real email delivery and the installed Android flow were outside this run.

## Android emulator smoke test

Expo Go ran the local Android bundle against a disposable embedded PostgreSQL API. Passed on-device: registration, password sign-in, sign-out, auction browse and countdown, bid placement, auction-scoped bidder aliases, My bids, My listings, publishing a gemstone and starting an auction, hidden reserve creation and public masking, seller self-bid restriction, and live bid updates triggered by a second test user.

Profile displayed the email verification action and handled unavailable delivery on the email-disabled API. Email delivery and link completion were not tested on Android. Native Google Sign-In requires a development or Play build. See the follow-up device results below.

## Android emulator follow-up

- Contact edits persisted and appeared on the seller’s auction screen.
- A generated JPEG was selected in the Android picker, uploaded, and published with the test listing.
- Forgot password displayed the generic confirmation. The local provider did not send real email.
- With the scheduler enabled against the disposable database, the one-minute auction closed without a sale. Android showed the closed state and reposted it as a separate live auction. The new auction retained the hidden reserve.
- Deleting the disposable account from Android returned to signed-out browse. The API rejected subsequent sign-in.
- Twelve targeted API tests passed across password reset, email verification, and Google identity. Device completion of email links and native Google Sign-In remain unverified.

### Android comparison against Git HEAD 32fa13a

| Area                               | Previous revision                           | Current workspace                                                                 |
| ---------------------------------- | ------------------------------------------- | --------------------------------------------------------------------------------- |
| Profile                            | Contact numbers and account actions         | Adds request for email verification and updates the badge on returning to Profile |
| Auction creation and repost        | Reserve amount was public                   | Adds the seller’s hide-reserve option and carries it forward during repost        |
| Public bid history and live events | Bidder account name                         | Auction-specific alias                                                            |
| Auth API                           | Expired rate-limit entries stayed in memory | Expired entries are periodically removed                                          |

## Seller ratings

All 20 API HTTP and Socket.IO tests and 12 web tests passed. The rating tests cover auction winner eligibility, unauthorized users, invalid scores, one rating per auction, editing, public aggregation, and the web rating control. Workspace type checking passed. The Android UI has not been retested on the emulator with this update.

### Android seller rating device test

Passed in Expo Go on the Android emulator against a fresh disposable local PostgreSQL database. The auction settled with a winner. The winner submitted four stars from the Android rating card, changed the score to five, and reopened the auction to confirm the selection persisted. The public summary showed one rating after both submissions. Screenshot: artifacts/bidforgem-rating-result.png.

### Expanded rating eligibility

The updated API integration suite passed all 20 tests. It verifies a bidder can rate before the auction closes, two different bidders can rate the same auction, editing a score preserves the count, and sellers, non-bidders and anonymous users are rejected. Workspace type checking passed. Updated Android eligibility has yet to be retested on the emulator.

## Manual seller verification

Twenty-six API HTTP tests and 12 web tests passed. A final focused six-test seller contact and verification suite passed after the admin lookup was extended. Tests cover admin-only lookup/review, missing fee evidence, public badge visibility, private case references, licence expiry, rejection and review history. Workspace type checking passed. Android device and admin browser testing are pending; production fee collection and evidence submission are handled manually.

### Optional seller verification on Android

Passed on the Android emulator with a fresh disposable local API. An unverified seller published an auction without a verification fee. Android Profile showed verification as optional, administrator contact, the test fee amount, and unverified status. After dummy approvals recorded through the administrator API, Refresh status showed both checks verified. A signed-out Android visitor saw both badges. A dummy licence revocation removed the licence badge after reopening the auction and preserved the identity badge. No real documents or payments were used. Screenshots: artifacts/bidforgem-verification-profile.png, artifacts/bidforgem-verification-buyer.png, artifacts/bidforgem-verification-revoked.png.

## Production readiness local validation

- Full workspace test run passed: 222 API tests, 28 shared contract tests, 6 API-client tests, and 12 web tests (268 total). Both real PostgreSQL concurrency suites completed successfully, including shutdown, in the approved local Windows test run.
- A new separate migration upgrade test passed using existing pre-upgrade accounts, a sold auction, a bid, and a legacy seller rating. It confirmed preservation, rating backfill and repeat migration idempotency.
- Workspace type checking passed. Workspace lint passed with three existing console warnings in the R2 CORS script and mail preview. A seller-rating lint error was fixed and checked again. The web suite passed again after updating an asynchronous test assertion.
- Production API and web builds passed. The compiled API booted with NODE_ENV=production against a fresh embedded PostgreSQL database. Health, registration and seller verification status passed.
- The compiled Next.js production server returned HTTP 200 for the home, login, profile, email verification and admin seller verification routes.
- Android production-configured Expo bundle export passed. This verifies JavaScript bundling and assets. A signed native APK/AAB and its Google Sign-In flow have not been tested.
- All tests used local disposable databases and test emails. Production database backup/restore, live email delivery, production configuration and deployment remain unverified. No payments or production deployments were performed.
