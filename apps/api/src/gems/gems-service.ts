import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, inArray, gt, lte, sql } from "drizzle-orm";
import {
  caratMilliFromCarat,
  createGemInputSchema,
  gemFilterSchema,
  updateGemInputSchema,
  type ListingAuction,
  type MyListing,
  type PostingFee,
  type PublicGem,
  type PublicGemDetail,
} from "@gem/contracts";
import type { ZodError } from "zod";
import { resolvePostingFee } from "../billing/posting-fee.js";
import { auctions, bids, gems, media, users } from "../db/schema.js";
import type { SettingsService } from "../settings/settings-service.js";
import {
  gemVisibleTo,
  isDeleted,
  isGemLocked,
  loadGem,
  loadVisibleGem,
  readyMedia,
  type Db,
} from "./access.js";
import { toPublicGem } from "./mappers.js";

type Issues = ZodError["issues"];

/** What buyers bid on. Frozen once bidding starts; the description stays editable. */
const BID_CRITICAL_FIELDS = [
  "title",
  "type",
  "caratMilli",
  "color",
  "clarity",
  "cut",
  "origin",
] as const;

export type CreateGemResult =
  { ok: true; gem: PublicGem } | { ok: false; reason: "INVALID_INPUT"; issues: Issues };

export type GetGemResult = { ok: true; gem: PublicGemDetail } | { ok: false; reason: "NOT_FOUND" };

export type UpdateGemResult =
  | { ok: true; gem: PublicGem }
  | { ok: false; reason: "INVALID_INPUT"; issues: Issues }
  | {
      ok: false;
      reason:
        | "NOT_FOUND"
        | "FORBIDDEN"
        | "GEM_NOT_EDITABLE"
        | "GEM_DETAILS_LOCKED"
        | "AUCTION_HAS_BIDS"
        | "RESERVE_BELOW_START";
    };

export type DeleteGemResult =
  { ok: true } | { ok: false; reason: "NOT_FOUND" | "FORBIDDEN" | "GEM_NOT_EDITABLE" };

export type PublishGemResult =
  | { ok: true; gem: PublicGem }
  | { ok: false; reason: "NOT_FOUND" | "FORBIDDEN" | "GEM_NOT_DRAFT" | "CONTACT_REQUIRED" }
  | { ok: false; reason: "POSTING_FEE_REQUIRED"; fee: PostingFee; paymentIntentRef: string };

export type ListGemsResult =
  | { ok: true; items: PublicGem[]; limit: number; offset: number }
  | { ok: false; reason: "INVALID_INPUT"; issues: Issues };

export type ListMineResult =
  | { ok: true; items: MyListing[]; limit: number; offset: number }
  | { ok: false; reason: "INVALID_INPUT"; issues: Issues };

export interface GemsService {
  create(sellerId: string, input: unknown): Promise<CreateGemResult>;
  get(viewerId: string | null, gemId: string): Promise<GetGemResult>;
  update(sellerId: string, gemId: string, input: unknown): Promise<UpdateGemResult>;
  remove(sellerId: string, gemId: string): Promise<DeleteGemResult>;
  publish(sellerId: string, gemId: string): Promise<PublishGemResult>;
  list(filters: unknown): Promise<ListGemsResult>;
  listMine(sellerId: string, filters: unknown): Promise<ListMineResult>;
}

export interface GemsServiceDeps {
  db: Db;
  now?: () => Date;
  /** When provided, publish is gated on the posting fee. Absent = always free. */
  settings?: SettingsService;
}

export function createGemsService(deps: GemsServiceDeps): GemsService {
  const { db } = deps;
  const now = deps.now ?? (() => new Date());

  /** The seller's name and set contact numbers (primary first). */
  async function loadSeller(sellerId: string): Promise<{
    name: string;
    phones: string[];
    identityVerified: boolean;
    licensedDealer: boolean;
  } | null> {
    const [row] = await db
      .select({
        name: users.name,
        phone: users.phone,
        phone2: users.phone2,
        identityVerifiedAt: users.identityVerifiedAt,
        dealerLicenceExpiresAt: users.dealerLicenceExpiresAt,
        deletedAt: users.deletedAt,
      })
      .from(users)
      .where(eq(users.id, sellerId))
      .limit(1);
    if (!row) return null;
    const phones = [row.phone, row.phone2].filter((p): p is string => Boolean(p));
    return {
      name: row.name,
      phones,
      identityVerified: !row.deletedAt && row.identityVerifiedAt !== null,
      licensedDealer:
        !row.deletedAt && row.dealerLicenceExpiresAt !== null && row.dealerLicenceExpiresAt > now(),
    };
  }

  return {
    async create(sellerId, rawInput) {
      const parsed = createGemInputSchema.safeParse(rawInput);
      if (!parsed.success)
        return { ok: false, reason: "INVALID_INPUT", issues: parsed.error.issues };
      const input = parsed.data;

      const [row] = await db
        .insert(gems)
        .values({
          sellerId,
          title: input.title,
          description: input.description ?? null,
          type: input.type,
          caratMilli: caratMilliFromCarat(input.carat),
          color: input.color ?? null,
          clarity: input.clarity ?? null,
          cut: input.cut ?? null,
          origin: input.origin ?? null,
        })
        .returning();
      if (!row) throw new Error("Gem insert returned no row");
      return { ok: true, gem: toPublicGem(row, []) };
    },

    async get(viewerId, gemId) {
      const gem = await loadVisibleGem(db, gemId, viewerId);
      if (!gem) return { ok: false, reason: "NOT_FOUND" };
      const [mediaRows, seller] = await Promise.all([
        readyMedia(db, gemId),
        loadSeller(gem.sellerId),
      ]);
      const [openAuction] =
        viewerId === gem.sellerId
          ? await db
              .select({
                id: auctions.id,
                currency: auctions.currency,
                startPrice: auctions.startPrice,
                endAt: auctions.endAt,
                hasBids: sql<boolean>`count(${bids.id}) > 0`,
              })
              .from(auctions)
              .leftJoin(bids, eq(bids.auctionId, auctions.id))
              .where(
                and(eq(auctions.gemId, gemId), inArray(auctions.status, ["scheduled", "active"])),
              )
              .groupBy(auctions.id)
              .limit(1)
          : [];
      return {
        ok: true,
        gem: {
          ...(viewerId === gem.sellerId ? { openAuction: openAuction ?? null } : {}),
          ...toPublicGem(gem, mediaRows),
          seller: {
            name: seller?.name ?? "Unknown seller",
            // Contact numbers are members-only: disclosed to signed-in viewers.
            phones: viewerId ? (seller?.phones ?? []) : null,
            identityVerified: seller?.identityVerified ?? false,
            licensedDealer: seller?.licensedDealer ?? false,
          },
        },
      };
    },

    async update(sellerId, gemId, rawInput) {
      const parsed = updateGemInputSchema.safeParse(rawInput);
      if (!parsed.success)
        return { ok: false, reason: "INVALID_INPUT", issues: parsed.error.issues };
      const input = parsed.data;

      return db.transaction(async (tx): Promise<UpdateGemResult> => {
        const price = input.auctionPrice;
        // Use the same auction row lock as bidding and closing, before locking the
        // gem, so an edit can't slip in alongside the first bid.
        const openAuctions = await tx
          .select()
          .from(auctions)
          .where(and(eq(auctions.gemId, gemId), inArray(auctions.status, ["scheduled", "active"])))
          .for("update");
        const [gem] = await tx.select().from(gems).where(eq(gems.id, gemId)).for("update");
        if (!gem || isDeleted(gem)) return { ok: false, reason: "NOT_FOUND" };
        if (gem.sellerId !== sellerId) return { ok: false, reason: "FORBIDDEN" };

        const auction = openAuctions.find((a) => a.id === price?.auctionId);
        if (price) {
          if (!auction) return { ok: false, reason: "GEM_NOT_EDITABLE" };
          if (await tx.$count(bids, eq(bids.auctionId, auction.id)))
            return { ok: false, reason: "AUCTION_HAS_BIDS" };
          if (auction.reservePrice !== null && price.startPrice > auction.reservePrice)
            return { ok: false, reason: "RESERVE_BELOW_START" };
        }

        const patch: Partial<typeof gems.$inferInsert> = {};
        if (input.title !== undefined) patch.title = input.title;
        if (input.description !== undefined) patch.description = input.description;
        if (input.type !== undefined) patch.type = input.type;
        if (input.carat !== undefined) patch.caratMilli = caratMilliFromCarat(input.carat);
        if (input.color !== undefined) patch.color = input.color;
        if (input.clarity !== undefined) patch.clarity = input.clarity;
        if (input.cut !== undefined) patch.cut = input.cut;
        if (input.origin !== undefined) patch.origin = input.origin;

        // Clients submit the whole form, so only an actual change counts.
        const changesDetails = BID_CRITICAL_FIELDS.some(
          (field) => patch[field] !== undefined && patch[field] !== (gem[field] ?? ""),
        );
        if (changesDetails && (await isGemLocked(tx, gemId)))
          return { ok: false, reason: "GEM_DETAILS_LOCKED" };

        if (price) {
          const repriced = await tx
            .update(auctions)
            .set({ startPrice: price.startPrice })
            .where(
              and(eq(auctions.id, price.auctionId), gt(auctions.endAt, sql`clock_timestamp()`)),
            )
            .returning({ id: auctions.id });
          if (!repriced.length) return { ok: false, reason: "GEM_NOT_EDITABLE" };
        }

        const [updated] =
          Object.keys(patch).length > 0
            ? await tx.update(gems).set(patch).where(eq(gems.id, gemId)).returning()
            : [gem];
        if (!updated) throw new Error("Gem update returned no row");
        const mediaRows = await readyMedia(tx, gemId);
        return { ok: true, gem: toPublicGem(updated, mediaRows) };
      });
    },

    async remove(sellerId, gemId) {
      return db.transaction(async (tx): Promise<DeleteGemResult> => {
        // Wait for any bid/extension or close before deciding whether the deadline passed.
        await tx
          .select({ id: auctions.id })
          .from(auctions)
          .where(and(eq(auctions.gemId, gemId), inArray(auctions.status, ["scheduled", "active"])))
          .for("update");
        const [gem] = await tx.select().from(gems).where(eq(gems.id, gemId)).for("update");
        if (!gem) return { ok: false, reason: "NOT_FOUND" };
        if (gem.sellerId !== sellerId) return { ok: false, reason: "FORBIDDEN" };
        if (isDeleted(gem)) return { ok: true };
        const open = await tx.$count(
          auctions,
          and(
            eq(auctions.gemId, gemId),
            inArray(auctions.status, ["scheduled", "active"]),
            gt(auctions.endAt, sql`clock_timestamp()`),
          ),
        );
        if (open) return { ok: false, reason: "GEM_NOT_EDITABLE" };
        await tx.update(gems).set({ deletedAt: now() }).where(eq(gems.id, gemId));
        return { ok: true };
      });
    },

    async publish(sellerId, gemId) {
      const gem = await loadGem(db, gemId);
      if (!gem || isDeleted(gem)) return { ok: false, reason: "NOT_FOUND" };
      if (gem.sellerId !== sellerId) return { ok: false, reason: "FORBIDDEN" };
      if (gem.status !== "draft") return { ok: false, reason: "GEM_NOT_DRAFT" };

      // Buyers reach the seller from the listing, so a seller needs at least one
      // contact number before a listing goes public.
      const seller = await loadSeller(sellerId);
      if (!seller || seller.phones.length === 0) {
        return { ok: false, reason: "CONTACT_REQUIRED" };
      }

      // Posting-fee gate at the point of going public. Flipping free<->paid is a
      // pure data change to app_settings — no code change here.
      if (deps.settings) {
        const config = await deps.settings.getPostingFee();
        const fee = await resolvePostingFee(db, config, sellerId);
        if (fee.required) {
          return {
            ok: false,
            reason: "POSTING_FEE_REQUIRED",
            fee,
            paymentIntentRef: `pf_${randomUUID()}`,
          };
        }
      }

      const [updated] = await db
        .update(gems)
        .set({ status: "active" })
        .where(eq(gems.id, gemId))
        .returning();
      if (!updated) throw new Error("Gem publish returned no row");
      const mediaRows = await readyMedia(db, gemId);
      return { ok: true, gem: toPublicGem(updated, mediaRows) };
    },

    async list(rawFilters) {
      const parsed = gemFilterSchema.safeParse(rawFilters ?? {});
      if (!parsed.success)
        return { ok: false, reason: "INVALID_INPUT", issues: parsed.error.issues };
      const f = parsed.data;

      const conditions = [gemVisibleTo(db, null)];
      if (f.status && f.status !== "draft") conditions.push(eq(gems.status, f.status));
      if (f.type) conditions.push(eq(gems.type, f.type));
      if (f.color) conditions.push(eq(gems.color, f.color));
      if (f.clarity) conditions.push(eq(gems.clarity, f.clarity));
      if (f.cut) conditions.push(eq(gems.cut, f.cut));
      if (f.origin) conditions.push(eq(gems.origin, f.origin));
      if (f.caratMin !== undefined)
        conditions.push(gte(gems.caratMilli, caratMilliFromCarat(f.caratMin)));
      if (f.caratMax !== undefined)
        conditions.push(lte(gems.caratMilli, caratMilliFromCarat(f.caratMax)));

      const rows = await db
        .select()
        .from(gems)
        .where(and(...conditions))
        .orderBy(desc(gems.createdAt))
        .limit(f.limit)
        .offset(f.offset);

      // Attach ready media for the page in one query, grouped by gem.
      const ids = rows.map((r) => r.id);
      const mediaByGem = new Map<string, (typeof media.$inferSelect)[]>();
      if (ids.length > 0) {
        const mediaRows = await db
          .select()
          .from(media)
          .where(and(inArray(media.gemId, ids), eq(media.status, "ready")));
        for (const m of mediaRows) {
          const list = mediaByGem.get(m.gemId) ?? [];
          list.push(m);
          mediaByGem.set(m.gemId, list);
        }
      }

      const items = rows.map((r) => toPublicGem(r, mediaByGem.get(r.id) ?? []));
      return { ok: true, items, limit: f.limit, offset: f.offset };
    },

    async listMine(sellerId, rawFilters) {
      const parsed = gemFilterSchema.safeParse(rawFilters ?? {});
      if (!parsed.success)
        return { ok: false, reason: "INVALID_INPUT", issues: parsed.error.issues };
      const f = parsed.data;

      // The seller's own gems in EVERY status (drafts included), newest first.
      const rows = await db
        .select()
        .from(gems)
        .where(eq(gems.sellerId, sellerId))
        .orderBy(desc(gems.createdAt), desc(gems.id))
        .limit(f.limit)
        .offset(f.offset);

      const ids = rows.map((r) => r.id);
      const mediaByGem = new Map<string, (typeof media.$inferSelect)[]>();
      const auctionByGem = new Map<string, ListingAuction>();
      if (ids.length > 0) {
        const mediaRows = await db
          .select()
          .from(media)
          .where(and(inArray(media.gemId, ids), eq(media.status, "ready")));
        for (const m of mediaRows) {
          const list = mediaByGem.get(m.gemId) ?? [];
          list.push(m);
          mediaByGem.set(m.gemId, list);
        }

        // Latest auction per gem (by start_at) with a bid count.
        const aRows = await db
          .select({
            id: auctions.id,
            gemId: auctions.gemId,
            status: auctions.status,
            currency: auctions.currency,
            endAt: auctions.endAt,
            highestBid: auctions.highestBid,
          })
          .from(auctions)
          .where(inArray(auctions.gemId, ids))
          .orderBy(desc(auctions.startAt));

        const bidCounts = new Map<string, number>();
        const aIds = aRows.map((a) => a.id);
        if (aIds.length > 0) {
          const counts = await db
            .select({ auctionId: bids.auctionId, n: sql<string>`count(*)` })
            .from(bids)
            .where(inArray(bids.auctionId, aIds))
            .groupBy(bids.auctionId);
          for (const c of counts) bidCounts.set(c.auctionId, Number(c.n));
        }
        for (const a of aRows) {
          if (!auctionByGem.has(a.gemId)) {
            auctionByGem.set(a.gemId, {
              id: a.id,
              status: a.status,
              currency: a.currency,
              endAt: a.endAt,
              highestBid: a.highestBid,
              bidCount: bidCounts.get(a.id) ?? 0,
            });
          }
        }
      }

      const items: MyListing[] = rows.map((r) => ({
        deletedAt: r.deletedAt,
        gem: toPublicGem(r, mediaByGem.get(r.id) ?? []),
        auction: auctionByGem.get(r.id) ?? null,
      }));
      return { ok: true, items, limit: f.limit, offset: f.offset };
    },
  };
}
