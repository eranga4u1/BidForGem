import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createS3Storage } from "./s3-provider.js";
import type { StorageProvider } from "./provider.js";

/** Checks the real S3 requests we send, against a minimal local S3 stand-in. */
describe("S3 storage promoteUpload", () => {
  let server: Server;
  let storage: StorageProvider;
  let requests: IncomingMessage[];
  let headStatus: number;
  let copyStatus: number;
  let size: number;

  beforeEach(async () => {
    requests = [];
    headStatus = 200;
    copyStatus = 200;
    size = 500;
    server = createServer((req, res) => {
      requests.push(req);
      if (req.method === "HEAD") {
        res.writeHead(headStatus, { "content-length": String(size), etag: '"v1"' }).end();
      } else {
        res
          .writeHead(copyStatus, { "content-type": "application/xml" })
          .end(
            copyStatus === 200
              ? "<CopyObjectResult><ETag>&quot;v1&quot;</ETag></CopyObjectResult>"
              : "<Error><Code>PreconditionFailed</Code></Error>",
          );
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    storage = createS3Storage({
      region: "auto",
      endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      accessKeyId: "test",
      secretAccessKey: "test",
      publicBucket: "gem-public",
      privateBucket: "gem-private",
      publicBaseUrl: "https://cdn.gem.test",
      forcePathStyle: true,
    });
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  const promote = (): ReturnType<StorageProvider["promoteUpload"]> =>
    storage.promoteUpload({
      from: "uploads/a",
      to: "gems/b",
      visibility: "public",
      contentType: "image/png",
      maxSizeBytes: 1000,
    });

  it("copies the exact measured file and sets the content type itself", async () => {
    expect(await promote()).toEqual({ ok: true, sizeBytes: 500 });
    const copy = requests[1]!;
    expect(copy.method).toBe("PUT");
    expect(copy.url).toMatch(/^\/gem-public\/gems\/b/);
    expect(copy.headers).toMatchObject({
      "x-amz-copy-source": "gem-public/uploads/a",
      "x-amz-copy-source-if-match": '"v1"',
      "x-amz-metadata-directive": "REPLACE",
      "content-type": "image/png",
    });
  });

  it("never copies an oversized file", async () => {
    size = 1001;
    expect(await promote()).toEqual({ ok: false, reason: "TOO_LARGE" });
    expect(requests).toHaveLength(1);
  });

  it("reports a missing file, or one replaced while being checked", async () => {
    headStatus = 404;
    expect(await promote()).toEqual({ ok: false, reason: "MISSING" });
    headStatus = 200;
    copyStatus = 412;
    expect(await promote()).toEqual({ ok: false, reason: "MISSING" });
  });
});
