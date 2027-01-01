// A prompt is one plain constraint. The player's choice supplies the joke.
// One set for everywhere: each must be answerable in a home, a store, a school
// and a bar, without a price shelf or anybody's own belongings.
export const prompts = [
  'Worth less than shipping',
  'Has more than ten holes',
  'Does only one job',
  'Holds only one thing',
  'Smaller than a coin',
  'Longer than your arm',
  'Thinner than a credit card',
  'Made of rubber',
  'Entirely metal',
  'Made from a plant',
  'Imitates another material',
  'See-through',
  'Adjustable',
  'Can be folded',
  'Comes in pairs',
  'Made to be stacked',
  'Bolted down',
  'Has a hinge',
  'Has a lid',
  'Has a button',
  'Has teeth',
  'Has wheels',
  'Has a hidden part',
  'Has a face on it',
  'Has a warning on it',
  'Has a year on it',
  'Has a diagram on it',
  'Has a sticker on it',
  'Has two languages on it',
  'Has been written on',
  'Has a mascot',
  'Has more than five colors',
  'Named after a person',
  'Brand nobody has heard of',
  'Makes a bold claim',
  'Nobody reads it',
  'Nobody knows the price',
  'Nobody would steal it',
  'Nobody buys just one',
  'Nobody admits choosing it',
  'Nobody has cleaned it lately',
  'Most people can’t name it',
  'Only professionals need this',
  'Hard to explain',
  'Measures something',
  'Stores information',
  'Keeps something closed',
  'Protects something else',
  'There for safety',
  'Only there for decoration',
  'Makes a noise',
  'Makes the worst noise',
  'Runs on batteries',
  'Your phone replaced it',
  'Replaced by a website',
  'Older than you',
  'Older than the internet',
  'Didn’t exist in 1990',
  'Looks decades old',
  'Outlasted its warranty',
  'Repaired at least once',
  'Not worth fixing',
  'Missing a part',
  'Held together with tape',
  'Has a permanent stain',
  'Only works sometimes',
  'Still waiting for repairs',
  'Should have been thrown out',
  'Made to be thrown away',
  'Not where it belongs',
  'Hasn’t moved in a year',
  'Kept just in case',
  'Used once a year',
  'Never used as intended',
  'Always running out',
  'Last one left',
  'Looks expensive but isn’t',
  'Trying to look expensive',
  'Too good to use',
  'Costs more than lunch',
  'Too much packaging',
  'Needs another purchase',
  'Needs assembly',
  'Two products in one',
  'Solves a tiny problem',
  'Badly designed',
  'Unnecessarily large',
  'Pointlessly scented',
  'Comes in too many colors',
  'Terrible gift',
  'Hard to clean',
  'Hard to carry home',
  'Impossible to wrap',
  'Touched by everyone',
  'Wouldn’t survive a fall',
]

// Initials shared by many ordinary object names. The server parses this form.
const letters = Array.from('ABCDFGHKLMNPRSTW', (letter) => `Starts with ${letter}`)

const LETTER_CHANCE = 0.1

// Nothing comes up twice until everything has. `used` then starts over, keeping
// only the last prompt, so a skip never draws the one on the screen.
export function pickPrompt(used = []) {
  const seen = new Set(used.map((item) => item.toLowerCase()))
  const fresh = (deck) => deck.filter((item) => !seen.has(item.toLowerCase()))
  const normal = fresh(prompts)
  const starts = fresh(letters)
  if (!normal.length && !starts.length) {
    used.splice(0, used.length - 1)
    return pickPrompt(used)
  }
  const deck = !normal.length || (starts.length && Math.random() < LETTER_CHANCE) ? starts : normal
  return deck[Math.floor(Math.random() * deck.length)]
}
