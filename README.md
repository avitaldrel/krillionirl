# KrillionIRL

A party game for phones. Get a short prompt, photograph a real object near you, type its name, and let everyone vote. For 3–20 players, in a browser with nothing to install.

Play at https://krillionirl.com

## How a game works

- **Join** by scanning the room's QR code or typing its code, like KF3, at any point in the game. Refreshing or losing signal keeps your place.
- **Most niche wins.** Every vote earns 100 points. It takes three to start, because two could only vote for each other. If people leave and two remain, the game ends there and the most points win.
- **Ties** go to a quick revote, and a tied final to one sudden-death round. If the votes are still level, the rarer object wins (`objects.mjs`).
- **After the last round** the host takes everyone back to the same room, where more friends can join before the next Start.
- **Hosts** choose the rounds and time, can add their own prompts, and can lock the room or remove someone.
- **Big rooms:** past eight players, each phone votes on six photos, dealt so every photo is seen about equally often.

Nothing checks that a photo matches its name. The players do that.

## Run locally

Needs Node.js 24.2 or newer. Run `npm start`, then open http://localhost:3177. Phones on the same Wi-Fi can join, but browsers only open the live camera on a secure page, so they use the phone's own camera app instead.

## How it is built

| Part | Where |
| --- | --- |
| Rules, as one pure function | `rules.mjs`, `prompts.mjs`, `objects.mjs`, `words.mjs` |
| Pages, no framework or build step | `public/` |
| Local host | `server.mjs` |
| Live host on Cloudflare | `worker/`: one Durable Object per room, WebSockets, D1 for totals |
| Joining test | `checks/` |

[The plan](docs/PLAN.md) holds the goals, the decisions and the contract between phone and server.

## Tests

- `npm test` checks the rules.
- `node checks/join.mjs` tries to break joining with lost replies, bad networks and real browsers. Add `--target worker` for the Cloudflare code. It floods servers on purpose, so it only accepts this computer.
- `node checks/site.mjs <address>` checks that the site is up, playable and findable. It checks the live site when given no address, and GitHub runs it every hour.
- `node checks/play.mjs <address>` plays a whole game with four browsers. On the live site it opens a test room, so nothing is counted.
- `node checks/crash.mjs` kills pages and breaks code in real browsers, and checks what `/health` says about it.
- `node checks/failures.mjs <address>` forces each kind of failure and shows what the counter says. Never on the live site.

## Privacy

There are no accounts. Photos are deleted within an hour and rooms within a day of the last move. The game keeps prompts, object names and votes without player names, and daily totals of how many people got in or couldn't. It also counts crashes and errors by kind of phone, such as "Pixel 8, Android 15, Chrome 143", with the screen or the line of code and nothing a player typed. Phones also send anonymous statistics to [PostHog](https://posthog.com) about what gets used, under a random number kept on the phone: never names, photos, object names, room codes or a host's own prompts. `public/stats.js` lists everything that can be sent. They are on for everyone, even when the browser asks not to be tracked, until someone turns them off with the switch in the menu. There is no moderation, and three-number codes can be guessed, so lock the room once everyone is in.

## Credits

- The way phones join and reconnect follows [Elliot Drel's games](https://github.com/ElliotDrel/Elliots-Games) (MIT).
- The look is inspired by Krillion. This project is not affiliated with it and uses none of its art or text.
- Names of real things: [WordNet 3.0](https://wordnet.princeton.edu), Copyright 2006 by Princeton University. Its license is in `words.mjs`.
- QR codes: [uqr](https://github.com/unjs/uqr) (MIT). Font: [Departure Mono](https://departuremono.com) by Helena Zhang, under the OFL license beside it in `public/departure`. Everything people read: Atkinson Hyperlegible Next by the Braille Institute, under the OFL license in `public/atkinson`, and [Grandstander](https://github.com/Etcetera-Type-Co/Grandstander) by Etcetera Type Co, under the OFL license in `public/grandstander`.
- The four example pictures before the first round: [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) by Microsoft, under the MIT license in `public/start`.
- Music: [Make Funk](https://freemusicarchive.org/music/holiznacc0/bassic) and Breath by HoliznaCC0, both CC0, cut to loops.
- Sound effects: mixed by `docs/sound/build.py` from instrument recordings in [VCSL](https://github.com/sgossner/VCSL) and [VSCO 2 CE](https://github.com/sgossner/VSCO-2-CE) by Versilian Studios, and a [camera shutter](https://opengameart.org/content/camerashudder) from OpenGameArt. All CC0.

## Branch checks

[GitHub Actions](https://github.com/avitaldrel/krillionirl/actions/workflows/branch.yml) runs the server and Worker tests and a four-phone Chrome game on code pushes outside main. A newer push cancels the older run on that branch. Results apply only to the tested commit. Cloudflare still handles production from main. Branch checks do not cover database migrations, the deployed Worker or the combined release.

Locally, `node checks/play.mjs` and `node checks/failures.mjs` start a private server from this checkout when no URL is supplied. They require Chrome and playwright-core (set PLAYWRIGHT_DIR to its parent node_modules folder). The play, failures, crash, join and Worker load checks share a single slot on loopback port 47391 across worktrees. A busy slot waits up to 15 minutes and is released when the process exits.
