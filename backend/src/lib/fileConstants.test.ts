import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DELETE_TIME_BUDGET_MS, LEASE_MS, LEASE_SAFETY_MS, MIN_COPY_LEASE_MS } from "./fileConstants";

// The disk-delete safety argument (design.md, "Timing proof") requires
// LEASE_MS >= 3x the Lambda timeout. If you change `Timeout` in
// backend/template.yaml, update LEASE_MS in fileConstants.ts so this test passes.
function readLambdaTimeoutSeconds(): number {
  const yaml = readFileSync(resolve(__dirname, "../../template.yaml"), "utf8");
  const matches = [...yaml.matchAll(/^\s*Timeout:\s*(\d+)\s*(?:#.*)?$/gm)].map((m) => Number(m[1]));
  if (matches.length === 0) throw new Error("No Timeout found in template.yaml");
  // Use the largest timeout so the check stays safe if more functions are added.
  return Math.max(...matches);
}

describe("fileConstants lease relationships", () => {
  const timeoutMs = readLambdaTimeoutSeconds() * 1000;

  it("reads a positive Lambda timeout from template.yaml", () => {
    expect(timeoutMs).toBeGreaterThan(0);
  });

  it("LEASE_MS is at least 3x the Lambda timeout", () => {
    expect(LEASE_MS).toBeGreaterThanOrEqual(3 * timeoutMs);
  });

  it("MIN_COPY_LEASE_MS is below LEASE_MS", () => {
    expect(MIN_COPY_LEASE_MS).toBeLessThan(LEASE_MS);
  });

  it("DELETE_TIME_BUDGET_MS is below the Lambda timeout", () => {
    expect(DELETE_TIME_BUDGET_MS).toBeLessThan(timeoutMs);
  });

  it("LEASE_SAFETY_MS is positive", () => {
    expect(LEASE_SAFETY_MS).toBeGreaterThan(0);
  });
});
