# KrillionIRL handoff · January 1, 2027

Read [the plan](docs/PLAN.md) first. It holds the goals, decisions and contract.

## Where things are

- **Live at https://krillionirl.com** since December 31, 2026, on Cloudflare's free plan. The code is on `main`.
- `www.krillionirl.com` (Worker `krillionirl-www`, in `worker/www/`) and https://krillionirl.vercel.app (`vercel.json`) only forward there, keeping `?join=`.
- **Failures, crashes and phones:** https://krillionirl.com/health.
- **Alert:** GitHub runs `checks/site.mjs` twice an hour (`.github/workflows/site.yml`) and emails when the site is down, a game can't be played, or people were turned away because the free limit ran out.
- **Google:** Search Console, signed in as the project's owner, property `krillionirl.com`, verified by a TXT record in Cloudflare. Keep that record.
- **Test copy:** https://test.krillionirl.com with its own database. Host there and four pretend players join, send photos and vote (`public/test.js`); real phones can join too. The same copy at https://krillionirl-test.avitaldrel.workers.dev adds nobody, so point the checks at that one. Update it from `worker/` with `npx wrangler deploy -c wrangler.test.jsonc`. Run large simulated crowds and `checks/play.mjs` there, never on the live site. Browsers run by a program are never counted there, but requests sent straight to `/api` by a script still leave answers.
- The repo is public. Never commit an environment file, a player's name or a photo.

- **Released January 1, 2027:** the new look (The drop), Host and Join, "Photograph the strangest thing in this house", recorded music, room codes like KF3, the link preview, the how-to-play page, the site check, mute beside Menu, and crashes and errors counted by kind of phone. The sitemap is submitted to Google. See "The theme" in [the design standard](docs/DESIGN.md).
- **Later that day (releases 1 to 9, then Avi's playtest notes):** sharper home page with the name asked after Host or Join, a selfie that opens by itself, solid buttons, a 12-second three-step start that shows taking a picture and voting, a simpler prompt page (black and orange at first, then the living room with the cat and the Grandstander font), 52 shorter prompts after an easy letter to open, a Vote button under each photo, the next round by itself after 12 seconds, every game ending back in the same room, recorded sound effects, rarity settling ties, 3–20 players, search guides built from `guides/content.mjs`, and limits against floods and fake players (numbers in [the plan](docs/PLAN.md)). Avi also posted the game on X, so check `/health` before every release.
- **Open:** room codes still have three characters (1,056 of them) and wrong codes aren't limited, so a stranger can guess a room. Avi decides whether to move to four.

## To release

Pushing to `main` releases it. Cloudflare (Workers Builds, connected to this repo only) runs the server tests, then deploys. A failed test stops it. Other branches never go live. Push yours and GitHub runs every test and a four-phone game on it (`.github/workflows/branch.yml`), and plays in Chrome on emulated Android 11, 13 and 15 and in Safari on a simulated iPhone (`.github/workflows/phones.yml`, `checks/phone.mjs`; its screenshots are attached to the run), so there is no need to run them all here.

1. Wait for GitHub's run on your branch to pass. If joining changed, also run `node checks/join.mjs --target worker`. For bigger changes, update the test copy and run `checks/site.mjs` and `checks/play.mjs` on it. There, play.mjs says a host on a short phone can't see every button, only because that address is long enough to wrap.
2. When nobody is playing (`/health` shows rooms opened), merge the branch into `main` and push. A new file in `worker/migrations` has to be applied first, from `worker/`: `npx wrangler d1 migrations apply krillionirl-answers --remote`.
3. `node checks/site.mjs` checks the live site: pages, icons, link preview, sitemap, forwards, and three phones playing. It leaves no trace in the numbers.

To undo a release: Cloudflare, Workers, krillionirl, Deployments, roll back. Then revert the commit on `main`, or the next push brings it back.

## Avi's standing decisions

- Cloudflare only, at krillionirl.com. Free only: nothing may cost money.
- Joining must not fail, and failures must be counted at `/health`.
- Not kiddish. From the start of a round to sending the photo: the living room with the cat, cream, pale yellow and Grandstander. No orange there: Avi said on January 1, 2027 that it looks AI-made. Prompts are about people, not objects: up to six plain words, not corny, an easy letter first and rare letters afterward. One set, no location choice. Only most niche wins. No solo and no pairs: 3–20 players.
- Experimental features go behind a switch in Settings.
- Claude does the building. Codex only for a second opinion.

## Not verified

Real iPhones and Android phones in hand (both are only tested in emulators), the camera and sound on them, in-app browsers, 200 phones on one venue's Wi-Fi, and whether the prompts are funny.
