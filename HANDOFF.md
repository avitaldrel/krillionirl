# Finders handoff · December 31, 2026

For the next agent (Astra). Finders is not deployed yet.

## Read first

- [Strategy](docs/STRATEGY.md): skeptical product view, ranked risks, playtest kill criterion.
- [Hosting review](docs/REVIEW.md): ranked defects with fixes and a pre-launch checklist. None of these fixes are implemented.
- [Design directions](docs/design/directions.html): three alternative looks. The agent recommends "The Museum of Whatever". Avi has not chosen one.

## Done in the last session

- Rewrote `public/style.css` as one token system: larger prompt, clock pill, full-width winner reveal, focus rings, 44px targets, reduced motion.
- Improved `public/app.js`: native share for invites, named winners, reconnect notice, kept focus, screen-reader announcements, one-tap rematch.
- Replaced 35 of 104 prompts.
- Verified: 5 unit tests plus solo, two-player and three-player playtests in headless Chrome, with 390px screenshots of home, setup, hunt, vote and result.
- Not verified: native share, reconnect notice, one-tap rematch, tie display, 360px screens, real phone cameras, live Redis, any hosted deployment.

## Next, in order

1. Avi decides: design direction, and approval to install Upstash for Redis (`upstash/upstash-kv`) after confirming its plan and terms.
2. Fix before public hosting: rate limits, longer room codes, slower polling outside hunt and vote, a host-missing fallback on results, retry-safe joins, error logging. See the review for lines.
3. Server gaps found in the UX pass: atomic rematch, joining mid-game, removing disconnected players.
4. Create the Vercel project under `avitaldrels-projects` (CLI is signed in as `avitaldrel`; no projects were listed), deploy a preview, then test remote joins, simultaneous photos, voting and photo removal on real phones and a second network.
5. Run the 3-4 friend playtest in the strategy doc before adding features.
