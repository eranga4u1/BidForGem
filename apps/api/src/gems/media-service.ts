import { randomUUID } from "node:crypto";
import { and, eq, gt, ne, or } from "drizzle-orm";
import {
  MEDIA_LIMITS,
  MEDIA_RULES,
  requestUploadInputSchema,
  type MediaType,
  type PublicMedia,
  type UploadTicket,
} from "@gem/contracts";
import type { ZodError } from "zod";
import { gems, media } from "../db/schema.js";
import type { StorageProvider, StorageVisibility } from "../storage/provider.js";
import {
  isDeleted,
  isGemLocked,
  loadGem,
  loadVisibleGem,
  lockGemForChange,
  type Db,
} from "./access.js";
import { toPublicMedia } from "./mappers.js";

type Issues = ZodError["issues"];

/** Presigned upload URLs are valid for 10 minutes. */
const UPLOAD_URL_TTL_SECONDS = 600;
/** Certificate read URLs are short-lived (5 minutes). */
const CERTIFICATE_READ_TTL_SECONDS = 300;

export type RequestUploadResult =
  | { ok: true; ticket: UploadTicket }
  | { ok: false; reason: "INVALID_INPUT"; issues: Issues }
  | {
      ok: false;
      reason:
        | "NOT_FOUND"
        | "FORBIDDEN"
        | "UNSUPPORTED_MEDIA_TYPE"
        | "FILE_TOO_LARGE"
        | "MEDIA_LIMIT_REACHED";
    };

export type CompleteUploadResult =
  | { ok: true; media: PublicMedia }
  | {
      ok: false;
      reason:
        "NOT_FOUND" | "FORBIDDEN" | "UPLOAD_INCOMPLETE" | "FILE_TOO_LARGE" | "MEDIA_LIMIT_REACHED";
    };

export type DeleteMediaResult =
  { ok: true } | { ok: false; reason: "NOT_FOUND" | "FORBIDDEN" | "GEM_NOT_EDITABLE" };

export type ReadUrlResult =
  | { ok: true; url: string; expiresAt: Date | null }
  | { ok: false; reason: "NOT_FOUND" | "UNAUTHORIZED" };

export interface MediaService {
  requestUpload(sellerId: string, gemId: string, input: unknown): Promise<RequestUploadResult>;
  completeUpload(sellerId: string, gemId: string, mediaId: string): Promise<CompleteUploadResult>;
  deleteMedia(sellerId: string, gemId: string, mediaId: string): Promise<DeleteMediaResult>;
  getReadUrl(viewerId: string | null, gemId: string, mediaId: string): Promise<ReadUrlResult>;
}

export interface MediaServiceDeps {
  db: Db;
  storage: StorageProvider;
  now?: () => Date;
}

/** Clients upload here; nothing under this prefix is trusted or listed. */
const STAGING_PREFIX = "uploads/";

const visibilityOf = (type: MediaType): StorageVisibility =>
  type === "certificate" ? "private" : "public";

/**
 * Build an object key. Derived only from server-generated ids — NEVER from a
 * client filename. Certificates go under a separate private prefix.
 */
function objectKey(type: MediaType, gemId: string, objectId: string): string {
  return type === "certificate"
    ? `certificates/${gemId}/${objectId}`
    : `gems/${gemId}/media/${objectId}`;
}

export function createMediaService(deps: MediaServiceDeps): MediaService {
  const { db, storage } = deps;
  const now = deps.now ?? (() => new Date());

  /** Best-effort cleanup: a leftover object must not fail a finished request. */
  const discard = (object: { key: string; visibility: StorageVisibility }): Promise<void> =>
    storage.delete(object).catch(() => undefined);

  return {
    async requestUpload(sellerId, gemId, rawInput) {
      const parsed = requestUploadInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        return { ok: false, reason: "INVALID_INPUT", issues: parsed.error.issues };
      }
      const { type, mime, sizeBytes } = parsed.data;

      const gem = await loadGem(db, gemId);
      if (!gem || isDeleted(gem)) return { ok: false, reason: "NOT_FOUND" };
      if (gem.sellerId !== sellerId) return { ok: false, reason: "FORBIDDEN" };

      // Validate mime + size BEFORE issuing a URL.
      const rule = MEDIA_RULES[type];
      if (!rule.mimes.includes(mime)) return { ok: false, reason: "UNSUPPORTED_MEDIA_TYPE" };
      if (sizeBytes > rule.maxBytes) return { ok: false, reason: "FILE_TOO_LARGE" };

      // Enforce per-gem, per-type count limits. An abandoned upload stops holding
      // a slot once its URL has expired, or failed attempts would use up the limit.
      const uploadCutoff = new Date(now().getTime() - UPLOAD_URL_TTL_SECONDS * 1000);
      const existing = await db
        .select({ id: media.id })
        .from(media)
        .where(
          and(
            eq(media.gemId, gemId),
            eq(media.type, type),
            or(eq(media.status, "ready"), gt(media.createdAt, uploadCutoff)),
          ),
        );
      if (existing.length >= MEDIA_LIMITS[type]) {
        return { ok: false, reason: "MEDIA_LIMIT_REACHED" };
      }

      const mediaId = randomUUID();
      const key = STAGING_PREFIX + objectKey(type, gemId, mediaId);

      await db.insert(media).values({
        id: mediaId,
        gemId,
        type,
        mime,
        size: sizeBytes,
        storageKey: key,
        status: "pending",
        url: null,
      });

      const target = await storage.getUploadUrl({
        key,
        contentType: mime,
        maxSizeBytes: rule.maxBytes,
        visibility: visibilityOf(type),
        expiresInSeconds: UPLOAD_URL_TTL_SECONDS,
      });

      return {
        ok: true,
        ticket: {
          mediaId,
          url: target.url,
          method: target.method,
          headers: target.headers,
          expiresAt: target.expiresAt,
        },
      };
    },

    async completeUpload(sellerId, gemId, mediaId) {
      const gem = await loadGem(db, gemId);
      if (!gem || isDeleted(gem)) return { ok: false, reason: "NOT_FOUND" };
      if (gem.sellerId !== sellerId) return { ok: false, reason: "FORBIDDEN" };

      const [row] = await db
        .select()
        .from(media)
        .where(and(eq(media.id, mediaId), eq(media.gemId, gemId)))
        .limit(1);
      if (!row) return { ok: false, reason: "NOT_FOUND" };

      // Completed media is final: never read the staged file a second time.
      if (row.status === "ready") return { ok: true, media: toPublicMedia(row) };

      const visibility = visibilityOf(row.type);
      const staged = { key: row.storageKey, visibility };
      // A fresh key per attempt, so concurrent attempts can't overwrite each other.
      const final = { key: objectKey(row.type, gemId, randomUUID()), visibility };
      const promoted = await storage.promoteUpload({
        from: staged.key,
        to: final.key,
        visibility,
        contentType: row.mime,
        maxSizeBytes: MEDIA_RULES[row.type].maxBytes,
      });
      if (!promoted.ok) {
        if (promoted.reason === "MISSING") return { ok: false, reason: "UPLOAD_INCOMPLETE" };
        await db.delete(media).where(and(eq(media.id, mediaId), eq(media.status, "pending")));
        await discard(staged);
        return { ok: false, reason: "FILE_TOO_LARGE" };
      }

      const result = await db.transaction(async (tx): Promise<CompleteUploadResult> => {
        // Serialize completions per gem so the limit holds for parallel uploads.
        const [locked] = await tx.select().from(gems).where(eq(gems.id, gemId)).for("update");
        const [current] = await tx.select().from(media).where(eq(media.id, mediaId));
        if (!locked || isDeleted(locked) || !current) return { ok: false, reason: "NOT_FOUND" };
        if (current.status === "ready") return { ok: true, media: toPublicMedia(current) };

        const ready = await tx.$count(
          media,
          and(
            eq(media.gemId, gemId),
            eq(media.type, row.type),
            eq(media.status, "ready"),
            ne(media.id, mediaId),
          ),
        );
        if (ready >= MEDIA_LIMITS[row.type]) {
          await tx.delete(media).where(eq(media.id, mediaId));
          return { ok: false, reason: "MEDIA_LIMIT_REACHED" };
        }

        const [updated] = await tx
          .update(media)
          .set({
            status: "ready",
            storageKey: final.key,
            size: promoted.sizeBytes,
            url: storage.publicUrl(final.key, visibility),
          })
          .where(eq(media.id, mediaId))
          .returning();
        if (!updated) throw new Error("Media update returned no row");
        return { ok: true, media: toPublicMedia(updated) };
      });

      await discard(staged);
      const [kept] = await db
        .select({ id: media.id })
        .from(media)
        .where(eq(media.storageKey, final.key));
      if (!kept) await discard(final);
      return result;
    },

    async deleteMedia(sellerId, gemId, mediaId) {
      const removed = await db.transaction(async (tx) => {
        const { gem } = await lockGemForChange(tx, gemId);
        if (!gem || isDeleted(gem)) return { ok: false, reason: "NOT_FOUND" } as const;
        if (gem.sellerId !== sellerId) return { ok: false, reason: "FORBIDDEN" } as const;

        const [row] = await tx
          .select()
          .from(media)
          .where(and(eq(media.id, mediaId), eq(media.gemId, gemId)));
        if (!row) return { ok: false, reason: "NOT_FOUND" } as const;
        // Photos, videos and certificates are part of what buyers bid on.
        if (row.status === "ready" && (await isGemLocked(tx, gemId)))
          return { ok: false, reason: "GEM_NOT_EDITABLE" } as const;

        await tx.delete(media).where(eq(media.id, mediaId));
        return { ok: true, row } as const;
      });
      if (!removed.ok) return removed;

      // After commit, so a slow storage call never holds up bidding.
      const { row } = removed;
      await storage.delete({ key: row.storageKey, visibility: visibilityOf(row.type) });
      return { ok: true };
    },

    async getReadUrl(viewerId, gemId, mediaId) {
      const gem = await loadVisibleGem(db, gemId, viewerId);
      if (!gem) return { ok: false, reason: "NOT_FOUND" };

      const [row] = await db
        .select()
        .from(media)
        .where(and(eq(media.id, mediaId), eq(media.gemId, gemId)))
        .limit(1);
      // Never serve pending media.
      if (!row || row.status !== "ready") return { ok: false, reason: "NOT_FOUND" };

      const key = row.storageKey;
      const visibility = visibilityOf(row.type);

      if (row.type === "certificate") {
        // Certificates: authenticated users only, short-lived signed URL.
        if (!viewerId) return { ok: false, reason: "UNAUTHORIZED" };
        const url = await storage.getReadUrl({
          key,
          visibility,
          expiresInSeconds: CERTIFICATE_READ_TTL_SECONDS,
        });
        return {
          ok: true,
          url,
          expiresAt: new Date(now().getTime() + CERTIFICATE_READ_TTL_SECONDS * 1000),
        };
      }

      // Public media: stable CDN URL, no expiry.
      const url = storage.publicUrl(key, visibility) ?? row.url;
      if (!url) return { ok: false, reason: "NOT_FOUND" };
      return { ok: true, url, expiresAt: null };
    },
  };
}
