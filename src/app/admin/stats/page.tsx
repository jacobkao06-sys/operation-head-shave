/**
 * /admin/stats. Jacob's private Instagram growth numbers, built from the daily
 * snapshots in src/lib/insights.ts. Admin session only, server-rendered, no
 * client JS, same terminal palette as /admin.
 */

import type { Metadata } from "next";
import Link from "next/link";
import { KeyValue } from "@/components/KeyValue";
import { isAdmin } from "@/lib/auth";
import {
  engagementRate,
  followsPer1k,
  loadSnapshots,
  nonFollowerShare,
  sharesSavesPer1k,
  type Breakdown,
  type Snapshot,
} from "@/lib/insights";
import { doStatsSnapshot } from "../actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "STATS", robots: { index: false, follow: false } };

const section: React.CSSProperties = {
  border: "1px solid var(--fg-dim)",
  padding: "1.1rem 1.2rem",
  display: "flex",
  flexDirection: "column",
  gap: "0.8rem",
};
const th: React.CSSProperties = { textAlign: "right", padding: "0.3rem 0.6rem", whiteSpace: "nowrap" };
const td: React.CSSProperties = { ...th, fontWeight: "normal" };

function H({ children }: { children: React.ReactNode }) {
  return (
    <h2 style={{ margin: 0, fontSize: "0.9rem", letterSpacing: "0.12em", textTransform: "uppercase" }}>
      {children}
    </h2>
  );
}

const n = (v: number | null | undefined) => (typeof v === "number" ? v.toLocaleString("en-US") : "—");
const pct = (v: number | null) => (v === null ? "—" : `${(v * 100).toFixed(1)}%`);
const one = (v: number | null) => (v === null ? "—" : v.toFixed(1));
const signed = (v: number | null) => (v === null ? "—" : `${v >= 0 ? "+" : ""}${v.toLocaleString("en-US")}`);

const BLOCKS = "▁▂▃▄▅▆▇█";
function spark(values: number[]): string {
  if (values.length < 2) return "";
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  return values.map((v) => BLOCKS[hi === lo ? 3 : Math.round(((v - lo) / (hi - lo)) * 7)]).join("");
}

/** Followers `days` ago, from the nearest snapshot on or before that date. */
function changeOver(snaps: Snapshot[], days: number): number | null {
  const now = snaps[0]?.account.followers;
  if (typeof now !== "number") return null;
  const cutoff = Date.parse(snaps[0].date) - days * 86_400_000;
  const then = snaps.find((s) => Date.parse(s.date) <= cutoff && typeof s.account.followers === "number");
  return then ? now - (then.account.followers as number) : null;
}

function Bars({ data, top = 8 }: { data: Breakdown | undefined; top?: number }) {
  if (!data) return <p className="statusblock" style={{ margin: 0 }}>NOT AVAILABLE YET</p>;
  const total = Object.values(data).reduce((a, b) => a + b, 0) || 1;
  const rows = Object.entries(data)
    .sort((a, b) => b[1] - a[1])
    .slice(0, top);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.2rem" }}>
      {rows.map(([k, v]) => (
        <div key={k} style={{ display: "grid", gridTemplateColumns: "9rem 1fr 3.5rem", gap: "0.6rem" }}>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{k}</span>
          <span aria-hidden="true">{"█".repeat(Math.max(1, Math.round((v / total) * 30)))}</span>
          <span style={{ textAlign: "right" }}>{pct(v / total)}</span>
        </div>
      ))}
    </div>
  );
}

export default async function StatsPage() {
  if (!(await isAdmin())) {
    return (
      <main style={{ padding: "3rem 1.5rem" }}>
        <p className="statusblock">
          SIGN IN AT <Link href="/admin">/ADMIN</Link> FIRST.
        </p>
      </main>
    );
  }

  const snaps = await loadSnapshots();
  const s = snaps[0];
  const series = [...snaps]
    .reverse()
    .map((x) => x.account.followers)
    .filter((v): v is number => typeof v === "number");

  return (
    <main
      data-status="SAFE"
      style={{ padding: "2rem 1.25rem 4rem", maxWidth: "62rem", display: "flex", flexDirection: "column", gap: "1.5rem" }}
    >
      <h1 className="heading" style={{ fontSize: "clamp(1.8rem, 7vw, 3rem)" }}>
        STATS
        <span className="cursor" aria-hidden="true" />
      </h1>

      <p className="statusblock" style={{ margin: 0, display: "flex", flexWrap: "wrap", gap: "0 1.5rem" }}>
        <Link className="tap" href="/admin">← ADMIN</Link>
        <a className="tap" href="/api/stats/export?format=csv">POSTS CSV ↓</a>
        <a className="tap" href="/api/stats/export?format=followers">FOLLOWERS CSV ↓</a>
        <a className="tap" href="/api/stats/export">ALL JSON ↓</a>
      </p>

      <form action={doStatsSnapshot}>
        <button className="btn" type="submit">TAKE A SNAPSHOT NOW</button>
      </form>

      {!s ? (
        <section style={section}>
          <p style={{ margin: 0 }}>
            No snapshots yet. One is taken automatically each day after the first check; or press the
            button above.
          </p>
        </section>
      ) : (
        <>
          {!s.insightsGranted ? (
            <section style={{ ...section, borderColor: "var(--fg)" }}>
              <H>Insights not connected</H>
              <p style={{ margin: 0 }}>
                Only basic numbers are available. To unlock views, reach, saves, shares and audience,
                reconnect Instagram once with the new permission.
              </p>
              <a className="tap" href="/api/auth/instagram/start">RECONNECT INSTAGRAM →</a>
            </section>
          ) : null}

          <section style={section}>
            <H>@{s.account.username ?? "?"} · as of {s.date}</H>
            <KeyValue k="Followers" v={n(s.account.followers)} />
            <KeyValue k="Change, 7 days" v={signed(changeOver(snaps, 7))} />
            <KeyValue k="Change, 30 days" v={signed(changeOver(snaps, 30))} />
            <KeyValue k="Following" v={n(s.account.follows)} />
            <KeyValue k="Posts" v={n(s.account.mediaCount)} />
            {series.length > 1 ? (
              <p style={{ margin: 0, fontSize: "1.4rem", letterSpacing: "0.05em" }} aria-label="Follower trend">
                {spark(series.slice(-60))}
              </p>
            ) : (
              <p className="statusblock" style={{ margin: 0 }}>
                THE TREND LINE STARTS AFTER A SECOND DAY OF SNAPSHOTS.
              </p>
            )}
          </section>

          <section style={section}>
            <H>Yesterday ({s.day.date}, UTC)</H>
            <KeyValue k="Accounts reached" v={n(s.day.metrics.reach)} />
            <KeyValue k="Reach from non-followers" v={pct(nonFollowerShare(s.day.breakdowns.reach))} />
            <KeyValue k="Views" v={n(s.day.metrics.views)} />
            <KeyValue k="Accounts engaged" v={n(s.day.metrics.accounts_engaged)} />
            <KeyValue k="Interactions" v={n(s.day.metrics.total_interactions)} />
            <KeyValue k="Saves / shares" v={`${n(s.day.metrics.saves)} / ${n(s.day.metrics.shares)}`} />
            <KeyValue k="Bio link taps" v={n(s.day.metrics.profile_links_taps)} />
            {s.day.breakdowns.follows_and_unfollows ? (
              <KeyValue
                k="Follows / unfollows"
                v={Object.entries(s.day.breakdowns.follows_and_unfollows)
                  .map(([k, v]) => `${k.toLowerCase().replace("_", "-")} ${v}`)
                  .join(" · ")}
              />
            ) : null}
          </section>

          <section style={section}>
            <H>Recent posts</H>
            <p className="statusblock" style={{ margin: 0 }}>
              ENGAGEMENT = INTERACTIONS ÷ REACH. S+S/1K = SAVES + SHARES PER 1,000 VIEWS. F/1K = FOLLOWS
              PER 1,000 VIEWS (FEED POSTS ONLY — META DOES NOT REPORT IT FOR REELS).
            </p>
            <div style={{ overflowX: "auto" }}>
              <table style={{ borderCollapse: "collapse", width: "100%", fontSize: "0.85rem" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid var(--fg-dim)" }}>
                    <th style={{ ...th, textAlign: "left" }}>Posted</th>
                    <th style={{ ...th, textAlign: "left" }}>Type</th>
                    <th style={th}>Views</th>
                    <th style={th}>Reach</th>
                    <th style={th}>Likes</th>
                    <th style={th}>Saves</th>
                    <th style={th}>Shares</th>
                    <th style={th}>Engmt</th>
                    <th style={th}>S+S/1k</th>
                    <th style={th}>F/1k</th>
                    <th style={th}>Avg watch</th>
                  </tr>
                </thead>
                <tbody>
                  {s.media.map((m) => (
                    <tr key={m.id} style={{ borderBottom: "1px dotted var(--fg-dim)" }}>
                      <td style={{ ...td, textAlign: "left" }}>
                        <a href={m.permalink} target="_blank" rel="noreferrer" title={m.caption}>
                          {m.timestamp.slice(0, 10)}
                        </a>
                      </td>
                      <td style={{ ...td, textAlign: "left" }}>
                        {(m.productType === "REELS" ? "REEL" : m.mediaType).replace("CAROUSEL_ALBUM", "CAROUSEL")}
                      </td>
                      <td style={td}>{n(m.metrics.views)}</td>
                      <td style={td}>{n(m.metrics.reach)}</td>
                      <td style={td}>{n(m.likes)}</td>
                      <td style={td}>{n(m.metrics.saved)}</td>
                      <td style={td}>{n(m.metrics.shares)}</td>
                      <td style={td}>{pct(engagementRate(m))}</td>
                      <td style={td}>{one(sharesSavesPer1k(m))}</td>
                      <td style={td}>{one(followsPer1k(m))}</td>
                      <td style={td}>
                        {typeof m.metrics.ig_reels_avg_watch_time === "number"
                          ? `${(m.metrics.ig_reels_avg_watch_time / 1000).toFixed(1)}s`
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section style={section}>
            <H>Who follows you</H>
            <p className="statusblock" style={{ margin: 0 }}>
              INSTAGRAM ONLY SHOWS AUDIENCE DATA ONCE AN ACCOUNT HAS ABOUT 100 FOLLOWERS.
            </p>
            <H>Age</H>
            <Bars data={s.audience.followers.age} />
            <H>Gender</H>
            <Bars data={s.audience.followers.gender} />
            <H>Top countries</H>
            <Bars data={s.audience.followers.country} top={6} />
            <H>Top cities</H>
            <Bars data={s.audience.followers.city} top={6} />
          </section>

          <section style={section}>
            <H>Who engages (this month)</H>
            <H>Age</H>
            <Bars data={s.audience.engaged.age} />
            <H>Gender</H>
            <Bars data={s.audience.engaged.gender} />
          </section>

          {s.audience.onlineByHour ? (
            <section style={section}>
              <H>When followers are online (hour, UTC)</H>
              <Bars
                data={Object.fromEntries(
                  Object.entries(s.audience.onlineByHour).map(([h, v]) => [`${h.padStart(2, "0")}:00`, v]),
                )}
                top={6}
              />
            </section>
          ) : null}

          {s.errors.length ? (
            <details style={section}>
              <summary className="statusblock" style={{ margin: 0, cursor: "pointer" }}>
                {s.errors.length} METRIC{s.errors.length === 1 ? "" : "S"} INSTAGRAM DID NOT RETURN
              </summary>
              <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: "0.75rem" }}>{s.errors.join("\n")}</pre>
            </details>
          ) : null}
        </>
      )}
    </main>
  );
}
