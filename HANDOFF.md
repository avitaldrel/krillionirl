# KrillionIRL handoff · December 31, 2026

Read [the plan](docs/PLAN.md) first. It holds the goals, decisions and contract.

## Where things are

- **Live at https://krillionirl.com** since December 31, 2026, on Cloudflare's free plan. The code is on `main`; `next` is where changes are built.
- `www.krillionirl.com` (Worker `krillionirl-www`, in `worker/www/`) and https://krillionirl.vercel.app (`vercel.json`) only forward there, keeping `?join=`.
- **Failures:** https://krillionirl.com/health.
- **Test copy:** Worker `krillionirl-test` with the database `krillionirl-test`. Run large simulated crowds there, never on the live site.
- The repo is public. Never commit an environment file, a player's name or a photo.

## To release

1. `npm test` and `node checks/join.mjs --target worker`.
2. From `worker/`, on a clean checkout: `npm ci`, `npx wrangler d1 migrations apply krillionirl-answers --remote`, `npx wrangler deploy`. Do it when nobody is playing.
3. `node checks/play.mjs https://krillionirl.com` plays a whole game in real browsers on the live site.

## Avi's standing decisions

- Cloudflare only, at krillionirl.com. Free only: nothing may cost money.
- Joining must not fail, and failures must be counted at `/health`.
- Not kiddish, no orange and black. Prompts are about people, not objects: up to six plain words, not corny, no letters. One set, no location choice. Only most niche wins. No solo.
- Experimental features go behind a switch in Settings.
- Claude does the building. Codex only for a second opinion.

## Not verified

Real iPhones and Androids, the camera and sound on them, in-app browsers, 200 phones on one venue's Wi-Fi, and whether the prompts are funny.
