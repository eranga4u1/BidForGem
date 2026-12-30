import { describe, expect, it } from "vitest";
import { updateStatus } from "./mobile-version.js";

describe("updateStatus", () => {
  it.each([
    [14, 15, null, "available"],
    [15, 15, null, "current"],
    [16, 15, null, "current"], // a test build ahead of the store
    [14, 16, 15, "required"],
    [15, 16, 15, "available"],
    [14, null, null, "current"],
  ] as const)("installed %s, latest %s, min %s -> %s", (installed, latest, min, expected) => {
    expect(updateStatus(installed, { latestVersionCode: latest, minVersionCode: min })).toBe(
      expected,
    );
  });
});
