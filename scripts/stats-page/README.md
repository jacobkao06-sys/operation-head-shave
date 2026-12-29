# Private Instagram stats page

Jacob's growth stats are a **private Claude artifact**, not part of shave.jacobkao.com:
https://claude.ai/artifact/LJEjbzxR7Ni29Ug7qgMF1g (slug `9c45be2a-e529-4c46-a86b-77a0505df4af`).

## Refreshing it (Claude does this when Jacob asks)

1. Optional, for numbers newer than today's 6-hourly cron:
   `curl -s -X POST -H "Authorization: Bearer $(cat ~/.config/ohs/stats-token)" "https://shave.jacobkao.com/api/stats/snapshot?force=1"`
2. `node scripts/stats-page/build.mjs` writes `.ohs-stats/index.html` (gitignored).
3. Republish that file to the artifact slug above with the claude-artifacts
   `publish_files` tool (`as: index.html`, current `base_version` from `get_artifact`).

## Pieces

- `STATS_TOKEN` (Vercel, production, sensitive) opens `/api/stats/export` and
  `/api/stats/snapshot` only. A copy lives at `~/.config/ohs/stats-token`
  (outside the repo). Rotate: new value in both places, then redeploy.
- The daily snapshot still runs from `.github/workflows/check.yml` and stays in KV.
- Never commit the built page or any snapshot: this repo is public.
