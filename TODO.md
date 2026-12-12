# To do

## Shopify setup (Kiernen, in Shopify admin)

- Pick a plan and turn off the store password (Online Store → Preferences). Until then checkout lands on the "Opening soon" page.
- Rename the store from "My Store" (Settings → General); it shows on checkout.
- Brand the checkout: logo + colours (Settings → Checkout → Customize).
- Add countries/currencies (Settings → Markets). Today it only sells to Ireland in EUR; the site's currency menu switches to real local prices automatically once markets exist.
- Optional: checkout on our own domain (e.g. shop.truebeast.io, CNAME to shops.myshopify.com in Cloudflare, DNS only).

## Discord drops role (one click)

Store → Drops & banner → Discord drops → "Make #drops" creates the channel, the Drops role and the pinned Notify me post. After that the role shows up in Announcements' Role buttons.

## Link previews for user-made pages (needs `npx wrangler login` once)

Puzzle rooms, puzzle groups, card profiles and brand-new products only get a preview after the next deploy (or not at all for user-made pages). A Cloudflare worker like `cloudflare-worker/meet-preview` would fix it; Cloudflare isn't logged in on Kiernen's PC yet.

## Small, optional

- Announcements: a "new random reactions every time" option on templates (offered, not asked for yet).
- Paste the latest `firestore.rules` into the Firebase console. Only needed so admins other than Kiernen can edit giveaways.

## Giveaways: maybe later

Admin -> Giveaways is built (2026-12-12). Possible extras: announce the winner on Discord from the tab (once an Announcements template exists for it), and collecting entries on the site or with a Discord button instead of Gleam.

## Merch drop announcement template (waiting on Kiernen)

Kiernen will build a "Merch drop" template in Admin → Announcements and say which parts change per item (art, links, text...). Then:
- Each product gets its own art/links stored with the drop (Store tab → Manage)
- `discord-bot/drops-discord.js` `post('release', …)` builds the post from that template instead of the current embed, so the automatic drop post uses it

## Puzzle subscription (pick up 2026-12-12)

Kiernen's idea: a paid subscription on the site that unlocks extras in the jigsaw puzzles.

Perks to consider:
- Bigger pocket. Already wired: `POCKET_FREE = 5` / `POCKET_SUB = 20` and `isSubscriber(user)` in `discord-bot/puzzles.js` (only the super admin counts as a subscriber until this is built)
- GIF / animated puzzles
- All cursors (today: 1 free pick per account, more earned with puzzle points; subscribers could earn points faster or get every cursor)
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
