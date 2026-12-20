import { z } from "zod";

export const sellerBadgesSchema = z.object({
  identityVerified: z.boolean(),
  licensedDealer: z.boolean(),
});
export const sellerVerificationStatusSchema = sellerBadgesSchema.extend({
  sellerId: z.uuid(),
  sellerName: z.string(),
  sellerEmail: z.email(),
  contact: z.string().nullable(),
  feeMinorUnits: z.number().int().positive().nullable(),
  identityDecision: z.enum(["approved", "rejected"]).nullable(),
  licenceDecision: z.enum(["approved", "rejected"]).nullable(),
  identityReason: z.string().nullable(),
  licenceReason: z.string().nullable(),
});
export type SellerVerificationStatus = z.infer<typeof sellerVerificationStatusSchema>;

export const sellerVerificationReviewSchema = z
  .object({
    kind: z.enum(["identity", "licence"]),
    decision: z.enum(["approved", "rejected"]),
    evidenceReference: z.string().trim().min(1).max(150).optional(),
    paymentReference: z.string().trim().min(1).max(150).optional(),
    feeMinorUnits: z.number().int().positive().max(2_000_000_000).optional(),
    licenceExpiresAt: z.iso.datetime().optional(),
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .superRefine((value, ctx) => {
    if (
      value.decision === "approved" &&
      (!value.evidenceReference || !value.paymentReference || !value.feeMinorUnits)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Approval requires evidence and confirmed processing fee references.",
      });
    }
    if (value.decision === "approved" && value.kind === "licence" && !value.licenceExpiresAt) {
      ctx.addIssue({ code: "custom", message: "A licence approval requires an expiry date." });
    }
    if (value.decision === "rejected" && !value.reason) {
      ctx.addIssue({ code: "custom", message: "A rejected review requires a reason." });
    }
  });
export type SellerVerificationReview = z.infer<typeof sellerVerificationReviewSchema>;
