import { describe, expect, it } from "vitest";
import {
  engagementRate,
  followsPer1k,
  nonFollowerShare,
  rowBreakdown,
  rowHourMap,
  rowValue,
  sharesSavesPer1k,
  type MediaStat,
} from "./insights";

const media = (metrics: Record<string, number>, likes: number | null = null, comments: number | null = null): MediaStat => ({
  id: "1", timestamp: "2026-12-25T00:00:00Z", permalink: "", mediaType: "VIDEO",
  productType: "REELS", caption: "", likes, comments, metrics,
});

describe("insight parsing", () => {
  it("reads total_value and sums a values series", () => {
    expect(rowValue({ total_value: { value: 42 } })).toBe(42);
    expect(rowValue({ values: [{ value: 3 }, { value: 4 }] })).toBe(7);
    expect(rowValue({})).toBeNull();
  });

  it("turns a breakdown into a dimension map", () => {
    const row = {
      total_value: {
        breakdowns: [{ results: [
          { dimension_values: ["25-34"], value: 60 },
          { dimension_values: ["18-24"], value: 40 },
        ] }],
      },
    };
    expect(rowBreakdown(row)).toEqual({ "25-34": 60, "18-24": 40 });
    expect(rowBreakdown({ total_value: { value: 1 } })).toBeNull();
  });

  it("reads online_followers' hour map and ignores junk", () => {
    expect(rowHourMap({ values: [{ value: { "0": 5, "13": 9, x: "no" } }] })).toEqual({ "0": 5, "13": 9 });
    expect(rowHourMap({ values: [] })).toBeNull();
  });
});

describe("derived numbers", () => {
  it("engagement is interactions over reach, preferring Meta's total", () => {
    expect(engagementRate(media({ total_interactions: 50, reach: 1000 }))).toBe(0.05);
    // No total: likes + comments + saves + shares.
    expect(engagementRate(media({ saved: 5, shares: 5, reach: 200 }, 8, 2))).toBe(0.1);
    expect(engagementRate(media({ total_interactions: 5 }))).toBeNull();
  });

  it("saves+shares and follows per 1k views", () => {
    expect(sharesSavesPer1k(media({ views: 2000, saved: 6, shares: 4 }))).toBe(5);
    expect(sharesSavesPer1k(media({ saved: 6 }))).toBeNull();
    expect(followsPer1k(media({ views: 500, follows: 2 }))).toBe(4);
    expect(followsPer1k(media({ views: 500 }))).toBeNull();
  });

  it("non-follower share does not mistake FOLLOWER for NON_FOLLOWER", () => {
    expect(nonFollowerShare({ FOLLOWER: 30, NON_FOLLOWER: 70 })).toBe(0.7);
    expect(nonFollowerShare(undefined)).toBeNull();
  });
});
