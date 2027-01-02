# KrillionIRL plan

Source: a live playtest with about seven people on December 31, 2026, plus Avi's notes afterwards. Names and quotes are left out on purpose.

## Long-term goal

**A thousand people in one room, laughing within a minute of scanning the code, with nothing lost, for free.**

We probably miss it at first. Each loop must move at least one number below and make none worse.

| Measure | Now | Next | Goal |
| --- | --- | --- | --- |
| **People who scan and get in, out of 1,000 tries on bad Wi-Fi** | 1,095 of 1,095 on the local Cloudflare simulator, 67 of 67 in browsers, 200 of 200 on real Cloudflare | 1,000 on the real host | 1,000, every release |
| Scan to lobby on slow 4G, slowest of 6 | 3.4 s | 4 s | 2 s |
| Players in one room, simulated, zero lost moves | 300 on real Cloudflare | 500 | 1,000 |
| Time from someone acting to other phones showing it | 0.3 s calm, 0.4 s busy (2 s 95th), 300 players | under 1 s for 95 in 100 | under 0.3 s |
| Taps from scan to playing, first visit | 1 name + 1 tap | same | same |
| Taps from prompt to photo sent | 4 + system camera | 2 + a name | 2 + a name |
| 200-player games a month inside the plan's limits | ~300 (43 requests a player, 11 a day, free plan) | 300 | 1,000 |
| Design review score out of 10, two independent reviewers | not scored | 8 | 9 |
| Playtest feedback items closed | see below | all P1 | all |

## What players told us

Done before this plan: join mid-game, rejoin, QR code, short room code, leave button, seat saved on the phone, crowd voting, lock and remove.

| # | Feedback | Decision |
| --- | --- | --- |
| 1 | Host swapped the prompt by accident and wrecked everyone's answer | Confirm first: it restarts the clock for everyone |
| 2 | Move to voting as soon as everyone is in | Wait for everyone present when the hunt starts, even if their phone locks |
| 3 | Edit or retake after submitting | Edit button until time is up, photo or text |
| 4 | Ties need a tiebreaker, "just revote for those two" | Automatic revote between the tied photos. A tied final gets one sudden-death round. Votes that stay level go to the rarer object, and only equally rare ones share the win |
| 5 | Results and leaderboard flash past | Host starts the next round. Leaderboard is its own clear moment |
| 6 | Host logs out, game should pass on | Host is the first active player. They get it back when they return |
| 7 | More time to vote | 45 s, 60 s in a crowd |
| 8 | Choose the round length | 60, 90, 120 or 180 s, visible rather than hidden |
| 9 | Sound effects, music, warnings as time runs out | Synthesized cues, two recorded songs on the host's phone, mute button, last-10-seconds ticks |
| 10 | People play for laughs, so alternate "most niche" with funniest and weirdest | Built, then dropped on January 1, 2027: only most niche, to keep it simple. See [the design standard](DESIGN.md) |
| 11 | Voting screen should show the prompt, not ask "which is most niche" at the same size | Prompt is the biggest thing. Judge is a small tag |
| 12 | Fewer letter prompts | An easy letter first, about one in ten later |
| 13 | Remove "leave things where they are" | Removed from the hunt screen |
| 14 | How to play should be much easier. Bigger type in places | Three steps, shown not told |
| 15 | Show the winner and who made what, bigger | Winner fills the screen with name and photo |
| 16 | Profile pictures | Optional selfie or a colored creature |
| 17 | Record answers in a database | Prompt, object and votes. Never names or photos |
| 18 | Camera should be far more prominent, upload can be small in a corner | Built-in live camera with a big shutter. Upload is a small corner button |
| 19 | Orange on black looks AI-made. Use Krillion as inspiration | First a deep-sea theme, and since January 1, 2027 The drop, see [the design standard](DESIGN.md). Inspired by Krillion, never copying its logo, art or text |
| 20 | Save things locally | Save a photo or the round's winner to the phone |
| 21 | Code stays in the corner of everyone's screen | Code back in the header, tap for the QR |
| 22 | Must handle hundreds of players | Live rooms on Cloudflare Durable Objects, see below |
| 23 | Drop the store, home and school choice | One set of prompts that works nearly anywhere. The host can add their own, see below |

Considered and left out: changing a vote (rejected in the playtest), Jackbox-style quotes (Avi was unsure), hidden-role modes (a different game).

## One set of prompts

Nobody is asked where they are. Avi, January 1, 2027: prompts can be hypothetical, because people play in stores and in strangers' houses. So anyone can answer by looking around ("Most likely to be haunted"), and there are no backstories ("Has outlived a relationship"). Separate sets for a house, Walmart, a mall and a school were drafted and dropped: the funny ones work anywhere. The first prompt is an easy letter prompt; about one in ten later prompts is a letter prompt. `public/stats.js` keeps a copy of the list, and a test fails when the two differ.

A host who wants something else opens "Add your own prompts" on the create screen, closed by default, and types one per line. Theirs are used first, in random order, then the normal set takes over.

## Joining never fails

This is the top priority. The only reasons a person may be refused are: no such code, the host locked the room, or the room is full. Each says what to do next. Everything else is ours to absorb.

The room protocol is copied from [Elliot Drel's games](https://github.com/ElliotDrel/Elliots-Games) (MIT), mainly `games/impostor-online/{client,useRoom,server}.ts`:

1. **The phone makes its own seat.** `key` (a UUID) is created and saved for that code before the first request. Every retry sends the same one, so a lost reply never loses or doubles a player. `create` works the same way: the same `key` returns the same room.
2. **Requests are safe to repeat.** `create`, `join`, `submit`, `vote`, `next` and `leave` retry up to three times on no connection, 409 and 5xx. Each move carries `order`, a number that only grows on that phone. The server answers an already-handled `order` with the current snapshot, never an error.
3. **Only a clear answer ends the wait.** A 404 for this code ends it. A dropped connection, a 5xx or a 429 shows "Reconnecting" and keeps trying, and never throws away the seat. After 30 seconds without any answer while the page is open, the phone goes to the home screen with a button back to the room. The seat is kept.
4. **Snapshots carry `version`.** It grows with every change. Phones ignore anything older than what they show.
5. **Live updates are a bonus.** If the socket is blocked, polling every 5 s, and every second once a clock runs out, plays the whole game. Phones refresh on `visibilitychange`, `pageshow` and `online`.
6. **A taken name is not an error.** The second Sam becomes "Sam 2".
7. **A shared Wi-Fi is normal.** One address may take 500 new seats a minute in one room, twice any venue's crowd. Past that, phones get a 429 and try again by themselves. Coming back to a seat never counts. Wrong codes are not limited yet.
8. **Old and odd browsers work.** No hard dependency on `crypto.randomUUID`, `AbortSignal.timeout`, storage, WebSockets, or a secure page. In-app browsers that open from a QR scan count as normal phones.
9. **Rooms last 24 hours** after the last move, so a code still works after dinner. Photos still go after one hour.

Why not Supabase as Elliot's games use: the free plan allows [200 connections and 100 messages a second](https://supabase.com/docs/guides/realtime/limits). One change in a 200-player room is 200 messages. His design moves to Durable Objects unchanged.

## Counting failures

Required for launch. Avi must be able to see how many people could not get in, and why, without asking them.

- **One person trying to get in is one attempt.** It ends as `in`, `refused` (wrong code, locked, full) or `failed` (no connection, timed out, server error, free limit reached, or they gave up while it said "Reconnecting"). Getting in after retries counts as `in`, and also as `bumpy`.
- **"Didn’t download" means the page opened from an invitation and stayed on "Loading" at least once.** A slow home page is not somebody who could not join. On January 1, 2027 one Android phone was counted that way, though it never pressed Host or Join. A stuck page reloads itself, but only once it can be reached again, because Safari would otherwise swap it for its own error page and stay there. After seven tries (about 45 seconds) the page stops, keeps the invitation, offers Try again, and reports the failure itself (`public/boot.js`), so a phone that never loads the game is counted too. If that person gets in later, the same count becomes `in`.
- **Also counted:** rooms that could not be created, photos that never sent, a camera that would not open, and live updates that never connected.
- **A failure is counted even when nothing can be reached.** The phone keeps it and sends it when it next connects, each with its own id so a resend never counts twice.
- **Stored as daily totals** by kind, reason and phone type (iPhone, Android, other; Safari, Chrome, in-app, other). Never a name, code, address, photo or typed text.
- **Shown at `/health`**, readable on a phone: today and the last 7 days, the share of people who got in, and failures by reason. Nothing there is personal. It is not linked from the game.
- **Crashes** (`public/crash.js`, `worker/crash.mjs`): the share of players whose page closed by itself, the screen it was on, errors in our code by file and line, and all of it by phone model, system and browser, for today and 30 days. A crash is only noticed when that phone opens the game again. iPhones never say which model they are, so they are told apart by screen size. Only values that match a fixed shape are kept, because the page is public.
- **Tests never count:** rooms opened with `?test`, anybody who joins one, and on the live site every browser run by a program (`navigator.webdriver`). On the test copy those do count, so counting can be tested.
- Counting never slows, blocks or breaks the game, and never uses more than about one request a player.

## Architecture

`server.mjs` keeps the rules as one pure function, `play(rooms, data)`. Hosts are thin:

- **Home: Cloudflare, at https://krillionirl.com.** Avi's decision, December 31, 2026. Everything moves there: pages, rooms, photos and recorded answers. One Durable Object per room, WebSockets that push each change, photos in the object's own storage, answers in D1. One room lives in one place, so there is nothing to race. The free plan allows 100,000 requests a day and does not charge for outgoing messages; the paid plan is $5 a month ([pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)).
- **Why not something else** (checked December 31, 2026 against each provider's own pages):
  - Supabase: works, but costs more and does less here. The $25 plan allows [2,500 messages a second](https://supabase.com/docs/guides/realtime/limits), enough for big rooms, yet it only announces that something changed, so every phone must then ask a separate server. The free plan stops at 200 connections and 100 messages a second, and [pauses after a quiet week](https://supabase.com/pricing). It becomes the better choice if the game ever needs accounts, friends or long-term stats, and can be added beside the rooms then.
  - Firebase: 100 connections free, then $1 per GB. Ably: 500 monthly users free and no place for photos or rules. Convex: 1 GB of traffic free, then $0.132 per GB. Cloudflare charges nothing for traffic.
  - The weak spot: rooms live in one region, and Cloudflare's Durable Objects had several regional error spells of 20 minutes to 5 hours in autumn 2026, mostly in eastern North America. So when a new room can't start nearby, start it in another region. A room already in play can't move.
- **Free only.** Avi's decision, December 31, 2026: nothing here may cost money. A 200-player, three-round game is about 9,000 of the 100,000 free requests a day (43 a player, measured), so about eleven such games a day. Spend requests carefully. The page itself is a static file, which is free and unlimited, so it still opens when the limit is hit and can say so. The free plan also allows only 10 ms of processing per request, so a photo upload must stay well under that.
- **Vercel: only a forward.** Since December 31, 2026, krillionirl.vercel.app sends everyone to krillionirl.com, keeping `?join=` codes (`vercel.json`). Neon is no longer used. The old host's code is in git history before that day.
- **Local:** `npm start` runs the same rules in memory for development.

The client works with both: it polls, and stops polling when a live socket is open.

## Contract

Every move is `POST /api` with JSON `{action, code, token, ...}` and returns a snapshot or `{error}` with a 4xx/5xx status. Photos travel as their own files, never inside snapshots.

**Refusals.** 403 is a final no (wrong host, locked, full, removed) and 410 means too late; phones never retry either. 404 is no such room. 409 and 5xx are retried. A removed player's key gets 403 on every action and on the live socket, and their phone keeps that key so a rescan is refused too.

**Other addresses.** `POST /count` takes failure and crash reports, `GET /health` shows the totals, and every `/api` address carries `?room=<code>` so the move goes straight to its room.

### Actions

- `create {name, avatar?, prompts?, rounds? 3|5|8, seconds? 60|90|120|180, solo?, key?}`: a name is enough. Five rounds of 90 seconds unless the host says otherwise
- `options {rounds?, seconds?, prompts?}`: host only, in the lobby or after the last round
- `start`: host only, with three players or more. If people leave or are removed and two remain, the game ends
- `prompts` is an optional list of up to 30 host-written prompts, 3 to 60 characters each, trimmed, blanks and repeats dropped. `location` is gone: ignore it if an old page sends it, and leave it out of snapshots
- `join {name, avatar?, key}`: a `key` already seated gets its snapshot back, whatever the phase, even when the room is locked. Sending a new `avatar` with a seated `key` changes the picture
- Every move except `state` and `away` may carry `order` (see Joining)
- `state {}`: also marks the player as present
- `away {}`: the page was closed or hidden. Sent with `navigator.sendBeacon` (so the body may arrive as `text/plain`)
- `skip`, `lock {locked}`, `remove {target}`: host only. Nobody can remove the player who opened the room, marked `creator` in `players[]`
- `submit {photo?, object, huntId}`: again during the same hunt replaces the first. Without `photo`, only the text changes. `object` may be empty when the clock ran out, and shows as "No name given"; an empty name never replaces a good one
- `vote {target}`, `next {from: phase+round}`, `leave`. From `end`, `next` goes to `lobby` with the same code and players and every score at 0, and the host sends `start` for another game

`avatar` is a JPEG/PNG/WebP data URL up to 30,000 characters, or `creature:<0-11>`.

### Snapshot

All of today's fields except `entries[].photo`, plus or changed:

- `version`: whole number that grows with every change
- `phase`: `lobby | hunt | vote | results | end`
- `points` and `score`: 100 per actual vote, including revotes. The only photo of a round gets 100 without a vote. Winning by rarity adds nothing
- `tiebreak`: true in `vote` when this is a revote between tied photos, or in `hunt` when this is the sudden-death round
- `canVote`, `canHunt`: false for tied players in a revote, and for everyone not tied in sudden death
- `host`: id of the current host. `players[].away`: boolean
- `players[].avatar`: `/p/<id>`, `creature:<n>` or null
- `entries[].src`: `/p/<id>`. `entries[].winner`: boolean in results
- `mine`: in `hunt`, the player's own `{object, src}` once submitted, otherwise null
- `entries[].rarer`: true for a winner picked by rarity, because the votes were level. No extra points without a vote. A real thing on the lists can be rarest, then a typo of one, then an unknown name, then nonsense
- `tied`: player ids competing in a revote or in sudden death, otherwise empty
- `hunters`, `voters`: how many people this round is waiting for. `players[].left`: true for someone who left
- `players[].place`: in `results` and `end`, their place in the standings
- `champions`: player ids, in `end`. The winner of sudden death, otherwise the most points, and empty when nobody scored. A champion is first in the standings, also over a rival with as many points
- `remaining`: seconds left in `hunt` and `vote`, and in `results` until the next round starts by itself (5.5 for the reveal, then 12). Only the host may send `next` sooner. It waits while every phone is away
- `voteSeconds`: length of the current vote, 20 in a revote
- `live`: true when the host offers `GET /live?code=&token=` as a WebSocket that pushes whole snapshots

`GET /p/<id>` returns image bytes with a `Cache-Control` of at most ten minutes for that phone. Cloudflare keeps a copy for one minute, so a removed photo's address stops working within that. Ids are random UUIDs. A replaced photo gets a new id.

### Rules for presence

A player is away after an `away` action older than 30 s (120 s in the lobby, where a host often leaves the page to send the invite), or 120 s without any request. Any other action makes them present. The hunt waits for players present at its start until they submit, leave, are removed, or time expires. Somebody who was away then is waited for only while they are back. Away players do not count toward "everyone voted", and are skipped for host. Opening the phone's own camera hides the page, so the client must not send `away` while a photo is being chosen.

## Added before launch

Avi first called these later ideas, then asked for them now. Sound and anonymous stats are switches in the menu. Vibration and the Settings screen were cut in the redesign.

- [x] Switches for sound and anonymous stats.
- [x] Half-written names always count, including when editing something already sent.
- [x] Deep analytics with PostHog (project 861216, free plan, IP addresses discarded, sent only from krillionirl.com): where people drop off between scan and first photo, join failures by phone and browser, time per round, which prompts get skipped or win big, how many rooms play again. Send no photos, names, object text or room codes, turn off session recording and autocapture, and update the privacy note first.
- [x] Exploding timer: the clock visibly blows up at zero, with sound and a buzz.
- [x] Requests that time out: show the player what is happening and count how often it happens. This is on top of the retry rules and the failure counter.

## How we work

1. Build in parallel with strict file ownership, so agents never edit the same file.
2. Integrate and run unit tests, real-browser games and a crowd simulation.
3. Opus agents do the building. Astra is used sparingly, as a second pair of eyes. Two independent reviewers, one Opus and one Astra, score it and list the worst problems.
4. Fix the worst, measure again, record the numbers in the log. Repeat until a loop stops paying.
5. Deploy only when no game is running.

## Log

| Loop | Result |
| --- | --- |
| 0 | 200 simulated players, no errors. Small games replayed in real browsers |
| 1 | New game on real Cloudflare, free plan: 200 players, 0 errors, 0 lost moves, joins 97 ms median and 323 ms 95th, photos 1.0 s median, votes 126 ms. Three audits of every request found and fixed ties that could not be voted on, lost drafts, unnamed photos being dropped, hidden form errors and removed players getting back in |
| 2 | Live at krillionirl.com. A whole four-phone game passes on the live site, with two people still typing at zero, one losing signal and one removed. 1,093 joining tries on the simulator, nobody lost. Seven kinds of failure forced on the test copy, all seven counted. 300 players on the test copy: 0 errors, 0 lost moves, joins 95 ms median |
| 3 | The redesign and the new prompts are live, released by Cloudflare from a push to `main`. The test site caught the lobby options failing on Cloudflare only, fixed before release. 63 tests, 1,031 joining tries and 67 browser journeys with nobody lost, and a whole four-phone game on the live site |
| 4 | Design rounds 3 to 5 are live (docs/DESIGN.md). Anonymous stats seen arriving in PostHog. A lost stylesheet is fetched again without touching a half-typed name. A round nobody votes in has no winner |
