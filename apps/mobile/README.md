# @gem/mobile — BidForGem (Expo / React Native)

The iOS + Android app for the Gem auction platform. Built with **Expo (SDK 57)**
and **expo-router**, it reuses the shared `@gem/api-client` and `@gem/types`
packages and talks to the same API as the web app — including live bidding over
Socket.IO.

## Screens

- **Browse** (`app/index.tsx`) — live auctions from the API, pull-to-refresh.
- **Auction room** (`app/auctions/[id].tsx`) — server-driven countdown, live
  `bid:placed` / `auction:extended` / `auction:closed` updates over the socket,
  optimistic bidding with rollback on rejection.
- **Auth** (`app/login.tsx`, `app/register.tsx`) — access token in memory,
  refresh token in the OS keychain via `expo-secure-store`.

## Run it

The shared packages are consumed as built output, so build them once first:

```bash
# from the repo root
pnpm build            # builds @gem/types + @gem/api-client (and everything else)
pnpm --filter @gem/mobile start
```

Then press `a` (Android emulator), `i` (iOS simulator, macOS only), or scan the
QR code with the **Expo Go** app on your phone.

### Pointing at a different API

Defaults to the hosted API. Override per run with env vars (Expo inlines
`EXPO_PUBLIC_*` at build time):

```bash
EXPO_PUBLIC_API_URL=http://192.168.1.20:4000 pnpm --filter @gem/mobile start
```

> On a physical device, `localhost` refers to the phone — use your machine's LAN
> IP for a local API.

### Google Sign-In on Android

In Google Cloud, configure an Android OAuth client for `com.bidforgem.app` and
the SHA-1 of each certificate used to sign an install you want to test. Use the
Play App Signing certificate for installs from the closed-testing track. Create
a Web application OAuth client in the same Google Cloud project and set its
public client ID as `GOOGLE_WEB_CLIENT_ID` on the API and
`EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` in the Expo build environment. Test in an
Android development build or a Play-installed build.

## Building for the stores

Use **EAS Build** (no Mac required for the cloud build):

```bash
npm i -g eas-cli
eas build --platform android    # .aab for Google Play
eas build --platform ios        # .ipa (needs an Apple Developer account)
```

## Telling users about a new version

From 1.0.7 (versionCode 15) the app checks `GET /mobile-version` on launch and
shows an "Update available" prompt. After a release is fully rolled out on Google
Play, set `MOBILE_LATEST_VERSION_CODE` on the API to its versionCode. Setting it
earlier sends users to a store page without the update.

Set `MOBILE_MIN_VERSION_CODE` only when older versions stop working with the API.
Those users can't use the app until they update.
