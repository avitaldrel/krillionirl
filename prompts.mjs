// Each prompt can be answered with a single photo of an object where it sits.
const decks = {
  anywhere: [
    'Find the worst thing to open on your birthday.',
    'Find something that looks like it knows your password.',
    'Find a luxury apartment for a very rich ant.',
    'Find the least convincing disguise for a spy.',
    'Find something that could be a tiny hat.',
    'Find a weird trophy for winning this game.',
    'Find something that looks like it just heard bad news.',
    'Find the worst thing to bring to a pillow fight.',
    'Find something a time traveler would mistake for a phone.',
    'Find a microphone for a squirrel’s world tour.',
    'Find a boring object that deserves a dramatic movie trailer.',
    'Find a terrible substitute for a birthday candle.',
    'Find something that looks like it has a secret button.',
    'Find the getaway car for a snail heist.',
    'Find a very awkward thing to wrap as a gift.',
    'Find something that looks like a face if you squint.',
    'Find the one thing a robot would pack for the beach.',
    'Find a ridiculous place for a fairy to take a nap.',
    'Find a prop for a low-budget space movie.',
    'Find something that could pass for a dinosaur egg.',
    'Find something that would make a terrible pet.',
    'Find the oddest souvenir an alien could take home.',
    'Find an object that would be rude if it could talk.',
    'Find a dance floor for a wedding between two bugs.',
    'Find a very unconvincing magic wand.',
    'Find something that would be terrifying if it sneezed.',
    'Find the worst possible filling for a sandwich.',
    'Find something that looks like it’s waiting for a hug.',
    'Find the next big fashion trend for garden gnomes.',
    'Find a useless piece of equipment for climbing Everest.',
    'Find something that would look guilty in a police lineup.',
    'Find an object that would be hilarious if it were inflatable.',
  ],
  home: [
    'Find the real reason the junk drawer won’t close.',
    'Find something your house would list as a luxury feature.',
    'Find what the dog would buy with its first paycheck.',
    'Find the most likely hiding place for a missing sock.',
    'Find the worst thing to use as a TV remote.',
    'Find something that makes way too much noise at midnight.',
    'Find a household object that deserves its own chair.',
    'Find a throne for the ruler of the living room.',
    'Find the worst thing to step on in the dark.',
    'Find something that’s been in your house since dinosaurs roamed.',
    'Find a questionable pillow for an unexpected guest.',
    'Find something a cat would knock over on purpose.',
    'Find an object that pays no rent and takes up too much space.',
    'Find a red carpet for a very small celebrity.',
    'Find something a ghost would get stuck in.',
    'Find a household item that could host a cooking show.',
    'Find something you’d hate to hear rolling down the stairs.',
    'Find a terrible decoration for the top of a cake.',
    'Find something you’d put in a museum of family mysteries.',
    'Find the object most likely to eat the remote.',
    'Find something that belongs in a villain’s guest bathroom.',
    'Find a bed for a teddy bear on a budget.',
    'Find the least romantic centerpiece for dinner at home.',
    'Find something that would start an argument if it went missing.',
  ],
  store: [
    'Find the worst thing to bring to a first date.',
    'Find a product that’s way too excited about itself.',
    'Find something a raccoon would buy in bulk.',
    'Find a product that looks expensive until you see the price.',
    'Find something that would be awkward to buy 100 of.',
    'Find a product that looks like it’s running for president.',
    'Find something a pirate would use instead of a treasure chest.',
    'Find an item that deserves its own shopping cart.',
    'Find packaging that’s trying really hard to look fancy.',
    'Find the worst possible party favor.',
    'Find a product that sounds like a superhero’s name.',
    'Find something a dragon would add to its wedding registry.',
    'Find a terrible prize for a game show jackpot.',
    'Find something an alien might think is a snack.',
    'Find a product that has no business being that color.',
    'Find something that looks like it comes with homework.',
    'Find the weirdest thing to put in a vending machine.',
    'Find something a penguin would buy for a tropical vacation.',
    'Find a product that could use a less dramatic name.',
    'Find the most ridiculous replacement for a bouquet of roses.',
    'Find an item you’d hate to carry home on a bike.',
    'Find a product that looks like a toy but isn’t.',
    'Find the tiniest thing that thinks it’s a big deal.',
    'Find the first thing a wizard would put in the cart.',
  ],
  school: [
    'Find what a pencil would drive to school.',
    'Find an object that looks like it’s about to give a pop quiz.',
    'Find something that would make a bizarre school mascot.',
    'Find the worst possible thing to pack for lunch.',
    'Find an object that would get detention for being too loud.',
    'Find a school supply fit for a giant.',
    'Find an object that’s definitely counting down to summer.',
    'Find a trophy for perfect attendance at recess.',
    'Find something that looks older than the school.',
    'Find a very strange instrument for the school band.',
    'Find an object that would remind the teacher about homework.',
    'Find something that could be a backpack for a mouse.',
    'Find an object that would win the school talent show.',
    'Find the most dramatic place for a pencil to retire.',
    'Find something that would be a disaster on picture day.',
    'Find an object that would be late to its own graduation.',
    'Find the worst thing to use as a bookmark.',
    'Find a tiny stage for a school play starring erasers.',
    'Find something a robot would trade at lunch.',
    'Find an object that would snooze through the bell.',
    'Find the weirdest thing to put on a school flag.',
    'Find something that looks like a science project gone wrong.',
    'Find the least helpful thing to bring to a math test.',
    'Find an object you’d elect class president.',
  ],
}

// Favor initials with several easy answers in each setting.
const letters = {
  anywhere: 'ABCDEFGHLMPRSTW',
  home: 'ABCDEFGHJKLMNPRSTW',
  store: 'ABCDEFGHJKLMNOPRSTW',
  school: 'ABCDEFGHLMNPRSTW',
}

function draw(items, used) {
  const available = items.filter((item) => !used.has(item))
  return available[Math.floor(Math.random() * available.length)]
}

export function pickPrompt(location, mode, usedArray = []) {
  const place = Object.hasOwn(decks, location) ? location : 'anywhere'
  const used = new Set(usedArray)
  const letterDeck = Array.from(
    letters[place],
    (initial) => `Find an object whose name starts with ${initial}.`
  )
  // Alternate in mixed games so even a short match includes both kinds.
  const letterFirst =
    mode === 'letter' || (mode === 'mixed' && used.size % 2 === 1)
  const funny = () => draw(decks[place], used) ?? draw(decks.anywhere, used)
  const letter = () => draw(letterDeck, used)
  const prompt = letterFirst ? letter() : funny()
  if (prompt) return prompt
  if (mode === 'mixed') {
    const alternate = letterFirst ? funny() : letter()
    if (alternate) return alternate
  }
  // Repeated skips can exhaust a deck. Reuse the least recent valid prompt.
  const pool = letterFirst ? letterDeck : [...decks[place], ...decks.anywhere]
  return pool.reduce((oldest, item) =>
    usedArray.lastIndexOf(item) < usedArray.lastIndexOf(oldest) ? item : oldest
  )
}
