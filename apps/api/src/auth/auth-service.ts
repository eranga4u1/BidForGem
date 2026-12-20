import { randomBytes } from "node:crypto";
import { and, eq, gt, isNull, lte, or } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import {
  deleteAccountInputSchema,
  forgotPasswordInputSchema,
  googleChallengeInputSchema,
  googleCredentialSchema,
  linkGoogleInputSchema,
  loginInputSchema,
  refreshInputSchema,
  registerInputSchema,
  resetPasswordInputSchema,
  updateProfileInputSchema,
  type AuthTokens,
  type GoogleChallengePurpose,
  type PublicUser,
  type UserRole,
} from "@gem/contracts";
import type { ZodError } from "zod";
import type { Schema } from "../db/client.js";
import {
  googleAuthChallenges,
  passwordResetTokens,
  refreshTokens,
  users,
  type User,
} from "../db/schema.js";
import type { AuthConfig } from "./config.js";
import {
  createGoogleIdentityVerifier,
  type GoogleIdentity,
  type GoogleIdentityVerifier,
} from "./google-identity.js";
import { getDummyHash, hashPassword, verifyPassword } from "./password.js";
import type { RateLimiter } from "./rate-limit.js";
import { toPublicUser } from "./mappers.js";
import {
  generateOpaqueToken,
  generateRefreshToken,
  hashOpaqueToken,
  hashRefreshToken,
  signAccessToken,
} from "./tokens.js";

/** Sends the reset email out-of-band; the raw token is passed for the link. */
export interface PasswordResetMailer {
  sendResetEmail(params: { to: string; name: string; token: string }): Promise<void>;
}

/** Per-request metadata used for rate-limit keys and refresh-token auditing. */
export interface RequestContext {
  ip?: string | null;
  userAgent?: string | null;
}

type ValidationIssues = ZodError["issues"];

export type RegisterResult =
  | { ok: true; user: PublicUser; tokens: AuthTokens }
  | { ok: false; reason: "INVALID_INPUT"; issues: ValidationIssues }
  | { ok: false; reason: "RATE_LIMITED" | "REGISTRATION_FAILED" | "EMAIL_IN_USE" };

export type LoginResult =
  | { ok: true; user: PublicUser; tokens: AuthTokens }
  | { ok: false; reason: "INVALID_INPUT"; issues: ValidationIssues }
  | { ok: false; reason: "RATE_LIMITED" | "INVALID_CREDENTIALS" };

type GoogleFailure = "GOOGLE_UNAVAILABLE" | "GOOGLE_CREDENTIAL_INVALID" | "RATE_LIMITED";
type GoogleChallengeResult =
  | { ok: true; nonce: string }
  | { ok: false; reason: "INVALID_INPUT"; issues: ValidationIssues }
  | { ok: false; reason: GoogleFailure | "UNAUTHORIZED" };
type GoogleLoginResult =
  | { ok: true; user: PublicUser; tokens: AuthTokens }
  | { ok: false; reason: "INVALID_INPUT"; issues: ValidationIssues }
  | { ok: false; reason: GoogleFailure | "GOOGLE_LINK_REQUIRED" };
type LinkGoogleResult =
  | { ok: true; user: PublicUser }
  | { ok: false; reason: "INVALID_INPUT"; issues: ValidationIssues }
  | {
      ok: false;
      reason:
        | GoogleFailure
        | "GOOGLE_LINK_CONFLICT"
        | "GOOGLE_EMAIL_MISMATCH"
        | "INVALID_CREDENTIALS"
        | "USER_NOT_FOUND";
    };

export type RefreshResult =
  | { ok: true; user: PublicUser; tokens: AuthTokens }
  | { ok: false; reason: "INVALID_INPUT"; issues: ValidationIssues }
  | {
      ok: false;
      reason: "RATE_LIMITED" | "INVALID_TOKEN" | "TOKEN_EXPIRED" | "TOKEN_REUSE_DETECTED";
    };

export type UpdateProfileResult =
  | { ok: true; user: PublicUser }
  | { ok: false; reason: "INVALID_INPUT"; issues: ValidationIssues }
  | { ok: false; reason: "USER_NOT_FOUND" };

export type DeleteAccountResult =
  | { ok: true }
  | { ok: false; reason: "INVALID_INPUT"; issues: ValidationIssues }
  | { ok: false; reason: GoogleFailure | "INVALID_CREDENTIALS" | "USER_NOT_FOUND" };

/** Always-generic on the exists/not-exists axis — never leaks account existence. */
export type ForgotPasswordResult =
  { ok: true } | { ok: false; reason: "INVALID_INPUT"; issues: ValidationIssues };

export type ResetPasswordResult =
  | { ok: true }
  | { ok: false; reason: "INVALID_INPUT"; issues: ValidationIssues }
  // One opaque reason for unknown / expired / already-used — no oracle.
  | { ok: false; reason: "RESET_LINK_INVALID" };

// Rate-limit budgets (requests per window). Deliberately conservative.
const LIMITS = {
  registerPerIp: { limit: 10, windowMs: 60 * 60 * 1000 },
  loginPerIp: { limit: 20, windowMs: 15 * 60 * 1000 },
  loginPerEmail: { limit: 5, windowMs: 15 * 60 * 1000 },
  refreshPerIp: { limit: 60, windowMs: 15 * 60 * 1000 },
} as const;

export interface AuthServiceDeps<T extends PgQueryResultHKT> {
  db: PgDatabase<T, Schema>;
  config: AuthConfig;
  rateLimiter?: RateLimiter;
  /** Delivers reset emails. Absent in contexts that don't send (some tests). */
  passwordResetMailer?: PasswordResetMailer;
  verifyGoogleIdentity?: GoogleIdentityVerifier;
  /** Injectable clock for deterministic tests. */
  now?: () => Date;
}

export interface AuthService {
  register(input: unknown, ctx?: RequestContext): Promise<RegisterResult>;
  login(input: unknown, ctx?: RequestContext): Promise<LoginResult>;
  googleChallenge(
    userId: string | null,
    input: unknown,
    ctx?: RequestContext,
  ): Promise<GoogleChallengeResult>;
  loginWithGoogle(input: unknown, ctx?: RequestContext): Promise<GoogleLoginResult>;
  linkGoogle(userId: string, input: unknown): Promise<LinkGoogleResult>;
  refresh(input: unknown, ctx?: RequestContext): Promise<RefreshResult>;
  logout(input: unknown): Promise<{ ok: true }>;
  updateProfile(userId: string, input: unknown): Promise<UpdateProfileResult>;
  deleteAccount(userId: string, input: unknown): Promise<DeleteAccountResult>;
  forgotPassword(input: unknown, ctx?: RequestContext): Promise<ForgotPasswordResult>;
  resetPassword(input: unknown): Promise<ResetPasswordResult>;
}

export function createAuthService<T extends PgQueryResultHKT>(
  deps: AuthServiceDeps<T>,
): AuthService {
  const { db, config, rateLimiter } = deps;
  const now = deps.now ?? (() => new Date());
  const googleVerifier =
    deps.verifyGoogleIdentity ??
    (config.googleWebClientId ? createGoogleIdentityVerifier(config.googleWebClientId) : null);

  function allowed(key: string, budget: { limit: number; windowMs: number }): boolean {
    if (!rateLimiter) return true;
    return rateLimiter.hit(key, budget.limit, budget.windowMs);
  }

  async function consumeGoogleProof(
    idToken: string,
    purpose: GoogleChallengePurpose,
    userId: string | null,
  ): Promise<GoogleIdentity | null> {
    const identity = await googleVerifier?.(idToken);
    if (!identity) return null;
    const [challenge] = await db
      .delete(googleAuthChallenges)
      .where(
        and(
          eq(googleAuthChallenges.nonceHash, hashOpaqueToken(identity.nonce)),
          eq(googleAuthChallenges.purpose, purpose),
          userId === null
            ? isNull(googleAuthChallenges.userId)
            : eq(googleAuthChallenges.userId, userId),
          gt(googleAuthChallenges.expiresAt, now()),
        ),
      )
      .returning({ nonceHash: googleAuthChallenges.nonceHash });
    return challenge ? identity : null;
  }

  /** Mint an access + refresh pair and persist the (hashed) refresh token. */
  async function issueTokens(
    exec: PgDatabase<T, Schema>,
    userId: string,
    role: UserRole,
    ctx: RequestContext,
  ): Promise<AuthTokens> {
    const accessToken = await signAccessToken(config, { sub: userId, role });
    const { token, tokenHash } = generateRefreshToken();
    const expiresAt = new Date(now().getTime() + config.refreshTokenTtlSeconds * 1000);
    await exec.insert(refreshTokens).values({
      userId,
      tokenHash,
      expiresAt,
      userAgent: ctx.userAgent ?? null,
      ip: ctx.ip ?? null,
    });
    return {
      accessToken,
      refreshToken: token,
      tokenType: "Bearer",
      expiresIn: config.accessTokenTtlSeconds,
    };
  }

  return {
    async register(rawInput, ctx = {}) {
      const parsed = registerInputSchema.safeParse(rawInput);
      if (!parsed.success)
        return { ok: false, reason: "INVALID_INPUT", issues: parsed.error.issues };
      const { name, email, password } = parsed.data;
      const phone = parsed.data.phone ?? null;

      if (!allowed(`register:ip:${ctx.ip ?? "unknown"}`, LIMITS.registerPerIp)) {
        return { ok: false, reason: "RATE_LIMITED" };
      }

      // Always hash before touching the DB so timing/behaviour is uniform
      // regardless of whether the email already exists.
      const passwordHash = await hashPassword(config.argon2, password);

      try {
        return await db.transaction(async (tx) => {
          const [row] = await tx
            .insert(users)
            .values({ name, email, passwordHash, phone })
            .returning();
          if (!row) throw new Error("User insert returned no row");
          const tokens = await issueTokens(tx, row.id, row.role, ctx);
          return { ok: true, user: toPublicUser(row), tokens };
        });
      } catch (err) {
        if (isUniqueViolation(err)) {
          // The email is already registered. We surface this explicitly (rather
          // than a generic failure) as a deliberate product choice: clearer UX,
          // at the cost of allowing email enumeration on this endpoint.
          return { ok: false, reason: "EMAIL_IN_USE" };
        }
        throw err;
      }
    },

    async login(rawInput, ctx = {}) {
      const parsed = loginInputSchema.safeParse(rawInput);
      if (!parsed.success)
        return { ok: false, reason: "INVALID_INPUT", issues: parsed.error.issues };
      const { email, password } = parsed.data;

      if (
        !allowed(`login:ip:${ctx.ip ?? "unknown"}`, LIMITS.loginPerIp) ||
        !allowed(`login:email:${email}`, LIMITS.loginPerEmail)
      ) {
        return { ok: false, reason: "RATE_LIMITED" };
      }

      const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);

      if (!user || user.deletedAt || !user.passwordHash) {
        // Equalize timing with the found path — verify against a dummy hash.
        await verifyPassword(await getDummyHash(config.argon2), password);
        return { ok: false, reason: "INVALID_CREDENTIALS" };
      }

      const valid = await verifyPassword(user.passwordHash, password);
      if (!valid) return { ok: false, reason: "INVALID_CREDENTIALS" };

      // The per-email budget guards against password guessing, so only failed
      // attempts should spend it — signing in on web and phone mustn't lock the
      // account out.
      rateLimiter?.reset?.(`login:email:${email}`);

      const tokens = await db.transaction((tx) => issueTokens(tx, user.id, user.role, ctx));
      return { ok: true, user: toPublicUser(user), tokens };
    },

    async googleChallenge(userId, rawInput, ctx = {}) {
      const parsed = googleChallengeInputSchema.safeParse(rawInput);
      if (!parsed.success)
        return { ok: false, reason: "INVALID_INPUT", issues: parsed.error.issues };
      if (!googleVerifier) return { ok: false, reason: "GOOGLE_UNAVAILABLE" };
      const { purpose } = parsed.data;
      if (purpose !== "sign_in" && !userId) return { ok: false, reason: "UNAUTHORIZED" };
      if (!allowed(`google:challenge:${userId ?? ctx.ip ?? "unknown"}`, LIMITS.loginPerIp)) {
        return { ok: false, reason: "RATE_LIMITED" };
      }

      const nonce = randomBytes(32).toString("hex");
      const clock = now();
      await db.delete(googleAuthChallenges).where(lte(googleAuthChallenges.expiresAt, clock));
      await db.insert(googleAuthChallenges).values({
        nonceHash: hashOpaqueToken(nonce),
        purpose,
        userId: purpose === "sign_in" ? null : userId,
        expiresAt: new Date(clock.getTime() + 5 * 60_000),
      });
      return { ok: true, nonce };
    },

    async loginWithGoogle(rawInput, ctx = {}) {
      const parsed = googleCredentialSchema.safeParse(rawInput);
      if (!parsed.success)
        return { ok: false, reason: "INVALID_INPUT", issues: parsed.error.issues };
      if (!googleVerifier) return { ok: false, reason: "GOOGLE_UNAVAILABLE" };
      if (!allowed(`google:sign-in:${ctx.ip ?? "unknown"}`, LIMITS.loginPerIp)) {
        return { ok: false, reason: "RATE_LIMITED" };
      }
      const identity = await consumeGoogleProof(parsed.data.idToken, "sign_in", null);
      if (!identity) return { ok: false, reason: "GOOGLE_CREDENTIAL_INVALID" };

      return db.transaction(async (tx) => {
        const lookup = (): Promise<User[]> =>
          tx.select().from(users).where(eq(users.googleSubject, identity.subject)).for("update");
        let [user] = await lookup();
        if (!user) {
          [user] = await tx
            .insert(users)
            .values({
              name: identity.name,
              email: identity.email,
              googleSubject: identity.subject,
            })
            .onConflictDoNothing()
            .returning();
          // A concurrent sign-in may have created this identity. An email-only
          // match requires the user to sign in with their original password and link it.
          if (!user) [user] = await lookup();
        }
        if (!user || user.deletedAt) return { ok: false, reason: "GOOGLE_LINK_REQUIRED" };
        const tokens = await issueTokens(tx, user.id, user.role, ctx);
        return { ok: true, user: toPublicUser(user), tokens };
      });
    },

    async linkGoogle(userId, rawInput) {
      const parsed = linkGoogleInputSchema.safeParse(rawInput);
      if (!parsed.success)
        return { ok: false, reason: "INVALID_INPUT", issues: parsed.error.issues };
      if (!googleVerifier) return { ok: false, reason: "GOOGLE_UNAVAILABLE" };
      if (!allowed(`google:link:${userId}`, LIMITS.loginPerEmail))
        return { ok: false, reason: "RATE_LIMITED" };

      const identity = await consumeGoogleProof(parsed.data.idToken, "link", userId);
      if (!identity) return { ok: false, reason: "GOOGLE_CREDENTIAL_INVALID" };
      const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!user || user.deletedAt) return { ok: false, reason: "USER_NOT_FOUND" };
      if (!user.passwordHash || !(await verifyPassword(user.passwordHash, parsed.data.password))) {
        return { ok: false, reason: "INVALID_CREDENTIALS" };
      }
      if (user.email !== identity.email) return { ok: false, reason: "GOOGLE_EMAIL_MISMATCH" };
      try {
        const [updated] = await db
          .update(users)
          .set({ googleSubject: identity.subject })
          .where(
            and(
              eq(users.id, userId),
              isNull(users.deletedAt),
              eq(users.passwordHash, user.passwordHash),
              or(isNull(users.googleSubject), eq(users.googleSubject, identity.subject)),
            ),
          )
          .returning();
        if (!updated) return { ok: false, reason: "GOOGLE_LINK_CONFLICT" };
        rateLimiter?.reset?.(`google:link:${userId}`);
        return { ok: true, user: toPublicUser(updated) };
      } catch (error) {
        if (isUniqueViolation(error)) return { ok: false, reason: "GOOGLE_LINK_CONFLICT" };
        throw error;
      }
    },

    async refresh(rawInput, ctx = {}) {
      const parsed = refreshInputSchema.safeParse(rawInput);
      if (!parsed.success)
        return { ok: false, reason: "INVALID_INPUT", issues: parsed.error.issues };

      if (!allowed(`refresh:ip:${ctx.ip ?? "unknown"}`, LIMITS.refreshPerIp)) {
        return { ok: false, reason: "RATE_LIMITED" };
      }

      const tokenHash = hashRefreshToken(parsed.data.refreshToken);

      return db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(refreshTokens)
          .where(eq(refreshTokens.tokenHash, tokenHash))
          .limit(1);

        if (!existing) return { ok: false, reason: "INVALID_TOKEN" };

        // Reuse detection: a revoked token being presented means it was either
        // already rotated or stolen. Revoke the user's ENTIRE token family.
        if (existing.revokedAt !== null) {
          await tx
            .update(refreshTokens)
            .set({ revokedAt: now() })
            .where(and(eq(refreshTokens.userId, existing.userId), isNull(refreshTokens.revokedAt)));
          return { ok: false, reason: "TOKEN_REUSE_DETECTED" };
        }

        if (existing.expiresAt.getTime() <= now().getTime()) {
          await tx
            .update(refreshTokens)
            .set({ revokedAt: now() })
            .where(eq(refreshTokens.id, existing.id));
          return { ok: false, reason: "TOKEN_EXPIRED" };
        }

        // Rotate: revoke the presented token, then issue a fresh pair.
        await tx
          .update(refreshTokens)
          .set({ revokedAt: now() })
          .where(eq(refreshTokens.id, existing.id));

        const [user] = await tx.select().from(users).where(eq(users.id, existing.userId)).limit(1);
        if (!user || user.deletedAt) return { ok: false, reason: "INVALID_TOKEN" };

        const tokens = await issueTokens(tx, user.id, user.role, ctx);
        return { ok: true, user: toPublicUser(user), tokens };
      });
    },

    async logout(rawInput) {
      const parsed = refreshInputSchema.safeParse(rawInput);
      // Logout is best-effort and must not leak whether the token existed.
      if (!parsed.success) return { ok: true };
      const tokenHash = hashRefreshToken(parsed.data.refreshToken);
      await db
        .update(refreshTokens)
        .set({ revokedAt: now() })
        .where(and(eq(refreshTokens.tokenHash, tokenHash), isNull(refreshTokens.revokedAt)));
      return { ok: true };
    },

    async updateProfile(userId, rawInput) {
      const parsed = updateProfileInputSchema.safeParse(rawInput);
      if (!parsed.success)
        return { ok: false, reason: "INVALID_INPUT", issues: parsed.error.issues };

      // An omitted phone key keeps the stored number; null (or "") clears it.
      const { name, phone, phone2 } = parsed.data;
      const patch: Partial<typeof users.$inferInsert> = { name };
      if (phone !== undefined) patch.phone = phone;
      if (phone2 !== undefined) patch.phone2 = phone2;

      const [updated] = await db
        .update(users)
        .set(patch)
        .where(and(eq(users.id, userId), isNull(users.deletedAt)))
        .returning();
      if (!updated) return { ok: false, reason: "USER_NOT_FOUND" };
      return { ok: true, user: toPublicUser(updated) };
    },

    async deleteAccount(userId, rawInput) {
      const parsed = deleteAccountInputSchema.safeParse(rawInput);
      if (!parsed.success)
        return { ok: false, reason: "INVALID_INPUT", issues: parsed.error.issues };

      const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!user || user.deletedAt) return { ok: false, reason: "USER_NOT_FOUND" };

      const proof = parsed.data;
      let credential;
      if ("password" in proof) {
        if (!user.passwordHash || !(await verifyPassword(user.passwordHash, proof.password))) {
          return { ok: false, reason: "INVALID_CREDENTIALS" };
        }
        credential = eq(users.passwordHash, user.passwordHash);
      } else {
        if (!googleVerifier) return { ok: false, reason: "GOOGLE_UNAVAILABLE" };
        const identity = await consumeGoogleProof(proof.idToken, "delete", userId);
        if (!identity || identity.subject !== user.googleSubject) {
          return { ok: false, reason: "GOOGLE_CREDENTIAL_INVALID" };
        }
        credential = eq(users.googleSubject, identity.subject);
      }

      // Preserve auction history while removing profile data and sign-in credentials.
      return db.transaction(async (tx): Promise<DeleteAccountResult> => {
        const [deleted] = await tx
          .update(users)
          .set({
            name: "Deleted user",
            email: `deleted+${user.id}@deleted.invalid`,
            passwordHash: null,
            googleSubject: null,
            verified: false,
            emailVerifiedAt: null,
            identityVerifiedAt: null,
            dealerLicenceExpiresAt: null,
            emailVerificationTokenHash: null,
            emailVerificationExpiresAt: null,
            phone: null,
            phone2: null,
            deletedAt: now(),
          })
          .where(and(eq(users.id, userId), isNull(users.deletedAt), credential))
          .returning({ id: users.id });
        if (!deleted) return { ok: false, reason: "INVALID_CREDENTIALS" };
        await tx
          .update(refreshTokens)
          .set({ revokedAt: now() })
          .where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));
        await tx.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, userId));
        await tx.delete(googleAuthChallenges).where(eq(googleAuthChallenges.userId, userId));
        return { ok: true };
      });
    },

    async forgotPassword(rawInput) {
      const parsed = forgotPasswordInputSchema.safeParse(rawInput);
      if (!parsed.success)
        return { ok: false, reason: "INVALID_INPUT", issues: parsed.error.issues };
      const { email } = parsed.data;

      // Same lookup on both paths; the response below is IDENTICAL whether or
      // not the account exists — no enumeration via body or status. The email
      // send is delegated (fire-and-forget at the wiring) so response timing
      // does not leak existence either.
      const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (user?.passwordHash && !user.deletedAt && deps.passwordResetMailer) {
        const { token, tokenHash } = generateOpaqueToken();
        const expiresAt = new Date(now().getTime() + config.passwordResetTtlSeconds * 1000);
        await db.insert(passwordResetTokens).values({ userId: user.id, tokenHash, expiresAt });
        await deps.passwordResetMailer.sendResetEmail({ to: user.email, name: user.name, token });
      }
      return { ok: true };
    },

    async resetPassword(rawInput) {
      const parsed = resetPasswordInputSchema.safeParse(rawInput);
      if (!parsed.success)
        return { ok: false, reason: "INVALID_INPUT", issues: parsed.error.issues };
      const { token, password } = parsed.data;
      const tokenHash = hashOpaqueToken(token);

      return db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(passwordResetTokens)
          .where(eq(passwordResetTokens.tokenHash, tokenHash))
          .limit(1);

        // Unknown, already-used, or expired all collapse to one opaque reason.
        if (!row || row.usedAt !== null || row.expiresAt.getTime() <= now().getTime()) {
          return { ok: false, reason: "RESET_LINK_INVALID" };
        }

        const passwordHash = await hashPassword(config.argon2, password);
        await tx.update(users).set({ passwordHash }).where(eq(users.id, row.userId));

        // Single-use + invalidate this user's OTHER outstanding reset tokens in
        // one update (mark every not-yet-used token used).
        await tx
          .update(passwordResetTokens)
          .set({ usedAt: now() })
          .where(
            and(eq(passwordResetTokens.userId, row.userId), isNull(passwordResetTokens.usedAt)),
          );

        // A reset may mean the account was compromised: revoke ALL refresh
        // tokens so every existing session must re-authenticate.
        await tx
          .update(refreshTokens)
          .set({ revokedAt: now() })
          .where(and(eq(refreshTokens.userId, row.userId), isNull(refreshTokens.revokedAt)));

        return { ok: true };
      });
    },
  };
}

/**
 * Detect a Postgres unique-violation (SQLSTATE 23505). Drizzle wraps the driver
 * error in a DrizzleQueryError, so the pg error (with `.code`) may be nested on
 * `.cause` — walk the chain.
 */
function isUniqueViolation(err: unknown): boolean {
  let current: unknown = err;
  for (let depth = 0; depth < 5 && current !== null && current !== undefined; depth++) {
    if (
      typeof current === "object" &&
      "code" in current &&
      (current as { code?: unknown }).code === "23505"
    ) {
      return true;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}
