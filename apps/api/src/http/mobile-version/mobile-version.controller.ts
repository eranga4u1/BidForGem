import { Controller, Get, Header } from "@nestjs/common";
import type { MobileVersion } from "@gem/contracts";

function versionCode(name: string): number | null {
  const value = Number(process.env[name]);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

/** Tells installed apps whether Google Play has a newer version. */
@Controller("mobile-version")
export class MobileVersionController {
  @Get()
  @Header("Cache-Control", "no-store")
  get(): MobileVersion {
    const latest = versionCode("MOBILE_LATEST_VERSION_CODE");
    const min = versionCode("MOBILE_MIN_VERSION_CODE");
    return {
      latestVersionCode: latest,
      // Never require a version that isn't in the store yet: it would lock users out.
      minVersionCode: latest !== null && min !== null ? Math.min(min, latest) : null,
    };
  }
}
