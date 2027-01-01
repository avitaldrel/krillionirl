# KrillionIRL handoff · December 31, 2026

Read [the plan](docs/PLAN.md) first. It holds the goals, decisions, contract and Later list.

## Where things are

- **Branch `next`** is the new version: Cloudflare, new look, live camera. **Branch `main`** is the old version, still live at https://krillionirl.vercel.app on Vercel and Neon.
- **https://krillionirl.com** is a temporary Cloudflare Worker named `krillionirl` that forwards to the old version and keeps `?join=`. Deploying `worker/` replaces it.
- The repo is public. Never commit an environment file, a player's name or a photo.

## Avi's standing decisions

- Cloudflare only, at krillionirl.com. Free only: nothing may cost money.
- Joining must not fail, and failures must be counted at `/health`. Both are required for launch.
- Not kiddish, no orange and black. Plain prompts of one to five words, never "Ends with". One set of prompts, no location choice.
- PostHog analytics, the exploding timer and a closer look at timeouts come after launch.
- Claude does the building. Codex only for a second opinion.

## Before launch

- [ ] `npm test`, the worker's tests and `node checks/join.mjs --target worker` all pass on the final code.
- [ ] Create the free D1 database, put its id in `worker/wrangler.jsonc`, and apply the migrations.
- [ ] Deploy while nobody is playing. Then check on the real host: a full game, 200 simulated players, a full-size photo inside the free plan's 10 ms limit, and each kind of failure appearing at `/health`.
- [ ] Forward the old Vercel address, keeping `?join=`, then remove `api/`, `db.mjs`, `setup-db.mjs`, `vercel.json`, `hosted.test.mjs` and docs/REVIEW.md, which reviews that host.
- [ ] Merge `next` into `main`.

## Not verified

Real iPhones and Androids, the camera and sound on them, in-app browsers, 200 phones on one venue's Wi-Fi, and whether the prompts are funny.
