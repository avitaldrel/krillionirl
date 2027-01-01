# KrillionIRL handoff · January 1, 2027

Read [the plan](docs/PLAN.md) first. It holds the goals, decisions and contract.

## Where things are

- **Live at https://krillionirl.com** since December 31, 2026, on Cloudflare's free plan. The code is on `main`; `next` is where changes are built.
- `www.krillionirl.com` (Worker `krillionirl-www`, in `worker/www/`) and https://krillionirl.vercel.app (`vercel.json`) only forward there, keeping `?join=`.
- **Failures:** https://krillionirl.com/health.
- **Test copy:** Worker `krillionirl-test` with the database `krillionirl-test`. Run large simulated crowds there, never on the live site.
- The repo is public. Never commit an environment file, a player's name or a photo.

- **On `next`, not live yet:** the new look (The drop), Host and Join, recorded music, and room codes like KF3 (number-only codes of rooms already open keep working). See "The theme" in [the design standard](docs/DESIGN.md). Waiting on Avi: "most niche" or "strangest" in the home line (`pitch` in `public/screens.js`), and his yes to release.

## To release

Pushing to `main` releases it. Cloudflare (Workers Builds, connected to this repo only) runs the server tests, then deploys. A failed test stops it. Other branches never go live, so work on `next`.

1. On `next`: `npm test`, `cd worker && npm test`, and `node checks/join.mjs --target worker`.
2. When nobody is playing (`/health` shows rooms opened), merge `next` into `main` and push. A new file in `worker/migrations` has to be applied first, from `worker/`: `npx wrangler d1 migrations apply krillionirl-answers --remote`.
3. `node checks/play.mjs https://krillionirl.com` plays a whole game in real browsers on the live site.

To undo a release: Cloudflare, Workers, krillionirl, Deployments, roll back. Then revert the commit on `main`, or the next push brings it back.

## Avi's standing decisions

- Cloudflare only, at krillionirl.com. Free only: nothing may cost money.
- Joining must not fail, and failures must be counted at `/health`.
- Not kiddish, no orange and black. Prompts are about people, not objects: up to six plain words, not corny, no letters. One set, no location choice. Only most niche wins. No solo.
- Experimental features go behind a switch in Settings.
- Claude does the building. Codex only for a second opinion.

## Not verified

Real iPhones and Androids, the camera and sound on them, in-app browsers, 200 phones on one venue's Wi-Fi, and whether the prompts are funny.
