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
- `src/pages/Home.tsx` matches the Stream Glow mockup (Kiernen asked for it exactly): title row with YouTube/Discord buttons, latest video + "More to watch" list (from `botConfig/youtubeSlots`), "Rep the Beast" merch row (Coming soon tiles until Shopify is connected), Discord banner.
- `src/components/layout/Navigation.tsx` - flat full-width fixed bar (`h-16`, so PageLayout's main has `pt-16`): wordmark | nav links | cart, theme, account, Subscribe. Signed out: "Sign in" opens the site-wide `AuthModal` (`src/components/auth/AuthModal.tsx`: Google + email/password, create account, password reset). Signed in: avatar menu (My account, Orders, Support tickets, Admin panel only when `isAdmin`, Sign out).
- **Stream Glow theme** (Kiernen's choice, Dec 2026, from his stream lighting): deep plum page (`#1b1019`) with an orange → magenta → purple glow at the top (`GradientBackground.tsx`), orange accent `#fb7c37` (dark text on it), rounded corners, Barlow Condensed headings (uppercase) + Inter body. Lives in `src/styles/globals.css`, scoped to `html.site-scale` (PageLayout pages), so games/overlays keep their colours. Green, emerald, lime, orange, amber and yellow Tailwind classes are remapped to the orange ramp (`bg-green-500` renders orange); teal/cyan/sky to violet; greys to warm lavender greys in dark mode. Violet, purple, pink, red, blue, indigo keep their colour. `.text-gradient` is the orange-pink-purple light gradient. Design canvas with the mockups: https://claude.ai/artifact/Mrq9U1reCABJSb6NQiG7M2
- Light mode = mockup "H · Light: soft white cards" on the same canvas (Kiernen's pick): warm white `#fdfaf8` page, the glow at the top, white `.glass` cards with `#e3d6dd` outlines + soft shadows, plum-black text `#160d18` with plum greys, orange text darkened to `#c24e14`, `.btn-secondary` outlined in dark plum. Overrides live in globals.css (`html.light ...`); the home page uses `.tb-media`, `.tb-thumb`, `.tb-row`, `.tb-tile`, `.tb-discord` so both themes are styled there, not with hard-coded hex in TSX. Logos come from `ThemeLogo` (`src/components/brand/ThemeLogo.tsx`): white-outline versions in dark mode, black-outline in light. Never call the community a "pack" or "squad" in site copy.
- Layout: normal website sizing. Content width `max-w-7xl mx-auto px-5 sm:px-8`; no full-screen sections; root font-size only grows on 2800px+ screens (Kiernen is on 1440p and hated the old 125% zoom). Shared utilities in globals.css: `.btn-primary`, `.btn-secondary`, `.card-lift`, `.section-band`, `.hero-spotlight`, `.auth-panel`. `.glass` panels are rounded (1rem) by default. Keep glows subtle, not gimmicky.
- Accounts: Firebase Auth for everyone. `/account` (`src/pages/Account.tsx`) shows orders (links to the Shopify customer account; a signed-in buyer's email is passed to the Shopify cart) and support tickets (tickets carry `uid` when sent signed in; also matched by email and by IDs saved in this browser). `useAuth().isAdmin` = super admin email or any `adminRoles` permission. `/admin` is gated: only signed-in admins get past the "Admins only" card. Ticket IDs are `TB-` + 16 random chars; the rules only allow fetching a ticket by ID when the ID is that long, so old short IDs are visible only to their owner (uid / verified email) and admins.
- Account page (`/account`): collapsible left sidebar (state in localStorage `tb-account-sidebar`; a scrolling tab row on phones), one section at a time by hash: `#general` (photo + username), `#security` (email via `verifyBeforeUpdateEmail` + password, both need the current password; Google-only accounts get a note), `#orders`, `#tickets`, `#preferences` (theme, "Reduce effects" = permanent perf-mode, "Hide seasonal effects" = hide snow for this visitor; `src/lib/prefs.ts`, localStorage), `#help`. Cards live in `src/pages/account/ProfileSettings.tsx`. Photos: `PhotoCropper.tsx` (drag + zoom) saves a 256px JPEG data URL to Firestore `userProfiles/{uid}` (not Storage, so `firestore.rules` covers it); `""` means the user removed their photo. `useAuth().photo` / `displayName` give what to show everywhere; `setLocalPhoto` updates it instantly after saving.
- Admin panel (`/admin`, `AdminDashboard` in `src/pages/Admin.tsx`) uses the same sidebar layout as the account page: tabs grouped Discord / Support / Insights / Site in `TAB_ITEMS` (each has `group` + `blurb`), panels in `TAB_PANELS`, collapse state in localStorage `tb-admin-sidebar`, deep links via `/admin#<tab-id>`. Adding a tab = an entry in `TAB_ITEMS`, `TAB_PANELS` and `TAB_ICON`.
- Analytics (rebuilt Dec 2026; before that `src/lib/analytics.ts` was never imported, so nothing was tracked): `initAnalytics()` in main.tsx, `trackPageView` from App on every route change, `track(type, {label,item,value})` for custom events. Events go to Firestore `analytics` (one doc each; fields must be in the allow-list in firestore.rules). Auto: page_view, time_on_page (visible seconds), click (`data-track="label"`), outbound links, js_error. Custom: sign_up/sign_in (AuthContext), merch_view/add_to_cart (MerchProduct), checkout_start (CartContext), order_track, ticket_submit, ticket_reply, review_submit; giveaway buttons use `data-track="giveaway:<id>"`. Visitor ID in localStorage `tb_vid`, session in `tb_session` (30 min idle), country from Cloudflare `/cdn-cgi/trace`. Skipped: bots/headless (`navigator.webdriver`), /admin, /overlay, /rec, opted-out browsers (`tb-analytics-optout`, defaulted on the first time an admin opens /admin, toggle in the Analytics tab). On localhost events are only logged to `window.__tbEvents`. Dashboard: `src/pages/admin/AnalyticsTab.tsx` + `src/lib/analyticsData.ts`, which summarises each finished UTC day once into `analyticsDaily/{YYYY-MM-DD}` (bump `SUMMARY_VERSION` if the summary shape changes) and reads only today's raw events. Real orders/revenue live in Shopify, not here.
- Store (Shopify): Admin → Store (`src/pages/admin/StoreTab.tsx`, perm key `merch`) talks to the bot's `discord-bot/shop.js` (`/api/shop/*` on the recorder HTTP server), which holds the Shopify admin credentials: a Dev Dashboard app's client ID/secret entered in the tab's Connect form (stored in `/data/shop.json` on the Fly volume, exchanged for a 24h token via the client credentials grant; env `SHOPIFY_SHOP`/`SHOPIFY_CLIENT_ID`/`SHOPIFY_CLIENT_SECRET` override). Store: `bxgfwb-4s.myshopify.com`. "On website" = published to the Headless storefront's publication (picked in Store → Setup). Drops: scheduling unpublishes the product and the bot's 15s ticker publishes + activates it at `releaseAt`. Public bits (store domain, Headless public Storefront token, banner, drops) are mirrored to Firestore `siteSettings/shop` as one JSON string field `json`; the site reads it via `src/lib/shopConfig.ts` (`useShopPublic`, `shopReady`), so `shopify.ts` has no hard-coded config. Drop teasers (blurred photo + countdown): `src/components/merch/DropTeaser.tsx`, used on /merch, /merch/:handle and the home merch row. Sale prices = compare-at prices (shown crossed out); discount codes/automatic discounts apply at Shopify checkout.
- Giveaways: Admin -> Giveaways (`src/pages/admin/GiveawaysTab.tsx`, perm key `giveaways`) edits the list in Firestore `siteSettings/giveaways` (one JSON string field `json`; super admin or admins with the giveaways perm may write, see firestore.rules). `/giveaways` reads it live via `useGiveaways` (`src/lib/giveaways.ts`); `SITE_CONFIG.giveaways` is only the fallback until the first save. Images: a path under public/, a URL, or an upload shrunk to a 720px JPEG data URL (whole doc capped ~900 KB). End & pick winner can draw a random name from a pasted entrant list (crypto random).
- Account deletion: Account → Security → Delete account (`DeleteAccountCard`, `FirebaseDB.deleteAccount`): re-auth (password or Google popup), deletes `userProfiles` + Clout Clicker docs, then the Firebase user. Tickets are kept.
- Brand assets in `public/assets/logos/`: `wordmark.png` (TRUEBEAST), `tb.png` (TB badge, also favicon/apple-touch icon)
- `src/contexts/AuthContext.tsx` — Firebase Auth context (login/logout)
- `src/lib/firebase.ts` — all Firebase/Firestore logic
- Admin login: `kiernenyt@gmail.com` in Firebase Auth
- Link previews: every page gets one automatically. `scripts/og-routes.mjs` lists them: every fixed route in `src/App.tsx` (skipping admin, overlay, rec) plus every merch product and upcoming drop (read from Shopify at build time). The `og-pages` plugin in `vite.config.ts` writes `dist/<route>/index.html` with each page's og: tags, and `scripts/og-screenshots.mjs` (run by `.github/workflows/static.yml` on every deploy and daily at 06:00 UTC) screenshots each page into `dist/og/<slug>.jpg`; pages without an override take the title/description the rendered page sets. `og-pages.json` is overrides only (title, description, slug, fixed `image`). Routes with `:params` (puzzle rooms, meet events, card profiles) aren't prebuilt; `/meet/*` has its own Cloudflare worker (`cloudflare-worker/meet-preview`).
- Site settings (Admin → Site Settings, super admin only): `src/lib/siteSettings.ts` (`useSiteSettings`, Firestore `siteSettings/public`). Snow = `src/components/effects/SnowLayer.tsx`, rendered by PageLayout; it settles on `main h1, h2, img, .glass` and anything with `data-snow`. Holiday toggles (grouped by holiday in the tab): `fireworks`, `hearts`, `bats` (`src/components/effects/HolidayEffects.tsx`) and `newYearCountdown` (`NewYearCountdown.tsx`: strip under the nav Dec 1 to Jan 1, Happy New Year + fireworks finale at midnight; preview with `?nyTest=15`). Visitors can hide all effects for themselves (Account → Preferences, `hideSnow` pref). Adding a toggle = a key in `SiteSettings` + an entry in `SiteSettingsTab` GROUPS + render it in PageLayout.
- **Jigsaw puzzles** (`/games/puzzles`, tanggle-style multiplayer): server is `discord-bot/puzzles.js` on the bot's :8080 server (HTTP `/api/puzzles*`, `/api/puzzle-groups*`, WebSocket `/api/puzzle-ws`; data on the Fly volume `/data/puzzles`, no Firestore). Client: `src/puzzle/` (`engine.ts` = canvas renderer + input + networking, `geometry.ts` = piece shapes from the room seed, `settings.ts` = per-browser settings/profile in localStorage, `cursors.ts`, `sound.ts` synthesised, `api.ts`). Pages in `src/pages/games/puzzles/` (Lobby with public lobbies, Create with gallery/upload/crop (gallery photos are picsum ids hand-sorted into categories in `src/puzzle/gallery.ts`), Room with a header card + right-side dock whose flyouts hold sort/find tools, players, invite+OBS and table colour, plus chat, preview and a sidebar settings modal, Groups). The room is styled in our own Stream Glow look via `ui.tsx` (`.tb-glass`, `.tb-display`, `.tb-dock-btn` in `RANGE_CSS`), not Tanggle's: keep labels and layout our own when adding features. Sounds: one sound per action, never layered, all synthesised in `sound.ts` from small recipes (`SynthParams`: wood/pop/click/bubble/chime/horn + pitch/length/brightness/body/volume). `DEFAULT_SOUNDS` = everyone's defaults; `/games/puzzles/sounds` (`SoundPicker.tsx`) has presets + tuning sliders saved per browser (localStorage `tb-puzzle-sounds-v2`), and "Copy my picks" gives JSON to paste into `DEFAULT_SOUNDS`. Kiernen rejected sample packs (Kenney, OpenGameArt, Mixkit). Never copy or analyse Tanggle's sounds: their terms forbid scraping, extracting and replicating. Accounts: Create shows a "free account vs guest" choice to signed-out visitors (`AccountPrompt.tsx`, guest choice remembered per tab in sessionStorage `tb-puzzle-guest-ok`); every account gets 1 special cursor unlock of its choice (server `/api/puzzle-unlock`, stored in `/data/puzzles/unlocks.json`, admins get all). Signed-in players who haven't picked see a "Pick your free cursor" banner on Create and in the room. Pocket: 5 pieces, 20 for subscribers (`pocketMax` / `isSubscriber` placeholder in puzzles.js, sent as `you.pocketMax`), drawn as a stack top-right of the cursor showing the latest piece + a count badge. Subscription plans: `TODO.md`. Expiry (`expire()` in puzzles.js, empty rooms only): never started 1 hour, under 10% done 3 days, finished 7 days, otherwise 30 days idle. Tidy mixes edge pieces in with the rest (only "Sort by colour & edges" groups them). Sorting and shuffling run `spreadNeighbours` so true neighbours never land next to each other. OBS overlay: `src/pages/overlay/PuzzleOverlay.tsx` (`?k=<obsKey>&view=board|preview|progress|chat|players`, joins as a spectator). Stream link (the Share panel's "Every puzzle" default when signed in): `/overlay/puzzle/live?s=<streamKey>&…` polls `/api/puzzle-stream?k=` every 4s and switches to the last puzzle that account joined as a player (`streams.json` on the server). Owner key per room is stored in localStorage `tb-puzzle-keys`; signed-in owners, group mods and the super admin can also moderate.
- Pages are lazy-loaded with `lazyPage()` (`src/lib/lazyPage.ts`), not `React.lazy`: if a page's code file fails to load (a tab left open across a deploy asks for old file names) it reloads once instead of showing a blank page. `main.tsx` does the same on `vite:preloadError`. Use `lazyPage` for any new route.
- SPA routing on GitHub Pages: `public/404.html` encodes path as `?p=`, `index.html` restores it via `history.replaceState`

## Bot architecture

### Single-file structure
`index.js` is one large file (~12k+ lines). All state lives in in-memory Maps at the top. The bot saves to Firestore every 60 seconds and on graceful shutdown (SIGTERM, 30s kill timeout).

### Firestore access
No Firebase SDK — all reads/writes are raw REST API calls (`fetch`). The helpers are `firestoreGet`, `firestoreSet`, and `firestoreSetWithMask`. `firebase-auth.js` (required right after dotenv in index.js and the maintenance scripts) wraps `fetch` and signs every Firestore request in as the bot's Firebase Auth account (`BOT_FIREBASE_EMAIL` / `BOT_FIREBASE_PASSWORD` Fly secrets). Security rules live in `firestore.rules` at the repo root (paste into Firebase console → Firestore → Rules to publish; they are not deployed automatically). The bot account (`kiernenyt+beastbot@gmail.com`, matched in the rules by its uid) has `match /{document=**}` access; bot-owned collections are bot/admin only. A new collection the site reads or writes needs a rule added there. Pond frog docs live at `botConfig/pond_<userId>` (tagged `kind: 'pondFrog'`).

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

## Announcements

Admin → Announcements (`AnnouncementsV2Tab` in Admin.tsx, perm key `announcementsV2`; the old embed tab and `#announcements-v2` were folded into it in Dec 2026). Components v2 editor sent through the Cloudflare worker (`/discord/send`). Templates = only the ones saved by hand (`announcementTemplatesV2`); there are no built-in templates. Drafts are saved to Firestore `announceDrafts` (`kind: 'v2draft'`, state as a JSON string); **Send test to #testing** saves the draft and posts it to `ANNOUNCE_TEST_CHANNEL_ID` with a test line on top and `allowed_mentions: { parse: [] }` (no pings); sending for real deletes the draft (it's in History). The AI draft pipeline (`/announce-draft`, `pollAnnounceDrafts`, approve buttons, announceSchedule) and the "New Post" YouTube auto-fill were removed in Dec 2026; old `ann*` buttons in #testing just reply that the feature is gone.

## Key channel/role IDs (hardcoded in index.js)
- `OWNER_DISCORD_ID` — `392450364340830208` (Kiernen)
- Disboard bot ID — `302050872383242240`
- `MOD_ROLE_ID` — `874315329474555944`
- Voice rank roles — `VOICE_RANK_ROLES` array with 11 tiers (Bronze I → Apex Predator)
