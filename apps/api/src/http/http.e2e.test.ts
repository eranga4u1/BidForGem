import "reflect-metadata";
import { eq } from "drizzle-orm";
import { io, type Socket } from "socket.io-client";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AuctionExtendedEvent, BidPlacedEvent } from "@gem/contracts";
import { AuctionScheduler } from "./auctions/auction-scheduler.service.js";
import { closeAuction } from "../auctions/close-auction.js";
import { auctions, bids, media } from "../db/schema.js";
import { insertAuction, insertGem, type AuctionOverrides } from "../test/harness.js";
import { makeTestApi, type TestApi } from "../test/nest-app.js";

let api: TestApi;
let seq = 0;
const uniqueEmail = (): string => `u${++seq}-${Date.now()}@test.dev`;

beforeAll(async () => {
  api = await makeTestApi();
});
afterAll(async () => {
  await api.close();
});

const http = () => request(api.app.getHttpServer());

it("allows bidders to rate the seller and counts each bidder's edits once", async () => {
  const { seller, auctionId } = await sellerWithAuction();
  const winner = await register();
  const losingBidder = await register();
  const other = await register();
  const path = `/auctions/${auctionId}/seller-rating`;
  const put = (token: string, score: number) =>
    http().put(path).set("authorization", `Bearer ${token}`).send({ score });

  expect((await put(winner.token, 5)).status).toBe(403);
  expect((await bid(auctionId, losingBidder.token, 1000)).status).toBe(201);
  expect((await put(losingBidder.token, 5)).body).toEqual({
    average: 5,
    count: 1,
    canRate: true,
    myScore: 5,
  });
  expect((await bid(auctionId, winner.token, 1100)).status).toBe(201);
  await api.db
    .update(auctions)
    .set({ endAt: new Date(Date.now() - 1000), startAt: new Date(Date.now() - 10_000) })
    .where(eq(auctions.id, auctionId));
  expect(await closeAuction(api.db, auctionId)).toMatchObject({ ok: true, outcome: "sold" });
  expect((await put(seller.token, 5)).status).toBe(403);
  expect((await put(other.token, 5)).status).toBe(403);
  expect((await http().put(path).send({ score: 5 })).status).toBe(401);
  expect((await put(winner.token, 6)).status).toBe(400);
  expect((await put(winner.token, 5)).body).toEqual({
    average: 5,
    count: 2,
    canRate: true,
    myScore: 5,
  });
  expect((await put(winner.token, 3)).body).toEqual({
    average: 4,
    count: 2,
    canRate: true,
    myScore: 3,
  });
  expect((await http().get(path)).body).toEqual({
    average: 4,
    count: 2,
    canRate: false,
    myScore: null,
  });
});

it("locks a listing at the first bid and keeps a deleted sale visible only to its winner", async () => {
  const seller = await register();
  const buyer = await register();
  const loser = await register();
  const gem = await insertGem(api.db, seller.id);
  const auction = await insertAuction(api.db, gem.id);
  const path = `/gems/${gem.id}`;
  const owner = `Bearer ${seller.token}`;
  const bidder = `Bearer ${buyer.token}`;
  const auctionPrice = { auctionId: auction.id, startPrice: 2000 };
  await http().patch(path).set("authorization", owner).send({ auctionPrice }).expect(200);
  await bid(auction.id, buyer.token, 1500).expect(409);
  await bid(auction.id, loser.token, 2000).expect(201);
  await bid(auction.id, buyer.token, 5000).expect(201);
  await http()
    .patch(path)
    .set("authorization", owner)
    .send({ auctionPrice: { ...auctionPrice, startPrice: 3000 } })
    .expect(409);
  await http()
    .patch(path)
    .set("authorization", owner)
    .send({ title: "Updated sapphire" })
    .expect(409);
  await http()
    .patch(path)
    .set("authorization", owner)
    .send({ description: "Clearer notes" })
    .expect(200);
  await http().delete(path).set("authorization", owner).expect(409);
  await api.db
    .update(auctions)
    .set({ endAt: new Date(Date.now() - 1000) })
    .where(eq(auctions.id, auction.id));
  expect(await closeAuction(api.db, auction.id)).toMatchObject({ ok: true, outcome: "sold" });
  await http().delete(path).set("authorization", bidder).expect(403);
  await http().delete(path).set("authorization", owner).expect(200);
  await bid(auction.id, buyer.token, 9000).expect(404);
  for (const url of [
    path,
    `/auctions/${auction.id}`,
    `/auctions/${auction.id}/bids`,
    `/auctions/${auction.id}/seller-rating`,
  ]) {
    await http().get(url).expect(404);
    await http().get(url).set("authorization", `Bearer ${loser.token}`).expect(404);
    await http().get(url).set("authorization", bidder).expect(200);
  }
  for (const url of ["/auctions/my-bids", "/notifications", "/gems/mine"]) {
    const response = await http()
      .get(url)
      .set("authorization", `Bearer ${loser.token}`)
      .expect(200);
    expect(response.body).toMatchObject({ items: [] });
  }
  const won = await http().get("/auctions/my-bids").set("authorization", bidder).expect(200);
  expect(won.body).toMatchObject({ items: [{ auctionId: auction.id, outcome: "won" }] });
  const alerts = await http().get("/notifications").set("authorization", bidder).expect(200);
  expect((alerts.body as { items: { type: string }[] }).items.map((n) => n.type)).toContain(
    "AUCTION_WON",
  );
  const mine = await http().get("/gems/mine").set("authorization", owner).expect(200);
  const { items } = mine.body as { items: { deletedAt: string | null; gem: { id: string } }[] };
  expect(items.map((item) => item.gem.id)).toEqual([gem.id]);
  expect(items[0]?.deletedAt).toBeTypeOf("string");
});

it("wakes the closing scheduler when a seller starts a short auction", async () => {
  const seller = await register();
  const gem = await insertGem(api.db, seller.id);
  const kick = vi.spyOn(api.app.get(AuctionScheduler), "kick");
  try {
    await http()
      .post("/auctions")
      .set("authorization", `Bearer ${seller.token}`)
      .send({
        gemId: gem.id,
        startPrice: 1000,
        minIncrement: 100,
        currency: "LKR",
        durationSeconds: 60,
      })
      .expect(201);
    expect(kick).toHaveBeenCalledTimes(1);
  } finally {
    kick.mockRestore();
  }
});

interface Registered {
  token: string;
  id: string;
  name: string;
  email: string;
}

async function register(): Promise<Registered> {
  const email = uniqueEmail();
  const res = await http()
    .post("/auth/register")
    .send({ name: "Bidder", email, password: "Sapphire!Blue-42xz" });
  expect(res.status).toBe(201);
  const body = res.body as { tokens: { accessToken: string }; user: { id: string; name: string } };
  return { token: body.tokens.accessToken, id: body.user.id, name: body.user.name, email };
}

function bid(auctionId: string, token: string | null, amount: number) {
  const req = http().post(`/auctions/${auctionId}/bids`).send({ amount });
  return token ? req.set("authorization", `Bearer ${token}`) : req;
}

async function sellerWithAuction(
  overrides: AuctionOverrides = {},
): Promise<{ seller: Registered; auctionId: string }> {
  const seller = await register();
  const gem = await insertGem(api.db, seller.id, { status: "active" });
  const auction = await insertAuction(api.db, gem.id, {
    startPrice: 1000,
    minIncrement: 100,
    status: "active",
    ...overrides,
  });
  return { seller, auctionId: auction.id };
}

// --- socket helpers ---
function connect(): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = io(`${api.url}/auctions`, {
      transports: ["websocket"],
      forceNew: true,
      reconnection: false,
    });
    socket.on("connect", () => resolve(socket));
    socket.on("connect_error", reject);
  });
}
function waitFor<T>(socket: Socket, event: string, timeoutMs = 8000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), timeoutMs);
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}
function expectNoEvent(socket: Socket, event: string, windowMs = 800): Promise<void> {
  return new Promise((resolve, reject) => {
    const handler = (): void => reject(new Error(`unexpected ${event}`));
    socket.once(event, handler);
    setTimeout(() => {
      socket.off(event, handler);
      resolve();
    }, windowMs);
  });
}

describe("API e2e (HTTP + Socket.IO)", () => {
  it("GET /health reports ok", async () => {
    const res = await http().get("/health");
    expect(res.status).toBe(200);
    expect((res.body as { status: string }).status).toBe("ok");
  });

  it("makes an unsold auction and its listing seller-only, then makes only the repost public", async () => {
    const seller = await register();
    const buyer = await register();
    const gem = await insertGem(api.db, seller.id, { status: "active" });
    const now = Date.now();
    const previous = await insertAuction(api.db, gem.id, {
      status: "active",
      startAt: new Date(now - 7_200_000),
      endAt: new Date(now - 3_600_000),
      reservePrice: 5000,
      highestBid: 1500,
      highestBidderId: buyer.id,
    });
    await api.db.insert(bids).values({ auctionId: previous.id, bidderId: buyer.id, amount: 1500 });
    const [photo] = await api.db
      .insert(media)
      .values({
        gemId: gem.id,
        type: "photo",
        mime: "image/png",
        size: 100,
        status: "ready",
        storageKey: `photo-for-${gem.id}`,
        url: "https://images.example.test/gem.png",
      })
      .returning();
    if (!photo) throw new Error("Photo setup failed");

    expect(await closeAuction(api.db, previous.id)).toMatchObject({ ok: true, outcome: "closed" });

    const get = (path: string, token?: string) => {
      const result = http().get(path);
      return token ? result.set("authorization", `Bearer ${token}`) : result;
    };
    const auctionPath = `/auctions/${previous.id}`;
    const gemPath = `/gems/${gem.id}`;
    const paths = [auctionPath, `${auctionPath}/bids`, gemPath, `${gemPath}/media/${photo.id}/url`];
    for (const path of paths) {
      expect((await get(path)).status).toBe(404);
      expect((await get(path, buyer.token)).status).toBe(404);
      expect((await get(path, seller.token)).status).toBe(200);
    }
    const ownerHistory = await get(`${auctionPath}/bids`, seller.token);
    expect(ownerHistory.body.items).toMatchObject([{ amount: 1500 }]);
    expect(ownerHistory.headers["cache-control"]).toContain("no-store");
    for (const token of [undefined, buyer.token, seller.token]) {
      const market = await get(`/auctions?state=all&gemId=${gem.id}`, token);
      expect(market.status).toBe(200);
      expect(market.body.items).toEqual([]);
      expect((await get(`/auctions?state=ended&gemId=${gem.id}`, token)).body.items).toEqual([]);
      expect((await get("/gems", token)).body.items).not.toContainEqual(
        expect.objectContaining({ id: gem.id }),
      );
    }
    expect((await get("/auctions/my-bids", buyer.token)).body.items).not.toContainEqual(
      expect.objectContaining({ auctionId: previous.id }),
    );
    expect((await get("/gems/mine", seller.token)).body.items).toContainEqual(
      expect.objectContaining({ auction: expect.objectContaining({ id: previous.id }) }),
    );

    const reposted = await http()
      .post("/auctions")
      .set("authorization", `Bearer ${seller.token}`)
      .send({
        gemId: gem.id,
        startPrice: 800,
        minIncrement: 100,
        durationSeconds: 3600,
        currency: "LKR",
      });
    expect(reposted.status).toBe(201);
    const publicAuctions = await get(`/auctions?gemId=${gem.id}`);
    expect(publicAuctions.body.items).toMatchObject([
      { id: reposted.body.auction.id, status: "active", bidCount: 0 },
    ]);
    expect((await get(`/auctions?gemId=${gem.id}`, seller.token)).body.items).toEqual(
      publicAuctions.body.items,
    );
    expect((await get(gemPath)).status).toBe(200);
    expect((await get(auctionPath)).status).toBe(404);
    expect((await get(auctionPath, seller.token)).status).toBe(200);
  });

  it("rejects an unauthenticated bid with 401 before reaching placeBid", async () => {
    const { auctionId } = await sellerWithAuction();
    const res = await bid(auctionId, null, 1000);
    expect(res.status).toBe(401);
    expect(await api.db.$count(bids, eq(bids.auctionId, auctionId))).toBe(0);
  });

  it("persists a successful HTTP bid and updates the high-water mark", async () => {
    const { auctionId } = await sellerWithAuction();
    const bidder = await register();
    const res = await bid(auctionId, bidder.token, 1500);
    expect(res.status).toBe(201);

    const rows = await api.db.select().from(bids).where(eq(bids.auctionId, auctionId));
    expect(rows).toHaveLength(1);
    const [a] = await api.db.select().from(auctions).where(eq(auctions.id, auctionId));
    expect(a?.highestBid).toBe(1500);
    expect(a?.highestBidderId).toBe(bidder.id);
  });

  describe("PlaceBidRejection -> HTTP status mapping", () => {
    it("AUCTION_NOT_FOUND -> 404", async () => {
      const bidder = await register();
      const res = await bid("00000000-0000-0000-0000-000000000000", bidder.token, 1000);
      expect(res.status).toBe(404);
    });
    it("BID_TOO_LOW -> 409", async () => {
      const { auctionId } = await sellerWithAuction();
      const bidder = await register();
      const res = await bid(auctionId, bidder.token, 500);
      expect(res.status).toBe(409);
      expect((res.body as { error: { code: string } }).error.code).toBe("BID_TOO_LOW");
    });
    it("AUCTION_NOT_ACTIVE -> 409", async () => {
      const { auctionId } = await sellerWithAuction({ status: "scheduled" });
      const bidder = await register();
      expect((await bid(auctionId, bidder.token, 1000)).status).toBe(409);
    });
    it("AUCTION_NOT_STARTED -> 409", async () => {
      const now = Date.now();
      const { auctionId } = await sellerWithAuction({
        status: "active",
        startAt: new Date(now + 3_600_000),
        endAt: new Date(now + 7_200_000),
      });
      const bidder = await register();
      expect((await bid(auctionId, bidder.token, 1000)).status).toBe(409);
    });
    it("AUCTION_ENDED -> 409", async () => {
      const now = Date.now();
      const { auctionId } = await sellerWithAuction({
        status: "active",
        startAt: new Date(now - 7_200_000),
        endAt: new Date(now - 3_600_000),
      });
      const bidder = await register();
      expect((await bid(auctionId, bidder.token, 1000)).status).toBe(409);
    });
    it("SELF_BID_FORBIDDEN -> 403", async () => {
      const { seller, auctionId } = await sellerWithAuction();
      expect((await bid(auctionId, seller.token, 1000)).status).toBe(403);
    });
    it("ALREADY_HIGHEST_BIDDER -> 403", async () => {
      const { auctionId } = await sellerWithAuction();
      const bidder = await register();
      expect((await bid(auctionId, bidder.token, 1000)).status).toBe(201);
      expect((await bid(auctionId, bidder.token, 1100)).status).toBe(403);
    });
  });

  it("POST /auctions creates an auction and cancel succeeds with zero bids", async () => {
    const seller = await register();
    const gem = await insertGem(api.db, seller.id, { status: "active" });
    const createRes = await http()
      .post("/auctions")
      .set("authorization", `Bearer ${seller.token}`)
      .send({
        gemId: gem.id,
        startPrice: 1000,
        minIncrement: 100,
        currency: "USD",
        durationSeconds: 3600,
      });
    expect(createRes.status).toBe(201);
    const auctionId = (createRes.body as { auction: { id: string } }).auction.id;
    const cancelRes = await http()
      .post(`/auctions/${auctionId}/cancel`)
      .set("authorization", `Bearer ${seller.token}`);
    expect(cancelRes.status).toBe(201);
  });

  it("GET /auctions/:id/bids is paginated, newest first", async () => {
    const { auctionId } = await sellerWithAuction();
    for (const amount of [1000, 1100, 1200]) {
      const bidder = await register();
      expect((await bid(auctionId, bidder.token, amount)).status).toBe(201);
    }
    const res = await http().get(`/auctions/${auctionId}/bids`).query({ limit: 2 });
    expect(res.status).toBe(200);
    const items = (res.body as { items: { amount: number }[] }).items;
    expect(items.map((i) => i.amount)).toEqual([1200, 1100]);
  });

  it("emits bid:placed to the auction's room and NOT to another auction's room", async () => {
    const a = await sellerWithAuction();
    const b = await sellerWithAuction();
    const clientA = await connect();
    const clientB = await connect();
    await clientA.emitWithAck("join", { auctionId: a.auctionId });
    await clientB.emitWithAck("join", { auctionId: b.auctionId });

    const bidder = await register();
    const received = waitFor<BidPlacedEvent>(clientA, "bid:placed");
    const silent = expectNoEvent(clientB, "bid:placed");

    expect((await bid(a.auctionId, bidder.token, 1000)).status).toBe(201);

    const payload = await received;
    expect(payload.auctionId).toBe(a.auctionId);
    expect(payload.amount).toBe(1000);
    expect(payload.bidderDisplayName).toMatch(/^Bidder [0-9A-F]{12}$/);
    const historyA = await http().get(`/auctions/${a.auctionId}/bids`);
    expect(historyA.status).toBe(200);
    expect(historyA.body.items[0].bidderDisplayName).toBe(payload.bidderDisplayName);
    await silent;

    expect((await bid(b.auctionId, bidder.token, 1000)).status).toBe(201);
    const historyB = await http().get(`/auctions/${b.auctionId}/bids`);
    expect(historyB.status).toBe(200);
    expect(historyB.body.items[0].bidderDisplayName).not.toBe(payload.bidderDisplayName);

    clientA.disconnect();
    clientB.disconnect();
  });

  it("emits nothing when a bid is rejected", async () => {
    const { auctionId } = await sellerWithAuction();
    const client = await connect();
    await client.emitWithAck("join", { auctionId });
    const bidder = await register();
    const silent = expectNoEvent(client, "bid:placed");
    expect((await bid(auctionId, bidder.token, 100)).status).toBe(409);
    await silent;
    client.disconnect();
  });

  it("bid:placed payload contains no email, user id, or other PII", async () => {
    const { auctionId } = await sellerWithAuction();
    const client = await connect();
    await client.emitWithAck("join", { auctionId });
    const bidder = await register();
    const received = waitFor<Record<string, unknown>>(client, "bid:placed");
    expect((await bid(auctionId, bidder.token, 1000)).status).toBe(201);

    const payload = await received;
    expect(Object.keys(payload).sort()).toEqual([
      "amount",
      "auctionId",
      "bidCount",
      "bidderDisplayName",
      "endAt",
      "highestBid",
    ]);
    const json = JSON.stringify(payload);
    expect(json).not.toContain(bidder.id);
    expect(json).not.toContain(bidder.email);
    expect(payload.bidderDisplayName).not.toBe(bidder.name);
    client.disconnect();
  });

  it("anti-snipe: a bid inside the window emits auction:extended with the new end_at", async () => {
    const now = Date.now();
    const originalEnd = new Date(now + 10_000);
    const { auctionId } = await sellerWithAuction({
      status: "active",
      startAt: new Date(now - 60_000),
      endAt: originalEnd,
      antiSnipeWindowSeconds: 30,
      antiSnipeExtendSeconds: 60,
    });
    const client = await connect();
    await client.emitWithAck("join", { auctionId });
    const bidder = await register();
    const extended = waitFor<AuctionExtendedEvent>(client, "auction:extended");

    expect((await bid(auctionId, bidder.token, 1000)).status).toBe(201);

    const payload = await extended;
    expect(payload.auctionId).toBe(auctionId);
    expect(new Date(payload.endAt).getTime()).toBe(originalEnd.getTime() + 60_000);
    client.disconnect();
  });

  describe("password reset endpoints", () => {
    it("forgot-password returns an identical generic 200 for known and unknown emails", async () => {
      const seller = await register();
      const known = await http().post("/auth/forgot-password").send({ email: seller.email });
      const unknown = await http()
        .post("/auth/forgot-password")
        .send({ email: `missing-${Date.now()}@test.dev` });
      expect(known.status).toBe(200);
      expect(unknown.status).toBe(200);
      expect(known.body).toEqual({ ok: true });
      expect(unknown.body).toEqual(known.body);
    });

    it("reset-password rejects a bad token with a generic 400", async () => {
      const res = await http()
        .post("/auth/reset-password")
        .send({ token: "not-a-real-token", password: "Emerald!Green-99yz" });
      expect(res.status).toBe(400);
      expect((res.body as { error: { code: string } }).error.code).toBe("RESET_LINK_INVALID");
    });
  });
});
