import { exportJWK, generateKeyPair, SignJWT, type JWTPayload } from "jose";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createGoogleIdentityVerifier } from "./google-identity.js";

describe("Google identity verification", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("verifies Google's signature and checks that the credential belongs to this client", async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const jwk = { ...(await exportJWK(publicKey)), kid: "test-google-key", alg: "RS256" };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ keys: [jwk] })));

    const clientId = "bidforgem-test.apps.googleusercontent.com";
    const verify = createGoogleIdentityVerifier(clientId);
    const payload: JWTPayload = {
      iss: "https://accounts.google.com",
      aud: clientId,
      sub: "google-account-id",
      exp: Math.floor(Date.now() / 1000) + 60,
      email: "buyer@example.com",
      email_verified: true,
      name: "Buyer",
      nonce: "a".repeat(64),
    };
    const sign = (overrides: JWTPayload = {}, key = privateKey): Promise<string> =>
      new SignJWT({ ...payload, ...overrides })
        .setProtectedHeader({ alg: "RS256", kid: jwk.kid })
        .sign(key);

    expect(await verify(await sign())).toEqual({
      subject: payload.sub,
      email: payload.email,
      name: payload.name,
      nonce: payload.nonce,
    });
    expect(await verify(await sign({ aud: "other.apps.googleusercontent.com" }))).toBeNull();
    expect(await verify(await sign({ exp: 1 }))).toBeNull();
    expect(await verify(await sign({ email_verified: false }))).toBeNull();
    const otherKey = await generateKeyPair("RS256");
    expect(await verify(await sign({}, otherKey.privateKey))).toBeNull();
  });
});
