import "reflect-metadata";
import { eq } from "drizzle-orm";
import request from "supertest";
import { expect, it } from "vitest";
import { users } from "../db/schema.js";
import { createLogEmailProvider } from "../email/log-provider.js";
import { makeTestApi } from "../test/nest-app.js";

it("requires an authenticated request and confirms only the latest unexpired link once", async () => {
  const provider = createLogEmailProvider();
  const api = await makeTestApi({
    email: {
      provider,
      config: {
        enabled: true,
        from: "test@example.com",
        apiKey: null,
        appBaseUrl: "https://example.com",
      },
    },
  });
  try {
    const http = request(api.app.getHttpServer());
    const register = await http.post("/auth/register").send({
      name: "Bidder",
      email: "bidder@example.com",
      password: "Sapphire!Blue-42xz",
    });
    expect(register.status).toBe(201);
    expect(register.body.user.emailVerified).toBe(false);
    const authorization = `Bearer ${register.body.tokens.accessToken}`;
    const requestLink = () => http.post("/auth/email-verification/request").set({ authorization });
    const confirm = (token: string) =>
      http.post("/auth/email-verification/confirm").send({ token });
    const lastToken = () => {
      const text = provider.sent.at(-1)?.text ?? "";
      const token = /verify-email#([\w-]{43})/.exec(text)?.[1];
      if (!token) throw new Error("Verification token missing from test email");
      return token;
    };

    expect((await http.post("/auth/email-verification/request")).status).toBe(401);
    expect((await requestLink()).status).toBe(200);
    const expired = lastToken();
    expect((await requestLink()).status).toBe(429);
    const account = eq(users.id, register.body.user.id as string);
    await api.db
      .update(users)
      .set({ emailVerificationExpiresAt: new Date(0) })
      .where(account);
    expect((await confirm(expired)).status).toBe(400);
    expect((await requestLink()).status).toBe(200);
    const fresh = lastToken();
    expect((await confirm(expired)).status).toBe(400);
    const results = await Promise.all([confirm(fresh), confirm(fresh)]);
    expect(results.map(({ status }) => status).sort()).toEqual([200, 400]);

    const me = await http.get("/auth/me").set({ authorization });
    expect(me.body.user).toMatchObject({ emailVerified: true, verified: false });
    expect((await requestLink()).status).toBe(200);
    expect(lastToken()).toBe(fresh);
  } finally {
    await api.close();
  }
});
