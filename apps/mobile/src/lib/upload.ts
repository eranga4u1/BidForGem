import { MEDIA_LIMITS, MEDIA_RULES } from "@gem/contracts";
import { FileSystemUploadType, getInfoAsync, uploadAsync } from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";
import { api } from "./api";

export type VisualMediaType = "photo" | "video";

export interface PickedMedia {
  type: VisualMediaType;
  uri: string;
  mime: string;
  sizeBytes: number;
  fileName?: string;
}

export type MediaCounts = Record<VisualMediaType, number>;

export function countMedia(items: readonly { type: string }[]): MediaCounts {
  return {
    photo: items.filter((m) => m.type === "photo").length,
    video: items.filter((m) => m.type === "video").length,
  };
}

/**
 * Open the library for any mix of photos and videos. Files the API would refuse
 * are dropped here, with a message, rather than failing halfway through an upload.
 */
export async function pickGemMedia(
  existing: MediaCounts,
): Promise<{ items: PickedMedia[]; problem: string | null }> {
  const remaining = {
    photo: Math.max(0, MEDIA_LIMITS.photo - existing.photo),
    video: Math.max(0, MEDIA_LIMITS.video - existing.video),
  };
  const mediaTypes: ImagePicker.MediaType[] = [
    ...(remaining.photo > 0 ? (["images"] as const) : []),
    ...(remaining.video > 0 ? (["videos"] as const) : []),
  ];
  if (mediaTypes.length === 0) return { items: [], problem: limitMessage() };

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes,
    allowsMultipleSelection: true,
    selectionLimit: remaining.photo + remaining.video,
    quality: 0.8,
  });
  if (result.canceled) return { items: [], problem: null };

  const items: PickedMedia[] = [];
  let problem: string | null = null;
  for (const asset of result.assets) {
    const type: VisualMediaType = asset.type === "video" ? "video" : "photo";
    const rule = MEDIA_RULES[type];
    const mime = asset.mimeType ?? (type === "video" ? "video/mp4" : "image/jpeg");
    const sizeBytes = asset.fileSize || (await fileSize(asset.uri));
    if (!rule.mimes.includes(mime)) {
      problem =
        type === "video" ? "Videos must be MP4 or MOV." : "Photos must be JPEG, PNG or WebP.";
    } else if (sizeBytes > rule.maxBytes) {
      problem = `Each ${type} can be up to ${rule.maxBytes / (1024 * 1024)} MB.`;
    } else if (remaining[type] === 0) {
      problem = limitMessage();
    } else {
      remaining[type] -= 1;
      items.push({
        type,
        uri: asset.uri,
        mime,
        sizeBytes,
        ...(asset.fileName ? { fileName: asset.fileName } : {}),
      });
    }
  }
  return { items, problem };
}

/**
 * Upload one file to a gem: request a pre-signed ticket from the API, PUT the
 * raw bytes straight to storage (never through our API), then mark it complete.
 * Mirrors the web upload flow. Returns the new media id.
 */
export async function uploadGemMedia(gemId: string, item: PickedMedia): Promise<string> {
  const ticket = await api.media.requestUpload(gemId, {
    type: item.type,
    mime: item.mime,
    sizeBytes: item.sizeBytes || 1,
    ...(item.fileName ? { filename: item.fileName } : {}),
  });
  try {
    const res = await uploadAsync(ticket.url, item.uri, {
      httpMethod: "PUT",
      uploadType: FileSystemUploadType.BINARY_CONTENT,
      headers: ticket.headers,
    });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`Media upload failed (${res.status})`);
    }
    await api.media.complete(gemId, ticket.mediaId);
    return ticket.mediaId;
  } catch (err) {
    // Release the reserved slot so a retry doesn't run into the media limit.
    await api.media.remove(gemId, ticket.mediaId).catch(() => undefined);
    throw err;
  }
}

async function fileSize(uri: string): Promise<number> {
  const info = await getInfoAsync(uri);
  return info.exists && !info.isDirectory ? info.size : 0;
}

function limitMessage(): string {
  return `A listing can have up to ${MEDIA_LIMITS.photo} photos and ${MEDIA_LIMITS.video} videos.`;
}
