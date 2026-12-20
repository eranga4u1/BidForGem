import "reflect-metadata";
import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeTestApi, type TestApi } from "../test/nest-app.js";
import { users, sellerVerificationReviews } from "../db/schema.js";

/**
 * Seller name + contact numbers on listings, end to end over HTTP — including
 * the optional-auth guard that decides whether the viewer is signed in, which
 * is what gates disclosure of the numbers.
 */
let api: TestApi;
let seq = 0;
const uniqueEmail = (): string => `c${++seq}-${Date.now()}@test.dev`;

beforeAll(async () => {
  api = await makeTestApi();
});
afterAll(async () => {
  await api.close();
});

const http = () => request(api.app.getHttpServer());

async function register(phone?: string): Promise<{ token: string; id: string }> {
  const res = await http()
    .post("/auth/register")
    .send({
      name: "Sam Seller",
      email: uniqueEmail(),
      password: "Sapphire!Blue-42xz",
      ...(phone ? { phone } : {}),
    });
  expect(res.status).toBe(201);
  const body = res.body as { tokens: { accessToken: string }; user: { id: string } };
  return { token: body.tokens.accessToken, id: body.user.id };
}

async function draftGem(token: string): Promise<string> {
  const res = await http()
    .post("/gems")
    .set("authorization", `Bearer ${token}`)
    .send({ title: "Blue Sapphire", type: "sapphire", carat: 2.5 });
  expect(res.status).toBe(201);
  return (res.body as { gem: { id: string } }).gem.id;
}

const publish = (token: string, gemId: string) =>
  http().post(`/gems/${gemId}/publish`).set("authorization", `Bearer ${token}`);

type Detail = { gem: { seller: { name: string; phones: string[] | null } } };

describe("seller contact numbers", () => {
  it("requires admin review and confirmed fee evidence before displaying separate badges", async () => {
    const seller = await register("077 123 4567");
    const admin = await register();
    await api.db.update(users).set({ role: "admin" }).where(eq(users.id, admin.id));
    const gemId = await draftGem(seller.token);
    expect((await publish(seller.token, gemId)).status).toBe(201);
    const path = `/seller-verification/admin/${seller.id}`;
    const approve = {
      kind: "identity",
      decision: "approved",
      evidenceReference: "CASE-123",
      paymentReference: "RECEIPT-123",
      feeMinorUnits: 50000,
    };
    const post = (token: string, data: object) =>
      http().post(path).set("authorization", `Bearer ${token}`).send(data);
    expect((await http().get("/seller-verification/me")).status).toBe(401);
    expect((await http().get(path).set("authorization", `Bearer ${seller.token}`)).status).toBe(
      403,
    );
    expect(
      (await http().get(path).set("authorization", `Bearer ${admin.token}`)).body,
    ).toMatchObject({ sellerId: seller.id, sellerName: "Sam Seller" });
    expect((await post(seller.token, approve)).status).toBe(403);
    expect((await post(admin.token, { kind: "identity", decision: "approved" })).status).toBe(400);
    expect((await post(admin.token, approve)).status).toBe(201);
    const publicDetail = () => http().get(`/gems/${gemId}`);
    expect((await publicDetail()).body.gem.seller).toMatchObject({
      identityVerified: true,
      licensedDealer: false,
    });
    expect(JSON.stringify((await publicDetail()).body)).not.toContain("CASE-123");
    expect(
      (
        await post(admin.token, {
          ...approve,
          kind: "licence",
          licenceExpiresAt: new Date(Date.now() - 1000).toISOString(),
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await post(admin.token, {
          ...approve,
          kind: "licence",
          licenceExpiresAt: new Date(Date.now() + 60_000).toISOString(),
        })
      ).status,
    ).toBe(201);
    expect((await publicDetail()).body.gem.seller).toMatchObject({
      identityVerified: true,
      licensedDealer: true,
    });
    await api.db
      .update(users)
      .set({ dealerLicenceExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(users.id, seller.id));
    expect((await publicDetail()).body.gem.seller).toMatchObject({
      identityVerified: true,
      licensedDealer: false,
    });
    expect(
      (
        await post(admin.token, {
          kind: "identity",
          decision: "rejected",
          reason: "Evidence no longer valid",
        })
      ).status,
    ).toBe(201);
    const status = await http()
      .get("/seller-verification/me")
      .set("authorization", `Bearer ${seller.token}`);
    expect(status.body).toMatchObject({
      identityVerified: false,
      identityDecision: "rejected",
      identityReason: "Evidence no longer valid",
      licensedDealer: false,
    });
    expect(
      await api.db.$count(
        sellerVerificationReviews,
        eq(sellerVerificationReviews.sellerId, seller.id),
      ),
    ).toBe(3);
  });

  it("requires a contact number to publish; adding one via the profile unblocks it", async () => {
    const seller = await register(); // no phone at sign-up
    const gemId = await draftGem(seller.token);

    const blocked = await publish(seller.token, gemId);
    expect(blocked.status).toBe(409);
    expect((blocked.body as { error: { code: string } }).error.code).toBe("CONTACT_REQUIRED");

    const saved = await http()
      .patch("/auth/me")
      .set("authorization", `Bearer ${seller.token}`)
      .send({ name: "Sam Seller", phone: "077 123 4567" });
    expect(saved.status).toBe(200);

    expect((await publish(seller.token, gemId)).status).toBe(201);
  });

  it("shows the seller's name to everyone but numbers only to signed-in viewers", async () => {
    const seller = await register("077 123 4567");
    await http()
      .patch("/auth/me")
      .set("authorization", `Bearer ${seller.token}`)
      .send({ name: "Sam Seller", phone2: "+94 11 234 5678" });
    const gemId = await draftGem(seller.token);
    expect((await publish(seller.token, gemId)).status).toBe(201);

    const anon = await http().get(`/gems/${gemId}`);
    expect(anon.status).toBe(200);
    expect((anon.body as Detail).gem.seller).toEqual({
      name: "Sam Seller",
      phones: null,
      identityVerified: false,
      licensedDealer: false,
    });

    const buyer = await register();
    const signedIn = await http()
      .get(`/gems/${gemId}`)
      .set("authorization", `Bearer ${buyer.token}`);
    expect((signedIn.body as Detail).gem.seller).toEqual({
      name: "Sam Seller",
      phones: ["077 123 4567", "+94 11 234 5678"],
      identityVerified: false,
      licensedDealer: false,
    });
  });

  it("never exposes seller numbers on the browse list (no bulk harvesting)", async () => {
    const seller = await register("077 765 4321");
    const gemId = await draftGem(seller.token);
    expect((await publish(seller.token, gemId)).status).toBe(201);

    const buyer = await register();
    const list = await http().get("/gems").set("authorization", `Bearer ${buyer.token}`);
    expect(list.status).toBe(200);
    expect(JSON.stringify(list.body)).not.toContain("077 765 4321");
  });

  it("removes both published contact numbers and rejects the deleted seller's access token", async () => {
    const seller = await register("077 123 4567");
    const authorization = `Bearer ${seller.token}`;
    const saved = await http()
      .patch("/auth/me")
      .set("authorization", authorization)
      .send({ name: "Sam Seller", phone2: "+94 11 234 5678" });
    expect(saved.status).toBe(200);
    const gemId = await draftGem(seller.token);
    expect((await publish(seller.token, gemId)).status).toBe(201);
    const buyer = await register();
    const detail = () => http().get(`/gems/${gemId}`).set("authorization", `Bearer ${buyer.token}`);
    const before = await detail();
    expect((before.body as Detail).gem.seller.phones).toEqual(["077 123 4567", "+94 11 234 5678"]);

    const deleted = await http()
      .delete("/auth/me")
      .set("authorization", authorization)
      .send({ password: "Sapphire!Blue-42xz" });
    expect(deleted.status).toBe(200);

    const after = await detail();
    expect(after.status).toBe(200);
    expect((after.body as Detail).gem.seller).toEqual({
      name: "Deleted user",
      phones: [],
      identityVerified: false,
      licensedDealer: false,
    });
    const edit = await http()
      .patch("/auth/me")
      .set("authorization", authorization)
      .send({ name: "Sam Seller", phone: "077 123 4567" });
    expect(edit.status).toBe(401);
  });

  it("profile update: omitted numbers are kept, blank clears, invalid is rejected", async () => {
    const user = await register("077 111 2222");
    const me = (token: string) => http().get("/auth/me").set("authorization", `Bearer ${token}`);
    const patch = (body: object) =>
      http().patch("/auth/me").set("authorization", `Bearer ${user.token}`).send(body);

    // Name-only update (e.g. an older app build) keeps the stored number.
    expect((await patch({ name: "Renamed" })).status).toBe(200);
    expect((await me(user.token)).body.user).toMatchObject({
      name: "Renamed",
      phone: "077 111 2222",
    });

    expect((await patch({ name: "Renamed", phone: "abc" })).status).toBe(400);

    expect((await patch({ name: "Renamed", phone: "" })).status).toBe(200);
    expect((await me(user.token)).body.user.phone).toBeNull();
  });
});
