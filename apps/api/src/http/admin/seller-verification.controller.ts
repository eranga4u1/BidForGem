import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from "@nestjs/common";
import {
  sellerVerificationReviewSchema,
  type PublicUser,
  type SellerVerificationStatus,
} from "@gem/contracts";
import { and, desc, eq, isNull } from "drizzle-orm";
import { sellerVerificationReviews, users } from "../../db/schema.js";
import type { Db } from "../../gems/access.js";
import { AdminGuard } from "../common/admin.guard.js";
import { AuthGuard } from "../common/auth.guard.js";
import { CurrentUser } from "../common/current-user.decorator.js";
import { httpForReason } from "../common/error-envelope.js";
import { DB } from "../tokens.js";

function configuredFee(): number | null {
  const fee = Number(process.env.SELLER_VERIFICATION_FEE_MINOR_UNITS);
  return Number.isSafeInteger(fee) && fee > 0 && fee <= 2_000_000_000 ? fee : null;
}

@Controller("seller-verification")
export class SellerVerificationController {
  constructor(@Inject(DB) private readonly db: Db) {}

  private async status(id: string): Promise<SellerVerificationStatus> {
    const [seller] = await this.db
      .select({
        name: users.name,
        email: users.email,
        identityVerifiedAt: users.identityVerifiedAt,
        dealerLicenceExpiresAt: users.dealerLicenceExpiresAt,
      })
      .from(users)
      .where(and(eq(users.id, id), isNull(users.deletedAt)));
    if (!seller) throw httpForReason("NOT_FOUND");
    const reviews = await this.db
      .select({
        kind: sellerVerificationReviews.kind,
        decision: sellerVerificationReviews.decision,
        reason: sellerVerificationReviews.reason,
      })
      .from(sellerVerificationReviews)
      .where(eq(sellerVerificationReviews.sellerId, id))
      .orderBy(desc(sellerVerificationReviews.reviewedAt));
    const identity = reviews.find((review) => review.kind === "identity");
    const licence = reviews.find((review) => review.kind === "licence");
    const decision = (review?: { decision: string }) =>
      review?.decision === "approved" || review?.decision === "rejected" ? review.decision : null;
    return {
      sellerId: id,
      sellerName: seller.name,
      sellerEmail: seller.email,
      contact: process.env.SELLER_VERIFICATION_CONTACT?.trim() || null,
      feeMinorUnits: configuredFee(),
      identityVerified: seller.identityVerifiedAt !== null,
      licensedDealer:
        seller.dealerLicenceExpiresAt !== null && seller.dealerLicenceExpiresAt > new Date(),
      identityDecision: decision(identity),
      licenceDecision: decision(licence),
      identityReason: identity?.reason ?? null,
      licenceReason: licence?.reason ?? null,
    };
  }

  @Get("me")
  @Header("Cache-Control", "private, no-store")
  @UseGuards(AuthGuard)
  async me(@CurrentUser() user: PublicUser) {
    return this.status(user.id);
  }

  @Get("admin/:id")
  @Header("Cache-Control", "private, no-store")
  @UseGuards(AdminGuard)
  async getForReview(@Param("id", ParseUUIDPipe) id: string) {
    return this.status(id);
  }

  @Post("admin/:id")
  @UseGuards(AdminGuard)
  async review(
    @CurrentUser() admin: PublicUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    if (id === admin.id) throw httpForReason("FORBIDDEN");
    const parsed = sellerVerificationReviewSchema.safeParse(body);
    if (!parsed.success) throw httpForReason("INVALID_INPUT");
    const value = parsed.data;
    const approved = value.decision === "approved";
    const expiry = value.licenceExpiresAt ? new Date(value.licenceExpiresAt) : null;
    const fee = configuredFee();
    if (
      approved &&
      ((fee !== null && value.feeMinorUnits !== fee) ||
        (value.kind === "licence" && (!expiry || expiry <= new Date())))
    ) {
      throw httpForReason("INVALID_INPUT");
    }
    await this.db.transaction(async (tx) => {
      const [seller] = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, id), isNull(users.deletedAt)))
        .for("update");
      if (!seller) throw httpForReason("NOT_FOUND");
      await tx.insert(sellerVerificationReviews).values({
        sellerId: id,
        reviewerId: admin.id,
        kind: value.kind,
        decision: value.decision,
        evidenceReference: value.evidenceReference,
        paymentReference: value.paymentReference,
        feeMinorUnits: value.feeMinorUnits,
        licenceExpiresAt: value.kind === "licence" ? expiry : null,
        reason: value.reason,
      });
      await tx
        .update(users)
        .set(
          value.kind === "identity"
            ? { identityVerifiedAt: approved ? new Date() : null }
            : { dealerLicenceExpiresAt: approved ? expiry : null },
        )
        .where(eq(users.id, id));
    });
    return this.status(id);
  }
}
