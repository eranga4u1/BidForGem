import { readdir, readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { createPgliteDatabase } from "./client.js";
import { runMigrations } from "./migrate.js";

it("upgrades existing accounts, auctions and seller ratings without losing their data", async () => {
  const { client, driver } = createPgliteDatabase();
  const directory = new URL("../../migrations/", import.meta.url);
  const sellerId = "00000000-0000-4000-8000-000000000001";
  const bidderId = "00000000-0000-4000-8000-000000000002";
  const gemId = "00000000-0000-4000-8000-000000000003";
  const auctionId = "00000000-0000-4000-8000-000000000004";

  try {
    await client.exec(
      "CREATE TABLE _migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());",
    );
    const files = (await readdir(directory)).filter((name) => name.endsWith(".sql")).sort();
    for (const file of files.filter((name) => name < "0014")) {
      await client.exec(await readFile(new URL(file, directory), "utf8"));
      await client.query("INSERT INTO _migrations (name) VALUES ($1)", [file]);
      if (!file.startsWith("0010")) continue;

      await client.query(
        "INSERT INTO users (id, name, email, password_hash) VALUES ($1, 'Seller', 'seller@example.test', 'fixture-hash'), ($2, 'Buyer', 'buyer@example.test', 'fixture-hash')",
        [sellerId, bidderId],
      );
      await client.query(
        "INSERT INTO gems (id, seller_id, title, type, carat_milli, status) VALUES ($1, $2, 'Sapphire', 'sapphire', 2000, 'sold')",
        [gemId, sellerId],
      );
      await client.query(
        "INSERT INTO auctions (id, gem_id, start_price, reserve_price, min_increment, currency, start_at, end_at, status, highest_bid, highest_bidder_id, winner_id) VALUES ($1, $2, 1000, 1500, 100, 'LKR', now() - interval '2 hours', now() - interval '1 hour', 'sold', 1500, $3, $3)",
        [auctionId, gemId, bidderId],
      );
      await client.query("INSERT INTO bids (auction_id, bidder_id, amount) VALUES ($1, $2, 1500)", [
        auctionId,
        bidderId,
      ]);
    }
    await client.query(
      "INSERT INTO seller_ratings (auction_id, seller_id, score) VALUES ($1, $2, 4)",
      [auctionId, sellerId],
    );

    expect(await runMigrations(driver)).toEqual(files.filter((name) => name >= "0014"));
    expect(await runMigrations(driver)).toEqual([]);
    expect(
      (
        await client.query(
          "SELECT email, email_verified_at, identity_verified_at, dealer_licence_expires_at FROM users WHERE id = $1",
          [sellerId],
        )
      ).rows,
    ).toEqual([
      {
        email: "seller@example.test",
        email_verified_at: null,
        identity_verified_at: null,
        dealer_licence_expires_at: null,
      },
    ]);
    expect(
      (
        await client.query(
          "SELECT reserve_price, reserve_hidden, winner_id FROM auctions WHERE id = $1",
          [auctionId],
        )
      ).rows,
    ).toEqual([{ reserve_price: 1500, reserve_hidden: false, winner_id: bidderId }]);
    expect(
      (
        await client.query("SELECT bidder_id, score FROM seller_ratings WHERE auction_id = $1", [
          auctionId,
        ])
      ).rows,
    ).toEqual([{ bidder_id: bidderId, score: 4 }]);
  } finally {
    await client.close();
  }
});
