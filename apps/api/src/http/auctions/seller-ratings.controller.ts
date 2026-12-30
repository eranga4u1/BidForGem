import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  ParseUUIDPipe,
  Put,
  UseGuards,
} from "@nestjs/common";
import { sellerRatingInputSchema, type PublicUser, type SellerRating } from "@gem/contracts";
import { and, avg, count, eq, isNull, or } from "drizzle-orm";
import type { AuctionsService } from "../../auctions/auctions-service.js";
import { auctions, bids, gems, sellerRatings } from "../../db/schema.js";
import type { Db } from "../../gems/access.js";
import { AuthGuard, OptionalAuthGuard } from "../common/auth.guard.js";
import { CurrentUser } from "../common/current-user.decorator.js";
import { httpForReason } from "../common/error-envelope.js";
import { unwrap } from "../common/respond.js";
import { AUCTIONS_SERVICE, DB } from "../tokens.js";

@Controller("auctions/:id/seller-rating")
export class SellerRatingsController {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(AUCTIONS_SERVICE) private readonly service: AuctionsService,
  ) {}

  private async context(id: string, user: PublicUser | null) {
    const [row] = await this.db
      .select({ sellerId: gems.sellerId })
      .from(auctions)
      .innerJoin(gems, eq(gems.id, auctions.gemId))
      .where(
        and(
          eq(auctions.id, id),
          or(isNull(gems.deletedAt), user ? eq(auctions.winnerId, user.id) : undefined),
        ),
      );
    if (!row) throw httpForReason("NOT_FOUND");
    const bidderId =
      user !== null &&
      row.sellerId !== user.id &&
      (await this.db.$count(bids, and(eq(bids.auctionId, id), eq(bids.bidderId, user.id)))) > 0
        ? user.id
        : null;
    if (!bidderId) unwrap(await this.service.get(id, user?.id ?? null));
    return { sellerId: row.sellerId, bidderId };
  }

  private async summary(
    id: string,
    sellerId: string,
    bidderId: string | null,
  ): Promise<SellerRating> {
    const [summary] = await this.db
      .select({ average: avg(sellerRatings.score), count: count() })
      .from(sellerRatings)
      .where(eq(sellerRatings.sellerId, sellerId));
    const [mine] = bidderId
      ? await this.db
          .select({ score: sellerRatings.score })
          .from(sellerRatings)
          .where(and(eq(sellerRatings.auctionId, id), eq(sellerRatings.bidderId, bidderId)))
      : [];
    return {
      average: summary?.average ? Number(summary.average) : null,
      count: summary?.count ?? 0,
      canRate: bidderId !== null,
      myScore: mine?.score ?? null,
    };
  }

  @Get()
  @Header("Cache-Control", "private, no-store")
  @UseGuards(OptionalAuthGuard)
  async get(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() user: PublicUser | null) {
    const { sellerId, bidderId } = await this.context(id, user);
    return this.summary(id, sellerId, bidderId);
  }

  @Put()
  @UseGuards(AuthGuard)
  async rate(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() user: PublicUser,
    @Body() body: unknown,
  ) {
    const parsed = sellerRatingInputSchema.safeParse(body);
    if (!parsed.success) throw httpForReason("INVALID_INPUT");
    const { sellerId, bidderId } = await this.context(id, user);
    if (!bidderId) throw httpForReason("FORBIDDEN");
    await this.db
      .insert(sellerRatings)
      .values({ auctionId: id, sellerId, bidderId, score: parsed.data.score })
      .onConflictDoUpdate({
        target: [sellerRatings.auctionId, sellerRatings.bidderId],
        set: { score: parsed.data.score },
      });
    return this.summary(id, sellerId, bidderId);
  }
}
