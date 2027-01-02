# Design standard

Avi, January 1, 2027: "It's way too much going on and hard to use, so simplify it and rethink everything from first principles, and have fewer decisions to start, and just make it niche." Later the same night: "The rest of the game isn't even horrible. It should default to taking a picture, and if they don't want to they can use an emoji. The home screen needs to be simpler, clearer and less AI slop." So the home screen is rethought, and the other screens are cut down rather than replaced.

## First principles

A group is standing in a room, a little distracted, phones in hand. The fun is people running around and laughing at photos. The phone should be looked at as little as possible. So the game needs five things, and only these:

1. Get everyone in.
2. Show one prompt and a clock.
3. Take a photo and say what it is.
4. Pick the most niche one.
5. Show who won.

Every word, button, line, color and screen must serve one of those or go. The player's photos are the decoration. Nothing else is.

From [Jackbox's own design rules](https://www.builtinchicago.org/articles/jackbox-games-design-party-pack): limit choices, one task at a time, always clear what to do next, as little input as possible. From [Nielsen Norman](https://www.nngroup.com/articles/progressive-disclosure/): show the few things most people need, and put the rest one tap away.

## Decisions

- **One way to win: most niche.** Funny, weird and mix are gone, with every tag and explanation they needed.
- **Starting takes a name.** Nothing else is asked, and it is asked after Host or Join, not on the home screen. Three rounds, 90 seconds. Rounds, time and your own prompts sit behind "Options" in the menu, for the host only.
- **Your picture is a selfie.** It opens by itself right after your name: "Take a selfie to be you". Or Skip, or "Use an emoji", from a few odd ones, never a row of smileys. Nobody waits for it: the seat is taken first, and doing nothing gives you one of those emoji. The cartoon creatures are gone.
- **No solo, no pairs.** 3–20 players, Avi's decision of January 1, 2027. Two could only vote for each other, and scoring them by object names ignored the photo. More than 20 can still join. To try a game alone, host on test.krillionirl.com, which fills the room with pretend players. `/?test` does the same elsewhere.
- **Prompts are about people, not objects.** "You own too many" gets a confession. "Has a hinge" gets a door.
- **A vote earns 100 points.** No metres, no depth, no chart to learn.
- **One menu.** Sound, how to play, leave, and the rest live behind one button in the corner. The header is the room code and that button.
- **The winner reveal is followed by a dedicated, scrollable leaderboard**, and the next round starts by itself after twelve seconds of standings. Everyone reads the same countdown, guests read who the host is, and the host can start sooner. Avi: people get frustrated when it isn't clear who they are waiting for.
- **A Vote button under every photo,** as in the first version. "Tap the most niche" left people not knowing how to vote. Tapping a photo still shows it large.
- **The clock turns bright red** for its last ten seconds; the digits stay opaque for readability.
- **A game ends where it began.** From the winner, "Back to the room" leads to the lobby with its QR code, so friends can come in before the host presses Start. Avi, January 1, 2027.
- **The rules are one sentence** people can read while waiting.

## What makes a screen look machine-made

Collected from [60 signs of AI slop](https://supercharge.design/blog/60-signs-of-ai-slop-in-ui-design) and others. We had several. None may come back:

- Neon accents glowing on a dark navy background, or purple and blue gradients. Cream with a serif is the next cliché, not an escape.
- Wavy dividers, blobs, rulers, ticks and other decoration that carries no information.
- The same rounded corner on everything, and an outline around every element. Use space and size to group things, not boxes.
- Everything in a card. Cards in cards. Three matching tiles with an icon each.
- Pill tags, small labels above headings, dots between facts, arrows on buttons.
- Mascots, clip art and stock icons, and emoji as decoration (a player's own picture is fine), where a word is clearer.
- Two or three buttons of equal weight. A row of choices nobody asked for.
- Several type styles on one screen, or all capitals everywhere.
- Copy that explains what is already obvious, or sounds like an advert.
- Animation that doesn't tell you something changed.

The test: take the logo off. Could this screen belong to any other app? Then it isn't designed yet.

## Human score

Out of 100, scored by someone who didn't build it, from screenshots and by playing. Each round must fix the lowest line first.

| Points | Question | Full marks |
| --- | --- | --- |
| 20 | How many decisions before playing? | Host: Host, a name, then Start. Guest: a name |
| 20 | Is the next tap obvious within two seconds, on every screen? | One main action, nothing competing |
| 15 | Would someone's grandparent finish a round without asking? | Yes, with no instructions |
| 15 | Does it look like a person made it, for this game? | Nothing from the list above, and recognizable with the logo off |
| 10 | How much is there to read? | Under 25 words on any screen before a game, under 15 during one |
| 10 | Can it be used one-handed, quickly, in a bright room, at arm's length? | Main action in thumb reach, 48 px targets, strong contrast |
| 10 | Is it fun? | The reveal makes people look up and react |

Starting point, January 1, 2027: hosting shows 17 things to tap, the picture screen 20, the lobby 92 words. **Score: 46.**

## Rounds

| Round | Score | What changed |
| --- | --- | --- |
| 0 | 46 | Decisions 6, next tap 11, grandparent 7, human-made 5, reading 3, one-handed 8, fun 6 |
| 1 | 78 | Drawings only. Home is one funny find, one sentence and one button. One main action on every screen. Decisions 18, next tap 17, grandparent 11, human-made 12, reading 8, one-handed 8, fun 4. Worst: the reveal is a layout and not a moment, and the host had to take a selfie before friends could scan |
| 2 | 88 | The real screens. The host sees the QR code first, guests go from name to selfie, and the result is the photo alone, then the name, then the scores. Decisions 19, next tap 18, grandparent 13, human-made 13, reading 9, one-handed 9, fun 7. Worst: it hasn't been played by real people yet, so "fun" is a guess |
| 3 | 91 | The reveal has a setup: the prompt, a camera flash, the photo, the name, the scores. Someone who scans sees what the game is before typing a name. Ties of any size show every photo. Decisions 19, next tap 18, grandparent 14, human-made 14, reading 9, one-handed 9, fun 8. Worst: still no real room has played it |
| 4 | 90 | A new reviewer who had never seen the game scored round 3 at 83, and this at 90. The prompt stays on screen while naming, the rabbit's face is in the picture on every phone, the host's first screen fits short iPhones, and every result says why: votes, no votes, or picked by the game. Decisions 18, next tap 18, grandparent 13, human-made 14, reading 10, one-handed 9, fun 8 |
| 5 | 91 | Nobody wins a round without votes, and a host with one friend reads "Two can play. Three can vote." More polish without real players would be guessing. Next comes a real room |

## The theme (January 1, 2027)

Avi: the blue version looks kiddish, the rabbit photo is random, and the music is terrible. Use [krillion.io](https://krillion.io/) as the reference for clean. The rest of the changes are solid, so keep the flow. "There should be a theme… it could be more animated but it should be with a purpose."

Five animated options are in [themes.html](design/themes.html): Descent, Lights out, Darkroom, Permanent collection, The lineup. In each, one idea runs the clock, the vote and the reveal. 

Music: replace the synthesized loops in `public/sound.js` with recorded tracks. Four 30-second samples are in `docs/design/music`, from HoliznaCC0's [Busted Guitar (LOFI EDIT)](https://freemusicarchive.org/music/holiznacc0/busted-guitar-lofi-edit) and [BASSIC](https://freemusicarchive.org/music/holiznacc0/bassic). Each track's page says CC0 and not AI generated.

Avi, later on January 1, 2027, after seeing those: Descent for the home screen only, with his own spin. Voting and the later screens keep their existing layout: all the photos with their names, tap one to see it. No sinking photos. Music samples A and B are out, which leaves C (Make Funk) and D (Breath).

Five home screens built on Descent are in [home.html](design/home.html): What sinks, Flooded living room, Last phone, Anchor, Bathtub. He picked the living room and the anchor.

Round two, in [home-2.html](design/home-2.html). Avi asked for:

- At least one without the ocean, because water is Krillion's thing.
- "Host" and "Join" instead of "Start".
- A line that explains the game and says it can be played anywhere, not only in a house. Ours: "Photograph the strangest thing in this house / store / office."

It shows his two picks and three dry rooms: The drop (IRL crashes through the ceiling into a living room, a store, an office), Lights out, Niche rises.

**Avi picked The drop, and it is built.** IRL crashes through the ceiling, and where it lands is where you could be playing:

- **The line:** "Photograph the strangest thing in this house." Only the place changes, because two changing words were hard to read. Avi compared "most niche" and "strangest" side by side and chose "strangest" for this line. The rest of the game still says most niche, because that is what wins.
- **Nine places,** seven seconds each, except the first (4.75) and second (6), because people leave before a slow second drop: house, store, park, office, mall, school, hotel, airport, museum. The place in the line always matches the picture. To add one, draw `walls` and `live` in `public/scene.js` and add its name to `places`.
- **Host and Join** are equal on purpose, the one exception to one main action per screen. The home screen asks for nothing: Avi took the name field off it, January 1, 2027. Host asks for the name on the next screen, and Join for the code and the name together. A name this phone remembers is already filled in. One "Play" button was considered: a guest who forgot the code would open an empty room without noticing.
- **Going into a room is one move.** Each screen slides up with the next right below it, like the next floor of the house: home, the name, the room. Back slides down again. The name screen stays while its button says Opening. There is no page in between unless the signal is slow. Avi found the cut to a black page jarring, January 1, 2027.
- **The host's screen** does three things: get people in, show who is here, start. Getting in is a small QR code (a tap fills the screen with it), a big room code, Share invite and Copy link. Options moved to the menu. Avi's own sketch, January 1, 2027. Later that day he asked for less on it and for solid buttons: the address joined the line above the code, and the hints about selfies and two players went. Start is yellow and always on the screen, gray until a friend joins.
- **The selfie opens by itself** once a name is sent, for the host too, once for each room. Skip is a solid button. The seat is taken before it opens, and a camera that is blocked, missing or silent leaves people in the lobby with their emoji. `checks/selfie.mjs` proves it.
- **Below the first screen** four loops show one round: the prompt, the photo, the votes, the winner. On a phone each step fills the screen under a line with its number and caption, and the next number shows at the bottom, so it is clear where one ends. Laptops show them side by side. The thing photographed on the second one wins on the last, and each loop moves to the next place. To add a place, add its odd thing to `finds` in `public/scene.js` too.
- **Every picture is hard pixels.** One drawn pixel is eight or nine on a phone, so anything soft looks blurry. In `public/scene.js` use `box`, `glow`, `tilted` and `write`, never a canvas curve, rotation or text straight onto a scene.
- **Search:** the page title and the line above the last Play button say it is a photo party game for friends in the same room. "Rules" beside "How it works" opens `/how-to-play` for everyone.
- **KRILLIONIRL** is in capitals wherever somebody reads it.
- **Room codes** are two letters and a number, like KF3. Avi asked for a mix with nothing easily confused. Letters come first because a phone's keyboard opens on them: KF3 needs one switch, 3F8 needs three. `roomCode` in `rules.mjs` has the letters left out and why.
- **Colors:** near-black, cream for the one thing to tap (including votes), cream and yellow for the winner, yellow for the word or the clock that changes and for Start, bright red only for a clock that is almost out.
- **Lettering:** Departure Mono for the logo. Everything else changed later, see [the start of a round](#the-start-of-a-round-january-1-2027).
- **Music:** Make Funk in the lobby, vote and results, Breath in the hunt. Only on the host's phone. Each file is one loop with 0.3 s to spare at both ends.
- **Sound effects:** Avi said the old synthesized ones were bad, and named Jackbox and Krillion as the reference. So the game has a small funk band, in E like the music: horns, drums, marimba and hand percussion, all real recordings. From Krillion: one hit with weight, one whoosh, and a hook of two to four notes. From Jackbox: real instruments, one style for the whole game, a joke now and then, and never kiddish. Everyday taps are short, dry and quiet, so only the big moments are big. Each player who joins lands a step higher, the last three seconds get a heartbeat, and the final winner gets a longer fanfare with applause. To change one, edit and run `docs/sound/build.py`, then listen in [listen.html](sound/listen.html). Most of each sound has to sit above 300 Hz, or a phone can't play it.
- With reduced motion on, the letters have already landed and nothing moves.

## The start of a round (January 1, 2027)

Avi: the pixel text on the game screen is hard to read, the camera button is hard to use at the bottom edge, and it isn't clear what to do. He turned down a first answer where IRL fell through three floors of rules: nobody knows why it says IRL there. He asked for a clear animation of taking a picture and voting on it, fewer menus, and last night's black and orange version (`42b17bf`) as the reference.

- **Before the first round** every phone shows three large, readable lines: everyone gets the same prompt, photograph something that fits, vote for the most niche one. Avi chose three over four, January 1, 2027. The illustrated phone animation takes twelve seconds; then the actual prompt appears on the hunt page. It is HTML and CSS with four clipart pictures in `public/start`: a cactus, a roller skate, a teddy bear and a toilet. Avi rejected the real photos that were there first (a duck, a garden gnome, a toaster, a typewriter), because people should see at a glance what each thing is.
- **Before later rounds** only the round shows, for two seconds, in the viewfinder where the prompt is about to appear. A swapped prompt has no start. `intro` in `rules.mjs` holds the clock meanwhile, so nobody loses time.
- **The prompt page** has the clock, the prompt in a viewfinder, one line, one button and Menu. The room code and Mute are in the menu. The button is right under the prompt, where a thumb rests. How many pictures are in shows once there is one.
- **The look:** the first version of this page was black and orange. Avi said the orange, which is nowhere else in the game, and the plain font looked like AI made them. So the page is the living room of the home screen with the lights down: wallpaper, floor, cream for the button and the corners, lamp yellow for the clock. The cat sits on the button and jumps when it is tapped. He chose this over a red couch as the button, January 1, 2027. The wall behind the words stays plain.
- **Lettering:** Grandstander for the hunt (the start, the prompt, the camera and the name), Atkinson Hyperlegible Next for everything else people read, both in normal capitals. Departure Mono is for the logo, home pitch, Host and Join buttons, and inside the drawn rooms.
- With reduced motion on, the small phone shows the vote. All three lines are always bright.

- Guests now see the same lobby QR, room code, available Share invite and Copy link controls as the host. Only the host sees Start and room-management controls. Guests see the host status instead.

- Voting uses full, uncropped scrollable cards and cream actions. After the initial winner reveal, the leaderboard has its own screen, large uncropped thumbnails, a partial next row as a scroll cue where possible, and twelve seconds to read it.
