/**
 * Daily private stats snapshot. Called by the GitHub Actions workflow after
 * every check; takes at most one snapshot per UTC day.
 *
 * The response is deliberately a summary only: the workflow log is public,
 * and the numbers themselves belong in KV and on /admin/stats.
 */

import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/auth";
import { snapshotIfDue } from "@/lib/insights";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!(await isCronAuthorized(req))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const force = new URL(req.url).searchParams.get("force") === "1";
  try {
    const r = await snapshotIfDue(force);
    return NextResponse.json({
      ok: true,
      date: r.date,
      taken: r.taken,
      insightsGranted: r.taken ? r.snapshot.insightsGranted : undefined,
      posts: r.taken ? r.snapshot.media.length : undefined,
      errorCount: r.taken ? r.snapshot.errors.length : undefined,
    });
  } catch (err) {
    console.error("[stats] snapshot failed:", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
