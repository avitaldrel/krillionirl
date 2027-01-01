# KrillionIRL handoff · December 31, 2026

## Current state

- Formerly Finders. Live at https://krillionirl.vercel.app (Vercel project `krillionirl`, Neon free plan database `finders-db`).
- `krillionirl.avitaldrel.com` is attached to the project but needs a DNS record in Cloudflare: type A, name `krillionirl`, value `76.76.21.21`, DNS only. Avi needs to sign in to Cloudflare first.
- Avi rejected the cartoon look and whimsical prompts as kiddish. The design is now a dark, minimal, Krillion-based look. Prompts are plain constraints of one to five words. Keep both that way. He also dislikes "Ends with" letter prompts; only "Starts with" remains.
- December 31 event: about 200 people on one Wi-Fi hit the old limit of 80 joins per address per hour. Limits are now 600 creates, 3,000 joins and 9,000 submits.
- Three-number codes, QR codes, mid-game joining, rooms of up to 250, host lock and remove, and rules in the lobby were added the same night. See [README](README.md#big-rooms).
- Open pages reload themselves between rounds after a deploy, and games survive deploys. Keep the room format backward compatible.
- Rules: photo plus typed name, most niche object wins. See [README](README.md#who-wins).

## Verified

- 9 unit tests. Full solo, two-player and three-player games in headless Chrome, both locally and against the live site with the real database.

## Not verified

- Real phone cameras, the native share sheet, Safari and Firefox.
- 200 real phones on one venue Wi-Fi. Only 200 simulated players on one connection were tried.
- Whether the prompts are fun. Run the 3-4 friend playtest in [STRATEGY](docs/STRATEGY.md) before adding features.

## Known gaps

- With one or two players, an unknown or made-up name scores 100. Consider a challenge button, or counting real answers so rarity reflects what people actually pick.
- Players who close the tab stay in the room until it expires. Only the host can start from the lobby, so a host who never returns strands it.
- No Report button: the host of a crowd sees only some photos before the results.
- Hosting is on free plans. The first limit is Vercel's 10 GB a month of function traffic. Serving photos from cached URLs is the next step if big games become regular.
- [REVIEW](docs/REVIEW.md) and [design directions](docs/design/directions.html) predate this version. Review items 1, 3, 4 (joins), 5 and 6 are fixed, and polling (2) is much slower.
