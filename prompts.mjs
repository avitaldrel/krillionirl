// Anyone can answer a prompt by looking around: at home, in a store, or in a
// stranger's house. So no backstories ("Has outlived a relationship") and nothing
// that needs a certain place. Short and plain: the photo is the joke. Up to six
// words, with occasional easy letter prompts, and nothing that points at someone in the room.
export const prompts = [
  'Worst pillow',
  'Worst blanket',
  'Worst hat',
  'Worst toilet paper',
  'Worst tattoo',
  'Worst toy',
  'Worst weapon',
  'Worst hammer',
  'Worst spoon',
  'Worst cup',
  'Worst snack',
  'Worst belt',
  'Worst wallet',
  'Worst umbrella',
  'Worst bookmark',
  'Worst frisbee',
  'Worst phone case',
  'Worst wedding ring',
  'Worst babysitter',
  'Worst birthday gift',
  'Worst Halloween costume',
  'Worst thing at a wedding',
  'Best sled',
  'Best trophy',
  'Best disguise',
  'Best fake phone',
  'Best steering wheel',
  'Best food fight weapon',
  'Best thing to hide behind',
  'Most likely to be haunted',
  'Most likely to explode',
  'Hardest to gift wrap',
  'Belongs in a museum',
  'Technically edible',
  'Too good to use',
  'Looks guilty',
  'Looks illegal',
  'Makes the worst noise',
  'Would win a fight',
  'Would survive the apocalypse',
  'Could start an argument',
  'A raccoon would want this',
  'A villain would own this',
  'A magician would use this',
  'Grandma would love this',
  'Someone will trip on this',
  'Nobody would steal this',
  'Nobody knows what this does',
  'You’d steal this',
  'You’d lick this for $20',
  'Never buy this used',
  'Bought at 3 a.m.',
]

// What a game opens with, because anyone understands it at once. Only easy letters.
export const letterPrompts = [...'ABCDFGHLMPRSTW'].map((letter) => `Find something that starts with ${letter}`)

// Nothing comes up twice until every prompt has. `used` then starts over, keeping
// only the last one, so a skip never draws the one on the screen.
export function pickPrompt(used = [], letter = false) {
  const seen = new Set(used.map((item) => item.toLowerCase()))
  const set = letter ? letterPrompts : prompts
  const fresh = set.filter((item) => !seen.has(item.toLowerCase()))
  if (!fresh.length) {
    // Letters run out on their own, so a game can always open with one.
    const letters = new Set(letterPrompts.map((item) => item.toLowerCase()))
    const kept = letter ? used.slice(0, -1).filter((item) => !letters.has(item.toLowerCase())) : []
    used.splice(0, used.length, ...kept, used.at(-1))
    return pickPrompt(used, letter)
  }
  return fresh[Math.floor(Math.random() * fresh.length)]
}
