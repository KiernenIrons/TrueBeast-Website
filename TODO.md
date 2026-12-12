# To do

## Giveaways managed from the admin panel (added 2026-12-12)

Kiernen wants to run giveaways from the admin panel instead of editing `SITE_CONFIG.giveaways` in `src/config.ts` and redeploying.

- New Admin tab (Site group), its own perm key: add, edit, end and delete giveaways (item, description, image upload, date, status open / upcoming / ended, entry link, winner)
- Move the list from `config.ts` to Firestore (e.g. `siteSettings/giveaways` or a `giveaways` collection, public read, admin write; add the rule to `firestore.rules`); `/giveaways` and the home page read it, with the current config entries as the starting data
- Pick a winner in the panel and announce it (could use an Announcements template)
- Optional: entries collected on the site or through a Discord button instead of Gleam

## Merch drop announcement template (waiting on Kiernen)

Kiernen will build a "Merch drop" template in Admin → Announcements and say which parts change per item (art, links, text...). Then:
- Each product gets its own art/links stored with the drop (Store tab → Manage)
- `discord-bot/drops-discord.js` `post('release', …)` builds the post from that template instead of the current embed, so the automatic drop post uses it

## Puzzle subscription (pick up 2026-12-12)

Kiernen's idea: a paid subscription on the site that unlocks extras in the jigsaw puzzles.

Perks to consider:
- Bigger pocket. Already wired: `POCKET_FREE = 5` / `POCKET_SUB = 20` and `isSubscriber(user)` in `discord-bot/puzzles.js` (only the super admin counts as a subscriber until this is built)
- GIF / animated puzzles
- All cursors (free accounts get 1 unlock today)
- Hard mode (rotated pieces). Free today, so decide whether to move it behind the subscription
- More pieces per puzzle (free cap vs. the 1,500 max)
- More players per puzzle (free cap vs. the 30 max)
- Anything else: more puzzles per hour, longer room lifetime, custom table backgrounds, badges in the roster

Questions to settle first:
- How people pay: Shopify (already used for merch), Stripe, Ko-fi/Patreon, or Twitch/YouTube membership linking
- Price and whether there's a monthly and a yearly plan
- Where the subscriber flag lives (Firestore `userProfiles/{uid}` or the bot's `/data/puzzles`) and how the puzzle server checks it
- What happens to puzzles and cursors when a subscription ends
- Subscribe page + account page section, and how perks are advertised in the puzzle UI
