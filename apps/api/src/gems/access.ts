import { and, eq, exists, inArray, isNull, ne, notExists, or, type SQL } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type { Schema } from "../db/client.js";
import { auctions, bids, gems, media, type Auction, type Gem, type Media } from "../db/schema.js";

export type Db = PgDatabase<PgQueryResultHKT, Schema>;

/** Load a gem by id, or null. Soft-deleted rows are returned (callers decide). */
export async function loadGem(db: Db, gemId: string): Promise<Gem | null> {
  const [row] = await db.select().from(gems).where(eq(gems.id, gemId)).limit(1);
  return row ?? null;
}

export function isDeleted(gem: Gem): boolean {
  return gem.deletedAt !== null;
}

/**
 * An unsold listing is private until it has a replacement auction. A deleted
 * listing is hidden from everyone except the buyer who won it, who keeps it as
 * their record of the purchase.
 */
export function gemVisibleTo(db: Db, viewerId: string | null): SQL | undefined {
  const endedUnsold = db
    .select({ id: auctions.id })
    .from(auctions)
    .where(and(eq(auctions.gemId, gems.id), eq(auctions.status, "closed")));
  const publiclyListed = db
    .select({ id: auctions.id })
    .from(auctions)
    .where(
      and(eq(auctions.gemId, gems.id), inArray(auctions.status, ["scheduled", "active", "sold"])),
    );
  const publicListing = and(
    ne(gems.status, "draft"),
    or(notExists(endedUnsold), exists(publiclyListed)),
  );
  if (!viewerId) return and(isNull(gems.deletedAt), publicListing);
  const wonByViewer = db
    .select({ id: auctions.id })
    .from(auctions)
    .where(and(eq(auctions.gemId, gems.id), eq(auctions.winnerId, viewerId)));
  return or(
    and(isNull(gems.deletedAt), or(eq(gems.sellerId, viewerId), publicListing)),
    exists(wonByViewer),
  );
}

export async function loadVisibleGem(
  db: Db,
  gemId: string,
  viewerId: string | null,
): Promise<Gem | null> {
  const [row] = await db
    .select()
    .from(gems)
    .where(and(eq(gems.id, gemId), gemVisibleTo(db, viewerId)))
    .limit(1);
  return row ?? null;
}

/** Ready (completed) media for a gem — pending uploads are never included. */
export function readyMedia(db: Db, gemId: string): Promise<Media[]> {
  return db
    .select()
    .from(media)
    .where(and(eq(media.gemId, gemId), eq(media.status, "ready")))
    .orderBy(media.createdAt, media.id);
}

/**
 * True once anyone has bid on the gem's open or sold auction. From then on the
 * seller must not change what was bid on. A listing that ended unsold unlocks,
 * so it can be corrected before a repost.
 */
export async function isGemLocked(db: Db, gemId: string): Promise<boolean> {
  const [bid] = await db
    .select({ id: bids.id })
    .from(bids)
    .innerJoin(auctions, eq(auctions.id, bids.auctionId))
    .where(
      and(eq(auctions.gemId, gemId), inArray(auctions.status, ["scheduled", "active", "sold"])),
    )
    .limit(1);
  return bid !== undefined;
}

/**
 * Lock a gem for a seller change. Takes the open auction's row lock first, the
 * same one bidding and closing use, so the change can't slip in alongside a bid.
 * Always lock in this order (auction, then gem) to avoid deadlocks.
 */
export async function lockGemForChange(
  tx: Db,
  gemId: string,
): Promise<{ gem: Gem | null; openAuctions: Auction[] }> {
  const openAuctions = await tx
    .select()
    .from(auctions)
    .where(and(eq(auctions.gemId, gemId), inArray(auctions.status, ["scheduled", "active"])))
    .for("update");
  const [gem] = await tx.select().from(gems).where(eq(gems.id, gemId)).for("update");
  return { gem: gem ?? null, openAuctions };
}
