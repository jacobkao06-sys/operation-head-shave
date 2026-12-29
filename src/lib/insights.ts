/**
 * Private Instagram stats for Jacob's growth tracking. Not part of the
 * accountability rig: nothing here reads or writes the check state, and a
 * failure here must never affect a check.
 *
 * One snapshot per UTC day, kept forever in KV under ohs:stats:<YYYY-MM-DD>.
 * The point is history: Instagram only shows 90 days of insights and audience
 * data is only ever "now", so a daily record is the thing the app can't give
 * him. Snapshots stay in KV and are never written to log/, which is a public
 * repo.
 *
 * Meta's metric names change between API versions and some only apply to some
 * media types. So every request is tolerant: a batch that fails is retried one
 * metric at a time, a metric that fails is recorded in `errors` and skipped
 * for the rest of the run, and the snapshot is saved with whatever came back.
 */

import { env_ } from "./config";
import { refreshIfNeeded } from "./sources/instagram";
import { getBackend, loadIg } from "./store";

const GRAPH = "https://graph.instagram.com";
const DAY_MS = 86_400_000;

export const STATS_PREFIX = "ohs:stats:";
const statsKey = (date: string) => `${STATS_PREFIX}${date}`;

// --- Shapes ---------------------------------------------------------------

export type Breakdown = Record<string, number>;

export interface MediaStat {
  id: string;
  timestamp: string;
  permalink: string;
  mediaType: string;
  productType: string | null;
  caption: string;
  likes: number | null;
  comments: number | null;
  /** Insight metrics by Meta's name: views, reach, saved, shares, ... */
  metrics: Record<string, number>;
}

export interface Snapshot {
  date: string;
  takenAt: string;
  account: {
    username: string | null;
    followers: number | null;
    follows: number | null;
    mediaCount: number | null;
  };
  /** False until Jacob reconnects with the insights permission. */
  insightsGranted: boolean;
  /** Totals for the previous UTC day. */
  day: { date: string; metrics: Record<string, number>; breakdowns: Record<string, Breakdown> };
  audience: {
    followers: Record<string, Breakdown>;
    engaged: Record<string, Breakdown>;
    onlineByHour: Breakdown | null;
  };
  media: MediaStat[];
  errors: string[];
}

// --- Parsing (pure, tested) -----------------------------------------------

interface InsightRow {
  name?: string;
  total_value?: {
    value?: number;
    breakdowns?: { results?: { dimension_values?: string[]; value?: number }[] }[];
  };
  values?: { value?: unknown }[];
}

/** A metric's single number, whether Meta sent total_value or a values series. */
export function rowValue(row: InsightRow): number | null {
  if (typeof row.total_value?.value === "number") return row.total_value.value;
  const vals = row.values ?? [];
  const nums = vals.map((v) => v.value).filter((v): v is number => typeof v === "number");
  return nums.length ? nums.reduce((a, b) => a + b, 0) : null;
}

/** {dimension: value} from a total_value breakdown. */
export function rowBreakdown(row: InsightRow): Breakdown | null {
  const results = row.total_value?.breakdowns?.[0]?.results;
  if (!results?.length) return null;
  const out: Breakdown = {};
  for (const r of results) {
    const k = (r.dimension_values ?? []).join(" / ") || "?";
    if (typeof r.value === "number") out[k] = (out[k] ?? 0) + r.value;
  }
  return out;
}

/** online_followers comes back as values[0].value = {"0": n, ..., "23": n}. */
export function rowHourMap(row: InsightRow): Breakdown | null {
  const v = row.values?.[0]?.value;
  if (!v || typeof v !== "object") return null;
  const out: Breakdown = {};
  for (const [k, n] of Object.entries(v as Record<string, unknown>)) {
    if (typeof n === "number") out[k] = n;
  }
  return Object.keys(out).length ? out : null;
}

export function utcDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

// --- Fetching -------------------------------------------------------------

type Got = { ok: true; json: unknown } | { ok: false; error: string };

async function get(path: string, params: Record<string, string>, token: string): Promise<Got> {
  const url = new URL(`${GRAPH}/${env_.igApiVersion()}/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set("access_token", token);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: "no-store" });
    const text = await res.text();
    if (!res.ok) {
      let msg = `${res.status}`;
      try {
        msg = (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? msg;
      } catch {}
      return { ok: false, error: msg };
    }
    return { ok: true, json: JSON.parse(text) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Ask for several metrics at once; if Meta rejects the batch (one bad name
 * fails all of them), ask one at a time and remember which names are bad.
 */
async function insights(
  path: string,
  metrics: string[],
  params: Record<string, string>,
  token: string,
  bad: Set<string>,
  errors: string[],
  label: string,
): Promise<InsightRow[]> {
  const wanted = metrics.filter((m) => !bad.has(`${label}:${m}`));
  if (!wanted.length) return [];
  const batch = await get(path, { ...params, metric: wanted.join(",") }, token);
  if (batch.ok) return ((batch.json as { data?: InsightRow[] }).data ?? []);

  const rows: InsightRow[] = [];
  for (const m of wanted) {
    const one = await get(path, { ...params, metric: m }, token);
    if (one.ok) rows.push(...((one.json as { data?: InsightRow[] }).data ?? []));
    else {
      bad.add(`${label}:${m}`);
      errors.push(`${label} ${m}: ${one.error}`);
    }
  }
  return rows;
}

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx]);
      }
    }),
  );
  return out;
}

const DAY_METRICS = [
  "reach",
  "views",
  "accounts_engaged",
  "total_interactions",
  "likes",
  "comments",
  "saves",
  "shares",
  "replies",
  "profile_links_taps",
];
const REEL_METRICS = [
  "views",
  "reach",
  "saved",
  "shares",
  "likes",
  "comments",
  "total_interactions",
  "ig_reels_avg_watch_time",
  "ig_reels_video_view_total_time",
];
const FEED_METRICS = [
  "views",
  "reach",
  "saved",
  "shares",
  "likes",
  "comments",
  "total_interactions",
  "follows",
  "profile_visits",
];
const DEMO_BREAKDOWNS = ["age", "gender", "country", "city"];

export async function takeSnapshot(now = new Date()): Promise<Snapshot> {
  const creds = await loadIg();
  if (!creds) throw new Error("No Instagram token in KV — reconnect from /admin");
  const token = (await refreshIfNeeded(creds, now)).accessToken;

  const errors: string[] = [];
  const bad = new Set<string>();

  // Account basics. Basic permission covers these.
  const me = await get(
    "me",
    { fields: "user_id,username,followers_count,follows_count,media_count" },
    token,
  );
  const meJson = (me.ok ? me.json : {}) as Record<string, unknown>;
  if (!me.ok) errors.push(`account: ${me.error}`);
  const num = (v: unknown) => (typeof v === "number" ? v : null);

  // Yesterday, as a closed UTC day.
  const dayStart = new Date(Date.parse(utcDate(now)) - DAY_MS);
  const range = {
    period: "day",
    metric_type: "total_value",
    since: String(Math.floor(dayStart.getTime() / 1000)),
    until: String(Math.floor(dayStart.getTime() / 1000) + 86_400),
  };
  const dayMetrics: Record<string, number> = {};
  const dayBreakdowns: Record<string, Breakdown> = {};
  for (const row of await insights("me/insights", DAY_METRICS, range, token, bad, errors, "day")) {
    const v = rowValue(row);
    if (row.name && v !== null) dayMetrics[row.name] = v;
  }
  // Followers vs non-followers: the discovery number.
  for (const m of ["reach", "views", "follows_and_unfollows"]) {
    const rows = await insights(
      "me/insights",
      [m],
      { ...range, breakdown: "follow_type" },
      token,
      bad,
      errors,
      "day-split",
    );
    const b = rows[0] ? rowBreakdown(rows[0]) : null;
    if (b) dayBreakdowns[m] = b;
  }

  // Audience. Meta withholds these under 100 followers; that shows up as an
  // error string, not a crash.
  const followers: Record<string, Breakdown> = {};
  const engaged: Record<string, Breakdown> = {};
  for (const [metric, into] of [
    ["follower_demographics", followers],
    ["engaged_audience_demographics", engaged],
  ] as const) {
    for (const breakdown of DEMO_BREAKDOWNS) {
      const rows = await insights(
        "me/insights",
        [metric],
        { period: "lifetime", timeframe: "this_month", metric_type: "total_value", breakdown },
        token,
        new Set(), // a breakdown failing must not block the next one
        errors,
        `${metric}:${breakdown}`,
      );
      const b = rows[0] ? rowBreakdown(rows[0]) : null;
      if (b) into[breakdown] = b;
    }
  }
  const online = await insights(
    "me/insights",
    ["online_followers"],
    { period: "lifetime" },
    token,
    bad,
    errors,
    "online",
  );
  const onlineByHour = online[0] ? rowHourMap(online[0]) : null;

  // Recent posts and their insights.
  const list = await get(
    "me/media",
    {
      fields: "id,caption,media_type,media_product_type,timestamp,permalink,like_count,comments_count",
      limit: "25",
    },
    token,
  );
  if (!list.ok) errors.push(`media list: ${list.error}`);
  const items = ((list.ok ? list.json : {}) as { data?: Record<string, unknown>[] }).data ?? [];

  const media = await pool(items, 5, async (m): Promise<MediaStat> => {
    const product = typeof m.media_product_type === "string" ? m.media_product_type : null;
    const isReel = product === "REELS";
    const metrics: Record<string, number> = {};
    const rows = await insights(
      `${m.id}/insights`,
      isReel ? REEL_METRICS : FEED_METRICS,
      {},
      token,
      bad,
      errors,
      isReel ? "reel" : "post",
    );
    for (const row of rows) {
      const v = rowValue(row);
      if (row.name && v !== null) metrics[row.name] = v;
    }
    return {
      id: String(m.id),
      timestamp: String(m.timestamp),
      permalink: String(m.permalink ?? ""),
      mediaType: String(m.media_type ?? ""),
      productType: product,
      caption: String(m.caption ?? "").slice(0, 140),
      likes: num(m.like_count),
      comments: num(m.comments_count),
      metrics,
    };
  });

  const insightsGranted =
    Object.keys(dayMetrics).length > 0 || media.some((m) => Object.keys(m.metrics).length > 0);

  return {
    date: utcDate(now),
    takenAt: now.toISOString(),
    account: {
      username: typeof meJson.username === "string" ? meJson.username : null,
      followers: num(meJson.followers_count),
      follows: num(meJson.follows_count),
      mediaCount: num(meJson.media_count),
    },
    insightsGranted,
    day: { date: utcDate(dayStart), metrics: dayMetrics, breakdowns: dayBreakdowns },
    audience: { followers, engaged, onlineByHour },
    media,
    // Dedupe: the same bad metric fails once per post otherwise.
    errors: [...new Set(errors)].slice(0, 40),
  };
}

// --- Storage --------------------------------------------------------------

export async function saveSnapshot(s: Snapshot): Promise<void> {
  await getBackend().set(statsKey(s.date), s);
}

export async function hasSnapshot(date: string): Promise<boolean> {
  return (await getBackend().get(statsKey(date))) !== null;
}

/** Newest first. */
export async function loadSnapshots(limit = 400): Promise<Snapshot[]> {
  const keys = (await getBackend().keys(STATS_PREFIX)).sort().reverse().slice(0, limit);
  const all = await Promise.all(keys.map((k) => getBackend().get<Snapshot>(k)));
  return all.filter((s): s is Snapshot => s !== null);
}

/** Take today's snapshot unless one exists. `force` retakes it. */
export async function snapshotIfDue(force = false, now = new Date()) {
  const date = utcDate(now);
  if (!force && (await hasSnapshot(date))) return { taken: false as const, date };
  const s = await takeSnapshot(now);
  await saveSnapshot(s);
  return { taken: true as const, date, snapshot: s };
}

// --- Derived numbers for the page and the export --------------------------

export function interactions(m: MediaStat): number | null {
  if (typeof m.metrics.total_interactions === "number") return m.metrics.total_interactions;
  const parts = [m.likes, m.comments, m.metrics.saved, m.metrics.shares];
  return parts.some((p) => typeof p === "number")
    ? parts.reduce<number>((a, p) => a + (typeof p === "number" ? p : 0), 0)
    : null;
}

/** Interactions divided by reach: the number brands ask for first. */
export function engagementRate(m: MediaStat): number | null {
  const i = interactions(m);
  const r = m.metrics.reach;
  return i !== null && r ? i / r : null;
}

/** Saves + shares per 1,000 views: the best predictor of non-follower push. */
export function sharesSavesPer1k(m: MediaStat): number | null {
  const v = m.metrics.views;
  if (!v) return null;
  return (((m.metrics.saved ?? 0) + (m.metrics.shares ?? 0)) / v) * 1000;
}

export function followsPer1k(m: MediaStat): number | null {
  const v = m.metrics.views;
  return v && typeof m.metrics.follows === "number" ? (m.metrics.follows / v) * 1000 : null;
}

/** Share of the day's reach that came from accounts not following him. */
export function nonFollowerShare(b: Breakdown | undefined): number | null {
  if (!b) return null;
  const non = Object.entries(b).find(([k]) => /non/i.test(k))?.[1] ?? 0;
  const total = Object.values(b).reduce((a, n) => a + n, 0);
  return total ? non / total : null;
}
