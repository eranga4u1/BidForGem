import "reflect-metadata";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { makeTestApi, type TestApi } from "../test/nest-app.js";

let api: TestApi;

beforeAll(async () => {
  api = await makeTestApi();
});
afterEach(() => {
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await api.close();
});

describe("GET /mobile-version", () => {
  it.each([
    ["", "", null, null],
    ["15", "", 15, null],
    ["16", "15", 16, 15],
    ["15", "99", 15, 15], // can't require more than the store has
    ["", "15", null, null],
    ["1.0.7", "-1", null, null],
  ])("latest %j, min %j", async (latest, min, latestVersionCode, minVersionCode) => {
    vi.stubEnv("MOBILE_LATEST_VERSION_CODE", latest);
    vi.stubEnv("MOBILE_MIN_VERSION_CODE", min);
    const res = await request(api.app.getHttpServer()).get("/mobile-version").expect(200);
    expect(res.body).toEqual({ latestVersionCode, minVersionCode });
  });
});
