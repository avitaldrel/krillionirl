# KrillionIRL handoff · January 1, 2027

Read [the plan](docs/PLAN.md) first. It holds the goals, decisions and contract.

## Where things are

- **Live at https://krillionirl.com** since December 31, 2026, on Cloudflare's free plan. The code is on `main`; `next` is where changes are built.
- `www.krillionirl.com` (Worker `krillionirl-www`, in `worker/www/`) and https://krillionirl.vercel.app (`vercel.json`) only forward there, keeping `?join=`.
- **Failures, crashes and phones:** https://krillionirl.com/health.
- **Alert:** GitHub runs `checks/site.mjs` every hour (`.github/workflows/site.yml`) and emails when the site is down, a game can't be played, or people were turned away because the free limit ran out.
- **Google:** Search Console, signed in as the project's owner, property `krillionirl.com`, verified by a TXT record in Cloudflare. Keep that record.
- **Test copy:** https://test.krillionirl.com with its own database. Host there and four pretend players join, send photos and vote (`public/test.js`); real phones can join too. The same copy at https://krillionirl-test.avitaldrel.workers.dev adds nobody, so point the checks at that one. Update it from `worker/` with `npx wrangler deploy -c wrangler.test.jsonc`. Run large simulated crowds and `checks/play.mjs` there, never on the live site: their players and answers would be counted as real. Browsers run by a program are never counted on the live site, but requests sent straight to `/api` by a script still leave answers.
- The repo is public. Never commit an environment file, a player's name or a photo.

- **Released January 1, 2027:** the new look (The drop), Host and Join, "Photograph the strangest thing in this house", recorded music, room codes like KF3, the link preview, the how-to-play page, the site check, mute beside Menu, and crashes and errors counted by kind of phone. The sitemap is submitted to Google. See "The theme" in [the design standard](docs/DESIGN.md).

## To release

Pushing to `main` releases it. Cloudflare (Workers Builds, connected to this repo only) runs the server tests, then deploys. A failed test stops it. Other branches never go live, so work on `next`.

1. On `next`: `npm test` (it includes the Worker's tests) and `node checks/join.mjs --target worker`. Then update the test copy and run `checks/site.mjs` and `checks/play.mjs` on it. There, play.mjs says a host on a short phone can't see every button, only because that address is long enough to wrap.
2. When nobody is playing (`/health` shows rooms opened), merge `next` into `main` and push. A new file in `worker/migrations` has to be applied first, from `worker/`: `npx wrangler d1 migrations apply krillionirl-answers --remote`.
3. `node checks/site.mjs` checks the live site: pages, icons, link preview, sitemap, forwards, and two phones playing. It leaves no trace in the numbers.

To undo a release: Cloudflare, Workers, krillionirl, Deployments, roll back. Then revert the commit on `main`, or the next push brings it back.

## Avi's standing decisions

- Cloudflare only, at krillionirl.com. Free only: nothing may cost money.
- Joining must not fail, and failures must be counted at `/health`.
- Not kiddish, no orange and black. Prompts are about people, not objects: up to six plain words, not corny, no letters. One set, no location choice. Only most niche wins. No solo.
- Experimental features go behind a switch in Settings.
- Claude does the building. Codex only for a second opinion.

## Not verified

Real iPhones and Androids, the camera and sound on them, in-app browsers, 200 phones on one venue's Wi-Fi, and whether the prompts are funny.
