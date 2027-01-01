// Anyone can answer a prompt by looking around: at home, in a store, or in a
// stranger's house. So no backstories ("Has outlived a relationship") and nothing
// that needs a certain place. Short and plain: the photo is the joke.
export const prompts = [
  'Most likely to be haunted',
  'Belongs in a museum',
  'Suspicious next to a shovel',
  'Wouldn’t pass airport security',
  'You’d steal it if nobody was looking',
  'Nobody would steal it',
  'Too good to use',
  'Worst possible tattoo',
  'Worst pillow',
  'Worst first date gift',
  'Worst anniversary gift',
  'Worst thing to find in your bed',
  'Worst thing to be buried with',
  'Worst thing to hand a toddler',
  'Worst weapon in a bar fight',
  'Best thing to throw in a food fight',
  'Best thing to hide behind',
  'Technically edible',
  'Hard to explain to the police',
  'Wrong thing to bring to a funeral',
  'Would confuse a caveman',
  'Would survive the apocalypse',
  'Would scare off a date',
  'Would worry a cashier',
  'A raccoon would want this',
  'A villain would own this',
  'A magician would use this',
  'Your uncle owns three',
  'Somebody’s mom bought this',
  'Most Florida thing here',
  'Only bought at 3 a.m.',
  'Looks guilty',
  'Looks illegal but isn’t',
  'Has watched generations suffer',
  'Should have retired years ago',
  'Smells like middle school',
  'You’d want gloves to touch it',
  'You’d break it within a week',
  'Nobody here has ever cleaned it',
  'Nobody knows what it’s for',
  'Required but pointless',
  'Makes the worst noise',
  'Someone owes us an explanation',
  'Should have been thrown out',
]

// Initials shared by many ordinary object names.
export const letters = Array.from('ABCDFGHKLMNPRSTW', (letter) => `Starts with ${letter}`)
const LETTER_CHANCE = 0.15

// Nothing comes up twice until every prompt has. `used` then starts over, keeping
// only the last one, so a skip never draws the one on the screen.
export function pickPrompt(used = []) {
  const seen = new Set(used.map((item) => item.toLowerCase()))
  const fresh = (list) => list.filter((item) => !seen.has(item.toLowerCase()))
  const normal = fresh(prompts)
  const initials = fresh(letters)
  if (!normal.length) {
    used.splice(0, used.length - 1)
    return pickPrompt(used)
  }
  const list = initials.length && Math.random() < LETTER_CHANCE ? initials : normal
  return list[Math.floor(Math.random() * list.length)]
}
