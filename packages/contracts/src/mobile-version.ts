import { z } from "zod";

const versionCodeSchema = z.number().int().positive();

/** GET /mobile-version. Null means "not configured", which never prompts. */
export const mobileVersionSchema = z.object({
  /** Newest Android versionCode available on Google Play. */
  latestVersionCode: versionCodeSchema.nullable(),
  /** Oldest Android versionCode that still works with this API. */
  minVersionCode: versionCodeSchema.nullable(),
});
export type MobileVersion = z.infer<typeof mobileVersionSchema>;

export type UpdateStatus = "current" | "available" | "required";

export function updateStatus(installed: number, version: MobileVersion): UpdateStatus {
  if (version.minVersionCode !== null && installed < version.minVersionCode) return "required";
  if (version.latestVersionCode !== null && installed < version.latestVersionCode)
    return "available";
  return "current";
}
