# Hosted play review

Reviewed 2026-12-31. "Confirmed" means the behavior follows directly from reading or running the code. "Suspected" depends on Vercel or Upstash behavior that has not been tested on a live deployment. All 5 `npm test` tests pass, but they use a fake in-memory database, so the Lua script, REST calls and the HTTP handler are untested.

## High

### 1. No rate limits on a public endpoint (confirmed)
`api/game.mjs:97-117`. The 32-room cap at `server.mjs:18` does nothing when hosted, because `api/game.mjs:48` builds a map with at most one room per request.
- **Storage:** a script creates a solo room, starts it and submits a 480 KB string. About 520 repeats fill the 250 MB free tier for an hour, and other games can no longer save.
- **Quota:** any loop of valid-looking requests spends the monthly command quota.
- **Code guessing:** there are 331,776 four-letter codes, with no attempt limit. Errors distinguish missing rooms (404) from active ones (409 or 403). A script can find an open lobby, join it and see the photos.
- **Smallest fix:** add a Vercel Firewall rate limit per IP on both `/api` and `/api/game`, allowing for several players sharing one Wi-Fi (8 players polling is about 440 requests a minute). Add a stricter per-IP limit on `create` and `join` in the function, and use 6-character codes. Changing the length means updating `server.mjs:33`, `api/game.mjs:41` and any length limit on the join form.

### 2. Polling uses the free quota quickly (confirmed arithmetic)
`public/app.js:480-482` polls every 1.1 seconds while the tab is visible. Each poll is one Redis GET (`api/game.mjs:46`).
- 3,600 / 1.1 = **about 3,270 commands and function calls per player-hour**.
- [Upstash free tier](https://upstash.com/docs/redis/overall/billing): 500K commands a month, or about 150 player-hours. That is roughly 230 ten-minute games with 4 players.
- Lobby, results and final screens poll at full speed, so one forgotten visible tab uses up to 78K commands a day until its room expires.
- Each action adds more: Upstash bills EVAL as one command plus one per `redis.call`, so a submit costs about 5.
- **Smallest fix:** poll every 1.1 s only in `hunt` and `vote`, every 3 s in the lobby and results, and every 10 s at the end. Back off after errors.

### 3. A missing host strands the room (confirmed; README admits it)
`server.mjs:204-206` allows only `players[0]` to start or advance. Nothing records whether a player is still present. Credentials are in `sessionStorage` (`public/app.js:22,327`), so closing the tab loses them permanently.
- **Scenario:** the host closes the tab on the results screen. Everyone else waits until the room expires.
- **Smallest fix:** record `room.revealedAt` when `advance` enters results, let any player use `next` 20 seconds later, and expose that in the snapshot so the button appears. This does not cover a host lost in the lobby. Moving credentials to `localStorage` would also allow rejoining, but two tabs would then share one player.

## Medium

### 4. A lost reply makes a successful action look failed (confirmed by reading)
`api/game.mjs:30,72-82`. If Redis commits but the reply passes the 5-second timeout, the function returns 503.
- **Scenario:** a player's join is saved, but they see an error. Retrying says "That name is taken." The ghost player fills a slot and every round waits out the timer for them.
- **Smallest fix:** have the client send a random `requestId` with `join`, store it on the player, and return that player when the same ID repeats. Submit and vote recover on the next poll.

### 5. Hosted failures leave no trace (confirmed)
`api/game.mjs:108-115` turns every unexpected error into a 503 without logging. Missing environment variables, an exhausted quota and a code bug all look the same.
- **Smallest fix:** `if (!e.status) console.error(e)` in the catch block. Never log the request body, which holds tokens and photos. Also include Upstash's error text in the error thrown at line 33.

### 6. Malformed JSON escapes the error handler (suspected)
`api/game.mjs:99-105` reads `req.body` outside the `try`. Vercel's body parser throws on invalid JSON when `req.body` is read, so the caller would get a platform 500.
- **Smallest fix:** move the check inside the `try` and return 400 for that error.

### 7. Photo traffic can exceed the bandwidth allowance (confirmed arithmetic)
`api/game.mjs:84-90`. Each client downloads the whole gallery through Redis and the function. At the 480 KB cap, 8 players use about 31 MB per round, so roughly 325 such rounds use the 10 GB free allowance. Typical photos should be smaller.
- One maximum gallery response is about 3.84 MB, under Vercel's 4.5 MB limit but with little room. Do not raise the photo cap or player count without changing this.
- **Smallest fix:** lower the cap to about 250 KB and have the client reduce quality until the photo fits.

## Low

- **Late photos are rejected (confirmed).** `server.mjs:104,195,234` judges the deadline when the server handles the request, so a slow upload sent at 2 seconds left is lost. Fix: accept submissions for a 3-second grace period that the displayed timer does not include.
- **Voting can be skipped (confirmed by reading).** `server.mjs:119-123`: if no client polls for 30 seconds after the hunt deadline, such as when every phone is locked, the next poll goes straight to results with no votes. Fix: start the 30 seconds from `now`.
- **Photo contents are not checked (confirmed).** `server.mjs:238-245` checks the data URL prefix and base64 characters, not that it is an image. The strict pattern prevents HTML injection. The effect is a broken picture or stored junk. Fix: check the JPEG, PNG or WebP signature bytes.
- **Source files could be served if the output folder is wrong (suspected).** `vercel.json` does not set `outputDirectory`; the README relies on a dashboard setting. No secrets are in the source files reviewed. Fix: add `"outputDirectory": "public"`.
- **`npm start` does nothing on early Node 24 (suspected).** `server.mjs:424` uses `import.meta.main`, which was added in 24.2. Fix: set `engines` to `>=24.2`.

## Checked and sound

- Importing `server.mjs` starts no listener or timer. The listener is behind `import.meta.main`, and the cleanup timer is created only inside `createServer()`.
- Code collisions on create are safe. The write fails if the room key exists, and the retry picks a new code (`api/game.mjs:6,82`).
- Concurrent joins, submissions and votes use compare-and-set with up to 10 retries. The test exercises real conflicts.
- Player tokens are random UUIDs, and the snapshot returns only the caller's own token.
- Photos expire after 3,700 seconds and are deleted on round change or departure. In an abandoned room they remain for up to about an hour.
- Requests stay under Upstash's 10 MB limit.
- The content security policy allows what the app uses: its own scripts, inline styles and `data:` images.

## Pre-launch checklist

- [ ] Add rate limits, longer codes and slower idle polling (1, 2).
- [ ] Let another player continue when the host disappears (3).
- [ ] Make join safe to retry, add error logging and move the body check (4, 5, 6).
- [ ] Set `outputDirectory`, then confirm `/server.mjs`, `/api/game.mjs`, `/README.md` and `/HANDOFF.md` do not return source on a preview deployment.
- [ ] Connect a dedicated Upstash database near the function's region. Keep preview and production databases separate.
- [ ] On the preview, play full 1, 2 and 4-player games on real phones, including one on cellular.
- [ ] Test an 8-player gallery with photos near the size cap.
- [ ] Confirm photo keys disappear after `next` and that room and photo keys have expirations.
- [ ] Send malformed JSON, a wrong token and an oversized photo, and confirm clean 4xx replies.
- [ ] Set usage alerts on Upstash and Vercel, plus a budget if using pay-as-you-go.
- [ ] Update the README's privacy and limits sections to match the final behavior.
