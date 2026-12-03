import { emailSchema, nameSchema } from "@gem/contracts";
import { createRemoteJWKSet, jwtVerify } from "jose";

export interface GoogleIdentity {
  subject: string;
  email: string;
  name: string;
  nonce: string;
}

export type GoogleIdentityVerifier = (token: string) => Promise<GoogleIdentity | null>;

export function createGoogleIdentityVerifier(clientId: string): GoogleIdentityVerifier {
  const keys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
  return async (token) => {
    try {
      const { payload } = await jwtVerify(token, keys, {
        algorithms: ["RS256"],
        issuer: ["https://accounts.google.com", "accounts.google.com"],
        audience: clientId,
        requiredClaims: ["exp", "sub", "nonce"],
      });
      const email = emailSchema.safeParse(payload.email);
      if (
        !payload.sub ||
        !email.success ||
        payload.email_verified !== true ||
        typeof payload.nonce !== "string" ||
        !/^[a-f0-9]{64}$/.test(payload.nonce)
      ) {
        return null;
      }
      const name = nameSchema.safeParse(payload.name);
      return {
        subject: payload.sub,
        email: email.data,
        name: name.success ? name.data : "BidForGem user",
        nonce: payload.nonce,
      };
    } catch {
      return null;
    }
  };
}
