import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// No admin session in these tests.
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));

import { isCronAuthorized, isStatsAuthorized } from "./auth";

const req = (token?: string) =>
  new Request("https://x/api/stats/export", {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });

beforeEach(() => {
  process.env.ADMIN_TOKEN = "admin-secret";
  process.env.CRON_SECRET = "cron-secret";
  process.env.STATS_TOKEN = "stats-secret";
});
afterEach(() => {
  delete process.env.ADMIN_TOKEN;
  delete process.env.CRON_SECRET;
  delete process.env.STATS_TOKEN;
});

describe("stats token", () => {
  it("opens the stats endpoints", async () => {
    expect(await isStatsAuthorized(req("stats-secret"))).toBe(true);
    expect(await isStatsAuthorized(req("cron-secret"))).toBe(true);
  });

  it("rejects no token or a wrong one", async () => {
    expect(await isStatsAuthorized(req())).toBe(false);
    expect(await isStatsAuthorized(req("nope"))).toBe(false);
  });

  it("does not open the cron endpoints", async () => {
    expect(await isCronAuthorized(req("stats-secret"))).toBe(false);
  });

  it("is off when STATS_TOKEN is unset", async () => {
    delete process.env.STATS_TOKEN;
    expect(await isStatsAuthorized(req(""))).toBe(false);
    expect(await isStatsAuthorized(req("stats-secret"))).toBe(false);
  });
});
