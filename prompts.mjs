// Anyone can answer a prompt by looking around: at home, in a store, or in a
// stranger's house. So no backstories ("Has outlived a relationship") and nothing
// that needs a certain place. Short and plain: the photo is the joke. Up to six
// words, no letters of the alphabet, and nothing that points at someone in the room.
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

// Nothing comes up twice until every prompt has. `used` then starts over, keeping
// only the last one, so a skip never draws the one on the screen.
export function pickPrompt(used = []) {
  const seen = new Set(used.map((item) => item.toLowerCase()))
  const fresh = prompts.filter((item) => !seen.has(item.toLowerCase()))
  if (!fresh.length) {
    used.splice(0, used.length - 1)
    return pickPrompt(used)
  }
  return fresh[Math.floor(Math.random() * fresh.length)]
}
