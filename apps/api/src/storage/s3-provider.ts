import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type {
  DeleteRequest,
  PromoteUploadRequest,
  PromoteUploadResult,
  ReadUrlRequest,
  StorageProvider,
  StorageVisibility,
  UploadTarget,
  UploadUrlRequest,
} from "./provider.js";

export interface S3StorageConfig {
  region: string;
  /** Custom endpoint for S3-compatible storage (e.g. Cloudflare R2). */
  endpoint?: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Bucket for public objects (photos/videos). */
  publicBucket: string;
  /** Separate, non-public bucket for certificates. */
  privateBucket: string;
  /** CDN base URL that serves the public bucket. */
  publicBaseUrl: string;
  forcePathStyle?: boolean;
}

/**
 * S3-compatible storage (targeting Cloudflare R2 via the S3 API).
 *
 * A presigned PUT can't enforce size or Content-Type, so clients upload to a
 * staging key and `promoteUpload` checks and copies the file to its final key,
 * setting the Content-Type itself. Certificates live in a separate private bucket and are
 * only ever reachable through short-lived signed GET URLs.
 */
export function createS3Storage(config: S3StorageConfig): StorageProvider {
  const client = new S3Client({
    region: config.region,
    ...(config.endpoint ? { endpoint: config.endpoint } : {}),
    forcePathStyle: config.forcePathStyle ?? false,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });

  const bucketFor = (visibility: StorageVisibility): string =>
    visibility === "public" ? config.publicBucket : config.privateBucket;

  return {
    async getUploadUrl(req: UploadUrlRequest): Promise<UploadTarget> {
      const command = new PutObjectCommand({
        Bucket: bucketFor(req.visibility),
        Key: req.key,
        ContentType: req.contentType,
      });
      const url = await getSignedUrl(client, command, { expiresIn: req.expiresInSeconds });
      return {
        url,
        method: "PUT",
        headers: { "content-type": req.contentType },
        expiresAt: new Date(Date.now() + req.expiresInSeconds * 1000),
      };
    },

    getReadUrl(req: ReadUrlRequest): Promise<string> {
      const command = new GetObjectCommand({ Bucket: bucketFor(req.visibility), Key: req.key });
      return getSignedUrl(client, command, { expiresIn: req.expiresInSeconds });
    },

    async promoteUpload(req: PromoteUploadRequest): Promise<PromoteUploadResult> {
      const Bucket = bucketFor(req.visibility);
      try {
        const head = await client.send(new HeadObjectCommand({ Bucket, Key: req.from }));
        const sizeBytes = head.ContentLength ?? 0;
        if (sizeBytes === 0 || !head.ETag) return { ok: false, reason: "MISSING" };
        if (sizeBytes > req.maxSizeBytes) return { ok: false, reason: "TOO_LARGE" };
        await client.send(
          new CopyObjectCommand({
            Bucket,
            Key: req.to,
            CopySource: `${Bucket}/${req.from}`,
            // Fails if the client replaced the file after it was measured.
            CopySourceIfMatch: head.ETag,
            MetadataDirective: "REPLACE",
            ContentType: req.contentType,
          }),
        );
        return { ok: true, sizeBytes };
      } catch (err) {
        const status = err instanceof S3ServiceException ? err.$metadata.httpStatusCode : undefined;
        if (status === 404 || status === 412) return { ok: false, reason: "MISSING" };
        throw err;
      }
    },

    async delete(req: DeleteRequest): Promise<void> {
      await client.send(
        new DeleteObjectCommand({ Bucket: bucketFor(req.visibility), Key: req.key }),
      );
    },

    publicUrl(key: string, visibility: StorageVisibility): string | null {
      if (visibility !== "public") return null;
      return `${config.publicBaseUrl.replace(/\/+$/, "")}/${key}`;
    },
  };
}
