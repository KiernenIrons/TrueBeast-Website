# To do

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
