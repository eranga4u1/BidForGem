export type StorageVisibility = "public" | "private";

export interface UploadUrlRequest {
  key: string;
  contentType: string;
  maxSizeBytes: number;
  visibility: StorageVisibility;
  expiresInSeconds: number;
}

export interface UploadTarget {
  url: string;
  method: "PUT";
  headers: Record<string, string>;
  expiresAt: Date;
}

export interface ReadUrlRequest {
  key: string;
  visibility: StorageVisibility;
  expiresInSeconds: number;
}

export interface DeleteRequest {
  key: string;
  visibility: StorageVisibility;
}

export interface PromoteUploadRequest {
  /** Staging key the client uploaded to. */
  from: string;
  /** Final key. Never handed to a client as an upload target. */
  to: string;
  visibility: StorageVisibility;
  /** Served content type; replaces whatever the client sent with the upload. */
  contentType: string;
  maxSizeBytes: number;
}

export type PromoteUploadResult =
  { ok: true; sizeBytes: number } | { ok: false; reason: "MISSING" | "TOO_LARGE" };

/**
 * Object-storage abstraction. The client uploads/downloads DIRECTLY to storage
 * via these URLs — file bytes never stream through the API server.
 */
export interface StorageProvider {
  /**
   * Presigned URL the client PUTs the file to. It enforces neither size nor
   * content type and stays usable until it expires, so point it at a staging key
   * and call `promoteUpload` before trusting the file.
   */
  getUploadUrl(req: UploadUrlRequest): Promise<UploadTarget>;
  /** Short-lived signed download URL (used for private certificates). */
  getReadUrl(req: ReadUrlRequest): Promise<string>;
  /**
   * Check the uploaded file's real size, then copy exactly those bytes to the
   * final key. The staged object is left for the caller to delete.
   */
  promoteUpload(req: PromoteUploadRequest): Promise<PromoteUploadResult>;
  delete(req: DeleteRequest): Promise<void>;
  /** Stable public URL for public objects; null for private ones. */
  publicUrl(key: string, visibility: StorageVisibility): string | null;
}
