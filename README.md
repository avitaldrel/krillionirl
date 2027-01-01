# KrillionIRL

Get a short prompt, find a real object near you, photograph it and type its name. The most niche object wins. One to 250 players, in a browser. Scan the room's QR code or type its three numbers, at any point in the game.

Play at https://krillionirl.vercel.app

## Who wins

- **Three or more players:** everyone votes for the most niche object. Each vote is 100 points. A round with a single entry scores by rarity instead.
- **One or two players:** the typed name is scored by rarity in `objects.mjs`. Common 10, uncommon 40, rare 70, anything unlisted 100.

"Starts with" prompts are checked against the typed name. Everything else is judged by the players. Nothing checks that the photo matches the name.

## Big rooms

Past eight players a room becomes a crowd (`crowd` in `server.mjs`). Each phone votes on its own six photos, dealt so every photo is seen about equally often. Results show the top four plus your own. Voting lasts 45 seconds instead of 30, photos are smaller, and the host moves the game along (anyone can after 30 seconds on the round results).

Every host can lock the room and remove players, including by opening their photo.

## Run locally

Requires Node.js 24 or newer. Run `npm start`, then open http://localhost:3177. Local games live in memory. Friends on the same Wi-Fi can join with the invite link. Use a trusted network.

## Hosting

Vercel project `krillionirl` serves `public/` and runs `api/game.mjs`. Rooms and photos are in the Neon Postgres database `finders-db` through `db.mjs`, using `DATABASE_URL`. For a new database, run `vercel env pull .env.local`, then `npm run setup-db`. Never commit an environment file. Deploy with `vercel deploy --prod`.

Rooms expire an hour after the last move. Photos are deleted when the round changes and stop being readable after an hour. Expired rows are removed when someone next creates a game. Creating, joining and submitting are limited per address per hour. Everyone on one Wi-Fi shares an address, so keep those limits far above a venue's size. At most 600 rooms can be open. There are no accounts and no moderation, and three-number codes can be guessed, so lock a room once everyone is in.

## Checks

`public/qr.js` is [uqr](https://github.com/unjs/uqr) (MIT), bundled because the security policy blocks outside scripts.

`npm test` runs the game rules and the hosted concurrency test with a stand-in database. Martian Mono and DM Sans are bundled under their OFL licenses in `public`.
