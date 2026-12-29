#!/usr/bin/env node
/**
 * Builds Jacob's private Instagram stats page (a private Claude artifact).
 *
 *   node scripts/stats-page/build.mjs
 *
 * Reads every daily snapshot from /api/stats/export with the STATS_TOKEN
 * bearer (kept outside the repo at ~/.config/ohs/stats-token), keeps only the
 * fields the page shows, and writes .ohs-stats/index.html (gitignored). Claude
 * then republishes that file to the artifact. The numbers never enter git:
 * this repo is public.
 */

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const url = process.env.APP_URL ?? "https://shave.jacobkao.com";
const token =
  process.env.STATS_TOKEN ?? readFileSync(join(homedir(), ".config/ohs/stats-token"), "utf8").trim();

const res = await fetch(`${url}/api/stats/export`, {
  headers: { authorization: `Bearer ${token}` },
});
if (!res.ok) throw new Error(`export ${res.status}: ${await res.text()}`);
const snaps = await res.json(); // newest first
if (!snaps.length) throw new Error("no snapshots yet");
const s = snaps[0];

const data = {
  username: s.account.username,
  takenAt: s.takenAt,
  insightsGranted: s.insightsGranted,
  errors: s.errors,
  followers: [...snaps]
    .reverse()
    .map((x) => ({ date: x.date, n: x.account.followers }))
    .filter((x) => typeof x.n === "number"),
  day: { date: s.day.date, metrics: s.day.metrics, reach: s.day.breakdowns.reach ?? null },
  audience: s.audience,
  posts: s.media.map((m) => ({
    at: m.timestamp,
    url: m.permalink,
    reel: m.productType === "REELS",
    kind: m.productType === "REELS" ? "Reel" : m.mediaType === "CAROUSEL_ALBUM" ? "Carousel" : m.mediaType === "VIDEO" ? "Video" : "Photo",
    caption: m.caption.split("\n")[0].slice(0, 70),
    likes: m.likes,
    comments: m.comments,
    m: m.metrics,
  })),
};

const json = JSON.stringify(data).replace(/</g, "\\u003c");
const html = readFileSync(join(here, "template.html"), "utf8").replace("/*DATA*/null", json);
mkdirSync(join(root, ".ohs-stats"), { recursive: true });
const out = join(root, ".ohs-stats", "index.html");
writeFileSync(out, html);
console.log(`wrote ${out}: ${snaps.length} snapshot(s), latest ${s.date}, ${s.media.length} posts`);
