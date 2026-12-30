import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { eq } from "drizzle-orm";
import type { Request } from "express";
import { placeBidInputSchema, type PublicUser } from "@gem/contracts";
import type { AuctionsService } from "../../auctions/auctions-service.js";
import { toPublicAuction } from "../../auctions/mappers.js";
import type { RateLimiter } from "../../auth/rate-limit.js";
import { placeBid } from "../../bidding/place-bid.js";
import { auctions, bids } from "../../db/schema.js";
import type { Db } from "../../gems/access.js";
import { AuthGuard, OptionalAuthGuard } from "../common/auth.guard.js";
import { CurrentUser } from "../common/current-user.decorator.js";
import { httpForReason } from "../common/error-envelope.js";
import { unwrap } from "../common/respond.js";
import type { NotificationDispatcher } from "../../notifications/dispatcher.js";
import { AUCTIONS_SERVICE, DB, NOTIFICATION_DISPATCHER, RATE_LIMITER } from "../tokens.js";
import { AuctionScheduler } from "./auction-scheduler.service.js";
import { AuctionsGateway } from "./auctions.gateway.js";

const BID_PER_USER = { limit: 30, windowMs: 60_000 };
const BID_PER_IP = { limit: 120, windowMs: 60_000 };

@Controller("auctions")
export class AuctionsController {
  constructor(
    @Inject(AUCTIONS_SERVICE) private readonly auctions: AuctionsService,
    @Inject(DB) private readonly db: Db,
    @Inject(RATE_LIMITER) private readonly rateLimiter: RateLimiter,
    @Inject(AuctionScheduler) private readonly scheduler: AuctionScheduler,
    @Inject(AuctionsGateway) private readonly gateway: AuctionsGateway,
    @Inject(NOTIFICATION_DISPATCHER) private readonly dispatcher: NotificationDispatcher,
  ) {}

  @Post()
  @UseGuards(AuthGuard)
  async create(@CurrentUser() user: PublicUser, @Body() body: unknown) {
    const result = unwrap(await this.auctions.create(user.id, body));
    this.scheduler.kick();
    return result;
  }

  @Get()
  @Header("Cache-Control", "no-store")
  async list(@Query() query: unknown) {
    return unwrap(await this.auctions.list(query));
  }

  @Get("my-bids")
  @UseGuards(AuthGuard)
  async myBids(@CurrentUser() user: PublicUser, @Query() query: unknown) {
    return unwrap(await this.auctions.listMyBids(user.id, query));
  }

  @Get(":id")
  @Header("Cache-Control", "private, no-store")
  @UseGuards(OptionalAuthGuard)
  async get(@CurrentUser() user: PublicUser | null, @Param("id") id: string) {
    return unwrap(await this.auctions.get(id, user?.id ?? null));
  }

  @Get(":id/bids")
  @Header("Cache-Control", "private, no-store")
  @UseGuards(OptionalAuthGuard)
  async history(
    @CurrentUser() user: PublicUser | null,
    @Param("id") id: string,
    @Query() query: unknown,
  ) {
    return unwrap(await this.auctions.bidHistory(id, query, user?.id ?? null));
  }

  @Post(":id/cancel")
  @UseGuards(AuthGuard)
  async cancel(@CurrentUser() user: PublicUser, @Param("id") id: string) {
    return unwrap(await this.auctions.cancel(user.id, id));
  }

  /**
   * THIN wrapper: authenticate -> validate -> placeBid (all correctness lives in
   * that transactional function) -> map rejection -> broadcast AFTER commit.
   */
  @Post(":id/bids")
  @UseGuards(AuthGuard)
  async placeBid(
    @CurrentUser() user: PublicUser,
    @Param("id") id: string,
    @Body() body: unknown,
    @Req() req: Request,
  ) {
    const ip = req.ip ?? "unknown";
    if (
      !this.rateLimiter.hit(`bid:user:${user.id}`, BID_PER_USER.limit, BID_PER_USER.windowMs) ||
      !this.rateLimiter.hit(`bid:ip:${ip}`, BID_PER_IP.limit, BID_PER_IP.windowMs)
    ) {
      throw httpForReason("RATE_LIMITED");
    }

    const parsed = placeBidInputSchema.safeParse(body);
    if (!parsed.success) throw httpForReason("INVALID_INPUT", parsed.error.issues);

    // Capture end_at before the bid so we can detect an anti-snipe extension.
    const [pre] = await this.db
      .select({ endAt: auctions.endAt })
      .from(auctions)
      .where(eq(auctions.id, id))
      .limit(1);

    const result = await placeBid(this.db, {
      auctionId: id,
      bidderId: user.id,
      amount: parsed.data.amount,
    });
    if (!result.ok) throw httpForReason(result.reason);

    // Broadcast the same auction-scoped bidder alias used in bid history.
    const bidCount = await this.db.$count(bids, eq(bids.auctionId, id));
    const endAtIso = result.auction.endAt.toISOString();
    this.gateway.emitBidPlaced({
      auctionId: id,
      amount: result.bid.amount,
      bidderDisplayName: this.auctions.publicBidderName(id, user.id),
      highestBid: result.auction.highestBid ?? result.bid.amount,
      bidCount,
      endAt: endAtIso,
    });
    if (pre && pre.endAt.getTime() !== result.auction.endAt.getTime()) {
      this.gateway.emitAuctionExtended({ auctionId: id, endAt: endAtIso });
    }
    // User-scoped nudge for the displaced leader (the OUTBID row was persisted
    // inside the placeBid transaction).
    if (result.outbidUserId !== null) {
      // Through the dispatcher: same socket push as before, plus an email.
      this.dispatcher.userNotification(result.outbidUserId, {
        type: "OUTBID",
        payload: { auctionId: id, amount: result.bid.amount },
        createdAt: new Date().toISOString(),
      });
    }

    return { ok: true, auction: toPublicAuction(result.auction, bidCount) };
  }
}
