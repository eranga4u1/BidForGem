import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Patch,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import type { PublicUser } from "@gem/contracts";
import type { AuthService, RequestContext } from "../../auth/auth-service.js";
import type { EmailConfig } from "../../email/config.js";
import type { EmailProvider } from "../../email/provider.js";
import { welcomeEmail } from "../../mail/templates/index.js";
import { AuthGuard, OptionalAuthGuard } from "../common/auth.guard.js";
import { CurrentUser } from "../common/current-user.decorator.js";
import { unwrap } from "../common/respond.js";
import { AUTH_SERVICE, EMAIL_CONFIG, EMAIL_PROVIDER } from "../tokens.js";

function ctxFrom(req: Request): RequestContext {
  return { ip: req.ip ?? null, userAgent: req.headers["user-agent"] ?? null };
}

@Controller("auth")
export class AuthController {
  constructor(
    @Inject(AUTH_SERVICE) private readonly auth: AuthService,
    @Inject(EMAIL_PROVIDER) private readonly email: EmailProvider,
    @Inject(EMAIL_CONFIG) private readonly emailConfig: EmailConfig,
  ) {}

  @Post("register")
  async register(@Body() body: unknown, @Req() req: Request) {
    const result = await this.auth.register(body, ctxFrom(req));
    if (result.ok) {
      // Best-effort welcome email; must never block or fail registration.
      void this.email
        .sendEmail(
          result.user.email,
          welcomeEmail({
            recipientName: result.user.name,
            browseUrl: `${this.emailConfig.appBaseUrl}/gems`,
          }),
        )
        .catch(() => undefined);
    }
    return unwrap(result);
  }

  @Post("login")
  async login(@Body() body: unknown, @Req() req: Request) {
    return unwrap(await this.auth.login(body, ctxFrom(req)));
  }

  @Post("google/challenge")
  @HttpCode(200)
  @UseGuards(OptionalAuthGuard)
  async googleChallenge(
    @CurrentUser() user: PublicUser | null,
    @Body() body: unknown,
    @Req() req: Request,
  ) {
    return unwrap(await this.auth.googleChallenge(user?.id ?? null, body, ctxFrom(req)));
  }

  @Post("google")
  @HttpCode(200)
  async loginWithGoogle(@Body() body: unknown, @Req() req: Request) {
    return unwrap(await this.auth.loginWithGoogle(body, ctxFrom(req)));
  }

  @Post("google/link")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  async linkGoogle(@CurrentUser() user: PublicUser, @Body() body: unknown) {
    return unwrap(await this.auth.linkGoogle(user.id, body));
  }

  @Post("refresh")
  async refresh(@Body() body: unknown, @Req() req: Request) {
    return unwrap(await this.auth.refresh(body, ctxFrom(req)));
  }

  @Post("logout")
  @HttpCode(200)
  async logout(@Body() body: unknown) {
    return this.auth.logout(body);
  }

  /**
   * Always returns the same generic success for a well-formed email, whether or
   * not an account exists (no enumeration). Malformed input is a 400.
   */
  @Post("forgot-password")
  @HttpCode(200)
  async forgotPassword(@Body() body: unknown, @Req() req: Request) {
    return unwrap(await this.auth.forgotPassword(body, ctxFrom(req)));
  }

  @Post("reset-password")
  @HttpCode(200)
  async resetPassword(@Body() body: unknown) {
    return unwrap(await this.auth.resetPassword(body));
  }

  @Get("me")
  @UseGuards(AuthGuard)
  me(@CurrentUser() user: PublicUser) {
    return { ok: true as const, user };
  }

  @Patch("me")
  @UseGuards(AuthGuard)
  async updateMe(@CurrentUser() user: PublicUser, @Body() body: unknown) {
    return unwrap(await this.auth.updateProfile(user.id, body));
  }

  /** Permanently delete the caller's account after re-authentication. */
  @Delete("me")
  @UseGuards(AuthGuard)
  async deleteMe(@CurrentUser() user: PublicUser, @Body() body: unknown) {
    return unwrap(await this.auth.deleteAccount(user.id, body));
  }
}
