# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project overview

Two separate things live here:

1. **Website** — React 18 + TypeScript + Vite + Tailwind CSS v4. Hosted on GitHub Pages (auto-deploys on push to `main`) with Cloudflare in front. Live at `truebeast.io`.
2. **Discord bot** — Node.js single-file bot in `discord-bot/index.js` (plus `pond.js` for the frog game). Runs on Fly.io.

## Commands

### Website
```bash
npm run dev       # local dev server
npm run build     # tsc + vite build
npm run preview   # preview production build
```
Always commit and push after changes — never tell Kiernen to check localhost.

### Discord bot
```bash
cd discord-bot
npm start                        # run locally
~/.fly/bin/flyctl deploy         # deploy to Fly.io (run from discord-bot/)
~/.fly/bin/flyctl logs           # stream live logs
~/.fly/bin/flyctl ssh console    # shell into the running container
```

Env vars are set as Fly.io secrets (`flyctl secrets set KEY=value`). See `discord-bot/.env.example` for the full list.

## Website architecture

- `src/config.ts` — single source of truth: `SITE_CONFIG` holds all giveaways, tools, social links, Firebase config, YouTube API key
- `src/pages/` — all route pages
- `src/components/layout/Navigation.tsx` — 3-column navbar (TRUEBEAST wordmark | centered nav | auth controls); near-solid charcoal bar `rgba(27, 27, 28, 0.92)` (white in light mode)
- Layout: normal website sizing. Content width `max-w-7xl mx-auto px-5 sm:px-8`; no full-screen sections; root font-size only grows on 2800px+ screens (Kiernen is on 1440p and hated the old 125% zoom). Charcoal palette (bg `#141415`, panels `#1b1b1c`), not pure black. Shared utilities in globals.css: `.btn-primary`, `.btn-secondary`, `.card-lift`, `.section-band` (alternating strip), `.hero-spotlight` (soft top glow). Keep glows subtle, not gimmicky.
- **Blackout theme** (Kiernen's choice, Dec 2026): black & white, square corners, Anton display headings (uppercase) + Inter body. Lives in `src/styles/globals.css`, scoped to `html.site-scale` (PageLayout pages), so games/overlays keep their colours. Decorative Tailwind hues (green, emerald, violet, purple, pink, cyan, amber, yellow…) are remapped to a neutral ramp there: `bg-green-500` renders white (black in light mode). Red/blue/indigo keep their colour (errors, YouTube, Discord). Don't reintroduce green/amber accents or gradient glows on site pages.
- Brand assets in `public/assets/logos/`: `wordmark.png` (TRUEBEAST), `tb.png` (TB badge, also favicon/apple-touch icon)
- `src/contexts/AuthContext.tsx` — Firebase Auth context (login/logout)
- `src/lib/firebase.ts` — all Firebase/Firestore logic
- Admin login: `kiernenyt@gmail.com` in Firebase Auth
- SPA routing on GitHub Pages: `public/404.html` encodes path as `?p=`, `index.html` restores it via `history.replaceState`

## Bot architecture

### Single-file structure
`index.js` is one large file (~12k+ lines). All state lives in in-memory Maps at the top. The bot saves to Firestore every 60 seconds and on graceful shutdown (SIGTERM, 30s kill timeout).

### Firestore access
No Firebase SDK — all reads/writes are raw REST API calls (`fetch`). The helpers are `firestoreGet`, `firestoreSet`, and `firestoreSetWithMask`. **Critical:** Firestore security rules only allow two collection names: `botConfig` and `knowledgeBase`. Pond frog docs live at `botConfig/pond_<userId>` (tagged `kind: 'pondFrog'`). Never write to any other collection — writes will silently fail with 403.

When writing partial updates, always include `updateMask.fieldPaths` — a PATCH without it is a full document overwrite and will silently delete all other fields.

### State persistence pattern
Every major data structure follows the same pattern:
1. In-memory Map populated at startup from Firestore
2. A `_loaded` flag guards writes so an empty in-memory state never overwrites real Firestore data
3. Full backup saved to `botConfig/discordBackup` every 60s; also individual Firestore docs for critical data
4. Data restored at startup from both primary docs and backup fallback

### Bump tracking
The bot detects `/bump` by watching for Disboard's bot confirmation message (from bot ID `302050872383242240`). The last bumper's ID and next reminder time are persisted to `botConfig/disboard`.

**Weekly Bump Leaderboard**: bump counts are tracked per ISO week in `bumpCounts` (Map) and persisted to `botConfig/bumpLeaderboard`. Every hour `checkWeeklyBumpReset` runs — if the ISO week has rolled over it posts the leaderboard to the bump channel and reassigns the `BUMP_KING_ROLE_ID` role. `/bump-leaderboard` shows current week standings. The role ID (`1521821341790113862` — "Top Bumper 👑") is hardcoded in `BUMP_KING_ROLE_ID`.

### Feature flags
`botFeatures` object is refreshed from `botConfig/features` every 5 minutes. Check the relevant flag before running optional features (e.g. `if (!botFeatures.bumpReminders) return`).

### Pond game (`pond.js`)
Fully self-contained module — no circular requires with `index.js`. Exports: `pondCommands`, `isPondCommand`, `handlePondInteraction`, `isPondButton`, `handlePondButtonInteraction`, `isPondModal`, `handlePondModalInteraction`, `startPondTicker`. All frog state goes through `normalizeFrog()` to backfill missing fields safely.

### Planned sessions (`sessions.js`)
Self-contained like `casino.js` (`startSessions`, `isSessionInteraction`, `handleSessionInteraction`, `handleSessionChannelDelete`, `flushSessions`; customId prefix `ses:`). Panel (Components v2, like Voice Rooms) lives in the read-only `#plan-a-session`; session channels go in the Custom Voice Chats category (`CATEGORY_ID` `1560119653500715028`). Each session = hidden text + voice channel; access is per-user channel overwrites (owner, invitees, `MOD_ROLE_ID`, server owner), so removing someone deletes their overwrites. Create flow: modal → ephemeral "Find a time" message (Create schedule link to `/meet?name=…` / Submit link modal / Skip). The tools' Create schedule link adds `&session=<textChannelId>` so the site tags the event (`discordSession`) and the bot can pick it up via REST `runQuery`. Inside sessions, the tools and notices are classic embeds + buttons; the pinned announcement (posted after the tools) is a Components v2 card copying the hand-made Powder Park layout. Channel names are `🎮│Name`; adds/removes/joins only get ephemeral confirmations. State in `botConfig/sessions` (`sessionsJson`, `tzJson`).

### Recorder (`recorder.js`)
Craig-style multi-track voice recording, self-contained (`recorderCommands`, `startRecorder`, `flushRecorder`, …; customId prefix `rec:`). `/record start` joins a VC, tags the bot nickname `[RECORDING] `, posts a Components v2 panel and DMs the requester a link to `truebeast.io/rec/<id>?key=…` (site page `src/pages/Recording.tsx`). Raw Opus per speaker goes to `/data/recordings/<id>/<track>.pkt` on the Fly volume `recordings`. It hooks `VoiceReceiver.onUdpMessage` for RTP timestamps, which is why `@discordjs/voice` is pinned to exactly `0.19.2`: check `hookReceiver` before upgrading. The bot serves an HTTP API on :8080 (`truebeast-beast-bot.fly.dev`, `[http_service]` in fly.toml) that rebuilds gap-free Ogg tracks and runs ffmpeg export jobs. Live recordings survive deploys (flushed on SIGTERM, resumed on boot). Settings in `botConfig/recorder` (`settingsJson`). Each custom room and session gets a red "Record this chat" station card (`postRecordingStation`, called from the cvc create flow and the `onSessionReady` hook passed to `startSessions`). Anyone in that voice chat can start from it, and it doubles as the live panel. The admin panel's Recordings tab (`src/pages/admin/RecordingsTab.tsx`) uses `/api/admin/*`, authed with the super admin's Firebase ID token.

### Interaction routing in index.js
`interactionCreate` dispatches in this order: autocomplete → pond commands → slash commands → buttons (pond buttons, then bot-own buttons) → modal submits (pond modals, then bot-own modals) → select menus. Each handler checks `interaction.commandName` / `interaction.customId` prefix.

### UPDATE_NOTES
The `UPDATE_NOTES` constant near the top of `index.js` is what `/bot-updates` shows users. Update it before every deploy to describe what changed.

### CHANGELOG
`discord-bot/CHANGELOG.md` — append a new dated entry for every deploy. Most recent first.

## Announcement approval queue

`/announce-draft` (and the admin dashboard's "Draft with AI & send for approval" panel) queue a Firestore doc in `announceDrafts` with `status: 'pending'`. The bot's `pollAnnounceDrafts` (every 20s) drafts the copy with Claude Haiku, posts a Components v2 preview to #testing (`ANNOUNCE_TESTING_CHANNEL_ID`) with Approve/Request Changes/Discard buttons, and only posts to the real target channel on approval. "Request Changes" opens a modal and loops the draft back through Claude. Any other code (site events, cron) can queue a draft the same way — see the doc-shape comment above `pollAnnounceDrafts` in `discord-bot/index.js`. A basic weekly/day+hour schedule lives in `botConfig/announceSchedule` (`entriesJson`), checked hourly — no dashboard UI for it yet.

## Key channel/role IDs (hardcoded in index.js)
- `OWNER_DISCORD_ID` — `392450364340830208` (Kiernen)
- Disboard bot ID — `302050872383242240`
- `MOD_ROLE_ID` — `874315329474555944`
- Voice rank roles — `VOICE_RANK_ROLES` array with 11 tiers (Bronze I → Apex Predator)
