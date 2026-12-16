# SAINT FX (saintfx) — project guide for Claude Code

Deriv Blockly bot-builder web app. Stack: Rsbuild + React + MobX. Owner: Paul (`one597971-sys/saintfx`).

## Branches and deploy
- Work on branch `live`. Deriv App Builder overwrites `main`, so never rely on `main`.
- Hosting: Vercel project `saintfx` (id `prj_5ZJVSaVAbxXNYYcET7p2lLhr3vqy`, team `team_EtfjWw11ORsB55RcLDPIttBn`).
- Live URL: https://saintfx-parallax4.vercel.app/ (alias saintfx-ten.vercel.app).
- Deploy: push to `live`, then Vercel MCP `create_deployment` with `forceNew: "1"`, target production, `gitSource {type:github, org:one597971-sys, repo:saintfx, ref:live, sha:<commit>}`, projectSettings `{framework:null, installCommand:"npm install", buildCommand:"npm run build", outputDirectory:"dist", nodeVersion:"22.x"}`.
- Build takes about 200-250 s. Poll `get_deployment` until READY. The Vercel build is the only real typecheck (no network for npm locally).
- Commits end with:
  `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`
  `Claude-Session: <current session URL>`

## Layout
- `src/pages/main/main.tsx` — tabs: Dashboard, Bot Builder, Charts, Analysis, Saint Bots. Tab ids in `src/constants/bot-contents.ts` (DBOT_TABS).
- `src/pages/saint-bots/` — bot library (`bots.ts` lists bots + imports XML from `src/xml/`).
- `src/pages/chart/chart-switcher.tsx` — Standard chart vs SAINT Sniper (iframe `/sniper/index.html`).
- `public/sniper/` — Sniper chart (engine.js = ATR+EMA signal engine, SCALP preset; app.js = canvas UI).
- `public/analysis/` — Analysis tab (historical ticks, even/odd, over/under, AI signal engine).
- `src/styles/glass-a11y.scss` — liquid-glass + accessibility rules. Do NOT put `backdrop-filter` on layout containers (header, footer, modals, dropdowns, run panel); it breaks fixed-position children.
- Default bot: `src/external/bot-skeleton/scratch/dbot.js` line 9 imports `src/xml/saint_guard_digit_over.xml`.

## Bot XML rules (Blockly)
- A block may have at most ONE `<next>`. A second one throws "Next statement is already connected" and the whole import fails. Chain via the last block's `<next>`.
- `purchase` has no next connection. Put `before_purchase` at y=1000 so it doesn't hide under Trade parameters.
- After editing a bot XML: parse with minidom, check no block has >1 `<next>`, then test the load on the live site.

## Testing without a local browser
- Vercel sandbox desktop (`open_sandbox_desktop`, `sandbox_desktop_*`) is billed to the user's team and expires after 30 min. Use sparingly.
- Cheap console check: in `~/pw` run a headless Playwright script that opens `/#saint_bots`, clicks a bot's Open button and prints `console.error`/`pageerror`.
- Deriv public WS (`wss://api.derivws.com/trading/v1/options/ws/public`) works from the browser, not from the sandbox shell.

## Safety and expectations
- Default to Demo accounts. Never store or log API tokens.
- Every bot needs hard limits (take profit, stop loss, loss streak, max runs).
- Synthetic indices are random; no strategy has a proven edge. Scalping multiplies payout cost. Say so; no hype.

## User preferences
Clear, direct, professional, step-by-step. Full working solutions. State assumptions. Ask questions only when necessary.

## Open items
- Verify Scalp mode on live data and the Scalper block layout visually.
- Optional: custom domain on Vercel, remove Google Tag Manager/LiveChat, fix failing `.github/workflows/static.yml`.
