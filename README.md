# Finders

Get a short prompt, find a real object near you, photograph it and type its name. The most niche object wins. One to eight players, in a browser.

Play at https://avitaldrel-finders.vercel.app

## Who wins

- **Three or more players:** everyone votes for the most niche object. Each vote is 100 points. A round with a single entry scores by rarity instead.
- **One or two players:** the typed name is scored by rarity in `objects.mjs`. Common 10, uncommon 40, rare 70, anything unlisted 100.

"Starts with" and "Ends with" prompts are checked against the typed name. Everything else is judged by the players. Nothing checks that the photo matches the name.

## Run locally

Requires Node.js 24 or newer. Run `npm start`, then open http://localhost:3177. Local games live in memory. Friends on the same Wi-Fi can join with the invite link. Use a trusted network.

## Hosting

Vercel project `finders` serves `public/` and runs `api/game.mjs`. Rooms and photos are in the Neon Postgres database `finders-db` through `db.mjs`, using `DATABASE_URL`. For a new database, run `vercel env pull .env.local`, then `npm run setup-db`. Never commit an environment file. Deploy with `vercel deploy --prod`.

Rooms expire an hour after the last move. Photos are deleted when the round changes and stop being readable after an hour. Expired rows are removed when someone next creates a game. Creating, joining and submitting are limited per address per hour, and at most 150 rooms can be open. There are no accounts and no moderation, so share codes only with friends.

## Checks

`npm test` runs the game rules and the hosted concurrency test with a stand-in database. Martian Mono and DM Sans are bundled under their OFL licenses in `public`.
