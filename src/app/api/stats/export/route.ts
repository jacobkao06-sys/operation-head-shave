/**
 * Private download (STATS_TOKEN bearer, cron bearer or admin session) of the stats history: ?format=csv gives one row per
 * post (latest numbers), ?format=followers gives the daily follower series,
 * anything else gives every snapshot as JSON.
 */

import { NextResponse } from "next/server";
import { isStatsAuthorized } from "@/lib/auth";
import {
  engagementRate,
  followsPer1k,
  loadSnapshots,
  sharesSavesPer1k,
} from "@/lib/insights";

export const dynamic = "force-dynamic";

function csv(rows: (string | number | null | undefined)[][]): string {
  return rows
    .map((r) =>
      r
        .map((c) => {
          const s = c === null || c === undefined ? "" : String(c);
          return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        })
        .join(","),
    )
    .join("\n");
}

export async function GET(req: Request) {
  if (!(await isStatsAuthorized(req))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const format = new URL(req.url).searchParams.get("format");
  const snaps = await loadSnapshots();

  if (format === "followers") {
    const body = csv([
      ["date", "followers", "following", "posts", "reach_prev_day", "views_prev_day"],
      ...[...snaps].reverse().map((s) => [
        s.date,
        s.account.followers,
        s.account.follows,
        s.account.mediaCount,
        s.day.metrics.reach,
        s.day.metrics.views,
      ]),
    ]);
    return new NextResponse(body, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": 'attachment; filename="followers.csv"',
      },
    });
  }

  if (format === "csv") {
    const latest = snaps[0];
    const pct = (n: number | null) => (n === null ? null : (n * 100).toFixed(2));
    const fix = (n: number | null) => (n === null ? null : n.toFixed(2));
    const body = csv([
      [
        "posted", "type", "permalink", "caption", "views", "reach", "likes", "comments",
        "saves", "shares", "follows", "avg_watch_s", "engagement_rate_pct",
        "saves_shares_per_1k_views", "follows_per_1k_views",
      ],
      ...(latest?.media ?? []).map((m) => [
        m.timestamp,
        m.productType ?? m.mediaType,
        m.permalink,
        m.caption,
        m.metrics.views,
        m.metrics.reach,
        m.likes,
        m.comments,
        m.metrics.saved,
        m.metrics.shares,
        m.metrics.follows,
        m.metrics.ig_reels_avg_watch_time !== undefined
          ? (m.metrics.ig_reels_avg_watch_time / 1000).toFixed(1)
          : null,
        pct(engagementRate(m)),
        fix(sharesSavesPer1k(m)),
        fix(followsPer1k(m)),
      ]),
    ]);
    return new NextResponse(body, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": 'attachment; filename="posts.csv"',
      },
    });
  }

  return NextResponse.json(snaps, {
    headers: { "content-disposition": 'attachment; filename="instagram-stats.json"' },
  });
}
