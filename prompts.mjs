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

// Nothing comes up twice until every prompt has. `used` then starts over, keeping
// only the last one, so a skip never draws the one on the screen.
export const letterPrompts = ['Find something that starts with A', 'Find something that starts with B', 'Find something that starts with C', 'Find something that starts with D', 'Find something that starts with F', 'Find something that starts with G', 'Find something that starts with H', 'Find something that starts with L', 'Find something that starts with M', 'Find something that starts with P', 'Find something that starts with R', 'Find something that starts with S', 'Find something that starts with T', 'Find something that starts with W']

export function pickPrompt(used = [], letter = false) {
  const seen = new Set(used.map((item) => item.toLowerCase()))
  const set = letter ? letterPrompts : prompts
  const fresh = set.filter((item) => !seen.has(item.toLowerCase()))
  if (!fresh.length) {
    if (letter) return pickPrompt(used, false)
    used.splice(0, used.length - 1)
    return pickPrompt(used, letter)
  }
  return fresh[Math.floor(Math.random() * fresh.length)]
}
