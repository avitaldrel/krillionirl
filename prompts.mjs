// A prompt is one plain constraint. The player's choice supplies the joke.
const decks = {
  anywhere: [
    'Not made in China',
    'Has more than ten holes',
    'Does only one job',
    'Holds only one thing',
    'Smaller than a coin',
    'Longer than your arm',
    'Thinner than a credit card',
    'Made of rubber',
    'Entirely metal',
    'Comes from an animal',
    'Made from a plant',
    'Imitates another material',
    'Magnetic',
    'See-through',
    'Adjustable',
    'Can be folded',
    'Comes in pairs',
    'Has a hinge',
    'Has teeth',
    'Has a face on it',
    'Has a serial number',
    'Has a warning on it',
    'Has a year on it',
    'Has two languages on it',
    'Brand nobody has heard of',
    'Most people can’t name it',
    'Five-letter name',
    'Three-word name',
    'Double letter in its name',
    'Measures something',
    'Keeps something closed',
    'Protects something else',
    'Makes a noise',
    'Runs on batteries',
    'Your phone replaced it',
    'Invented before electricity',
    'Didn’t exist in 1990',
    'Looks expensive but isn’t',
    'Badly designed',
    'Used once a year',
  ],
  home: [
    'Older than you',
    'Handmade',
    'Repaired at least once',
    'Missing its other half',
    'You got it for free',
    'Came with something else',
    'Bought for one occasion',
    'Used to be someone else’s',
    'Bought in another country',
    'Still in its packaging',
    'Nobody remembers buying it',
    'You regret buying it',
    'Should have been thrown out',
    'Not where it belongs',
    'From a hotel or restaurant',
    'You own too many',
    'Used for a hobby',
    'Hasn’t moved in a year',
    'Too sentimental to sell',
    'Kept just in case',
  ],
  store: [
    'Costs over $50',
    'Costs under $2',
    'No nines in the price',
    'On sale',
    'Overpriced',
    'Limited edition',
    'Named after a person',
    'Has a mascot',
    'Makes a bold claim',
    'Refill for something else',
    'Last one on the shelf',
    'Left on the wrong shelf',
    'Too much packaging',
    'Looks decades old',
    'Two products in one',
    'Only professionals need this',
    'Needs assembly',
    'Solves a tiny problem',
    'Terrible gift',
    'You’d never buy it',
  ],
  school: [
    'Older than you',
    'Nobody uses this',
    'Missing a part',
    'Repaired at least once',
    'Used in only one class',
    'Not allowed during a test',
    'Has been written on',
    'Bolted down',
    'Made to be stacked',
    'Required but pointless',
    'Only one in the building',
    'Has a diagram on it',
    'Used to make art',
    'Locked or behind glass',
    'Has tape on it',
    'Only teachers use it',
    'There for safety',
    'Has a sticker on it',
    'Stores information',
    'Has wheels',
  ],
}

// Initials and endings shared by many ordinary object names. No "Ends with S",
// since any plural would qualify. The server parses these two exact forms.
const letterDeck = [
  ...Array.from('ABCDFGHKLMNPRSTW', (letter) => `Starts with ${letter}`),
  ...Array.from('DEGHKLMNPRTY', (letter) => `Ends with ${letter}`),
]

const LETTER_CHANCE = 1 / 3

function draw(items) {
  return items[Math.floor(Math.random() * items.length)]
}

export function pickPrompt(location, used = []) {
  const place = Object.hasOwn(decks, location) ? location : 'anywhere'
  const history = [...(used ?? [])]
  const seen = new Set(history)
  const fresh = (items) => items.filter((item) => !seen.has(item))

  const letters = fresh(letterDeck)
  const own = place === 'anywhere' ? [] : fresh(decks[place])
  const shared = fresh(decks.anywhere)
  // Give the location's smaller deck an even chance against the shared one.
  const local = own.length > 0 && (shared.length === 0 || Math.random() < 0.5)
  const attributes = local ? own : shared

  const [first, second] =
    Math.random() < LETTER_CHANCE
      ? [letters, attributes]
      : [attributes, letters]
  const prompt = draw(first) ?? draw(second)
  if (prompt) return prompt

  // Everything has been used, so reuse the least recent valid prompt.
  const pool = [
    ...letterDeck,
    ...decks.anywhere,
    ...(place === 'anywhere' ? [] : decks[place]),
  ]
  return pool.reduce((oldest, item) =>
    history.lastIndexOf(item) < history.lastIndexOf(oldest) ? item : oldest
  )
}
