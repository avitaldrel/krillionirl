// A prompt is about a person, not an object. "Has a hinge" gets a door. "You own
// too many" gets a confession. Short and plain: the photo is the joke. Written
// for a house, and most work with whatever is in a bag or a pocket.
export const prompts = [
  'You own too many',
  'Nobody remembers buying it',
  'You regret buying it',
  'Bought for one occasion',
  'Missing its other half',
  'Should have been thrown out',
  'Technically stolen',
  'From a hobby you quit',
  'Nobody knows what it’s for',
  'Hidden when guests come',
  'Hard to explain to guests',
  'Would confuse a burglar',
  'A gift you never liked',
  'You’d lie about the price',
  'Has caused an argument',
  'Broken but still used',
  'Bought after midnight',
  'Not used since 2019',
  'Only one person here uses it',
  'Says too much about you',
  'Bought to become a better person',
  'Nobody admits it’s theirs',
  'Has outlived a relationship',
  'Wouldn’t pass airport security',
  'Fixed by an amateur',
  'Bought because of an ad',
  'Somebody wants it gone',
  'Older than anyone here',
  'Belongs in a museum',
  'Awkward to inherit',
  'You forgot you had it',
  'Nobody else owns one',
  'Used for the wrong job',
  'Worst thing to step on',
  'Should come with an apology',
  'Hasn’t moved in a year',
  'Kept just in case',
  'Used to be someone else’s',
  'Held together with tape',
  'Only works sometimes',
  'Looks expensive but isn’t',
  'Nobody would steal it',
  'Too good to use',
  'Still in its packaging',
  'Nobody has cleaned it lately',
  'Your phone replaced it',
  'Way too specific',
  'You’d never lend it',
  'Only grandparents own one',
  'Solves a tiny problem',
]

// Nothing comes up twice until everything has. `used` then starts over, keeping
// only the last prompt, so a skip never draws the one on the screen.
export function pickPrompt(used = []) {
  const seen = new Set(used.map((item) => item.toLowerCase()))
  const fresh = prompts.filter((item) => !seen.has(item.toLowerCase()))
  if (!fresh.length) {
    used.splice(0, used.length - 1)
    return pickPrompt(used)
  }
  return fresh[Math.floor(Math.random() * fresh.length)]
}
