import { Body, Controller, HttpCode, Inject, Post, UseGuards } from "@nestjs/common";
import type { PublicUser } from "@gem/contracts";
import { and, eq, gt, isNull, lte, or } from "drizzle-orm";
import { z } from "zod";
import { generateOpaqueToken, hashOpaqueToken } from "../../auth/tokens.js";
import { users } from "../../db/schema.js";
import type { EmailConfig } from "../../email/config.js";
import type { EmailProvider } from "../../email/provider.js";
import type { Db } from "../../gems/access.js";
import { button, heading, paragraph } from "../../mail/templates/components.js";
import { renderLayout } from "../../mail/templates/layout.js";
import { DB, EMAIL_CONFIG, EMAIL_PROVIDER } from "../tokens.js";
import { AuthGuard } from "../common/auth.guard.js";
import { CurrentUser } from "../common/current-user.decorator.js";
import { httpForReason } from "../common/error-envelope.js";

const lifetimeMs = 24 * 60 * 60 * 1000;
const resendDelayMs = 60 * 1000;
const confirmInput = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });

@Controller("auth/email-verification")
export class EmailVerificationController {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(EMAIL_PROVIDER) private readonly email: EmailProvider,
    @Inject(EMAIL_CONFIG) private readonly emailConfig: EmailConfig,
  ) {}

  @Post("request")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  async request(@CurrentUser() user: PublicUser) {
    if (user.emailVerified) return { ok: true };
    if (!this.emailConfig.enabled) throw httpForReason("EMAIL_VERIFICATION_UNAVAILABLE");
    const now = Date.now();
    const { token, tokenHash } = generateOpaqueToken();
    const [recipient] = await this.db
      .update(users)
      .set({
        emailVerificationTokenHash: tokenHash,
        emailVerificationExpiresAt: new Date(now + lifetimeMs),
      })
      .where(
        and(
          eq(users.id, user.id),
          isNull(users.deletedAt),
          isNull(users.emailVerifiedAt),
          or(
            isNull(users.emailVerificationExpiresAt),
            lte(users.emailVerificationExpiresAt, new Date(now + lifetimeMs - resendDelayMs)),
          ),
        ),
      )
      .returning({ email: users.email });
    if (!recipient) throw httpForReason("RATE_LIMITED");

    const url = `${this.emailConfig.appBaseUrl}/verify-email#${token}`;
    const subject = "Verify your BidForGem email";
    const message = "Confirm your email address using this link. It expires in 24 hours.";
    try {
      await this.email.sendEmail(recipient.email, {
        subject,
        text: `${message}\n\n${url}`,
        html: renderLayout({
          title: subject,
          preheader: message,
          contentHtml:
            heading(subject) + paragraph(message) + button({ href: url, label: "Verify email" }),
        }),
      });
    } catch {
      await this.db
        .update(users)
        .set({ emailVerificationTokenHash: null, emailVerificationExpiresAt: null })
        .where(and(eq(users.id, user.id), eq(users.emailVerificationTokenHash, tokenHash)));
      throw httpForReason("EMAIL_VERIFICATION_UNAVAILABLE");
    }
    return { ok: true };
  }

  @Post("confirm")
  @HttpCode(200)
  async confirm(@Body() body: unknown) {
    const parsed = confirmInput.safeParse(body);
    if (!parsed.success) throw httpForReason("EMAIL_VERIFICATION_INVALID");
    const now = new Date();
    const [verified] = await this.db
      .update(users)
      .set({
        emailVerifiedAt: now,
        emailVerificationTokenHash: null,
        emailVerificationExpiresAt: null,
      })
      .where(
        and(
          eq(users.emailVerificationTokenHash, hashOpaqueToken(parsed.data.token)),
          gt(users.emailVerificationExpiresAt, now),
          isNull(users.emailVerifiedAt),
          isNull(users.deletedAt),
        ),
      )
      .returning({ id: users.id });
    if (!verified) throw httpForReason("EMAIL_VERIFICATION_INVALID");
    return { ok: true };
  }
}
