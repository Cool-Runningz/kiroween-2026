import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ORIGINAL_ENDPOINT = process.env.DYNAMODB_ENDPOINT;
const ORIGINAL_REGION = process.env.AWS_REGION;

beforeEach(() => {
  vi.resetModules(); // reset module-level singletons between cases
  process.env.AWS_REGION = "us-east-1";
  delete process.env.DYNAMODB_ENDPOINT;
});

afterEach(() => {
  if (ORIGINAL_ENDPOINT === undefined) delete process.env.DYNAMODB_ENDPOINT;
  else process.env.DYNAMODB_ENDPOINT = ORIGINAL_ENDPOINT;
  if (ORIGINAL_REGION === undefined) delete process.env.AWS_REGION;
  else process.env.AWS_REGION = ORIGINAL_REGION;
});

describe("getDocumentClient", () => {
  it("returns the same instance on repeated calls", async () => {
    const { getDocumentClient } = await import("./db");
    expect(getDocumentClient()).toBe(getDocumentClient());
  });

  it("uses the DYNAMODB_ENDPOINT override when set", async () => {
    process.env.DYNAMODB_ENDPOINT = "http://localhost:8000";
    const { getDocumentClient } = await import("./db");
    const client = getDocumentClient();

    const configured = client.config.endpoint;
    expect(configured).toBeTypeOf("function");
    const endpoint = await configured!();
    expect(endpoint.hostname).toBe("localhost");
    expect(endpoint.port).toBe(8000);
    expect(endpoint.protocol).toBe("http:");
  });

  it("sets no endpoint override when DYNAMODB_ENDPOINT is absent", async () => {
    const { getDocumentClient } = await import("./db");
    expect(getDocumentClient().config.endpoint).toBeUndefined();
  });

  it("creates a fresh instance after the module is reset", async () => {
    const first = (await import("./db")).getDocumentClient();
    vi.resetModules();
    const second = (await import("./db")).getDocumentClient();
    expect(second).not.toBe(first);
  });
});

describe("getS3Client", () => {
  it("returns the same instance on repeated calls", async () => {
    const { getS3Client } = await import("./s3");
    expect(getS3Client()).toBe(getS3Client());
  });
});
