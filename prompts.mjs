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
    'Find the worst gift for your grandmother.',
    'Find something that has completely given up.',
    'Find a boring object that deserves a dramatic movie trailer.',
    'Find a terrible substitute for a birthday candle.',
    'Find the worst thing to propose with instead of a ring.',
    'Find the getaway car for a snail heist.',
    'Find a very awkward thing to wrap as a gift.',
    'Find something that looks like a face if you squint.',
    'Find the object that best sums up your week.',
    'Find the object most likely to become a terrible boss.',
    'Find what belongs on the cover of your autobiography.',
    'Find something you wouldn’t touch for $100.',
    'Find something that would make a terrible pet.',
    'Find proof that nobody is in charge here.',
    'Find an object that would be rude if it could talk.',
    'Find the object you’d blame a fart on.',
    'Find a very unconvincing magic wand.',
    'Find something that would be terrifying if it sneezed.',
    'Find the worst possible filling for a sandwich.',
    'Find something that looks like it’s waiting for a hug.',
    'Find the worst thing to be reincarnated as.',
    'Find a useless piece of equipment for climbing Everest.',
    'Find something that would look guilty in a police lineup.',
    'Find the object with the most main character energy.',
  ],
  home: [
    'Find the real reason the junk drawer won’t close.',
    'Find what you’d hide before a first date came over.',
    'Find what the dog would buy with its first paycheck.',
    'Find the purchase someone here should regret most.',
    'Find the worst thing to use as a TV remote.',
    'Find something that makes way too much noise at midnight.',
    'Find proof that nobody here is a real adult.',
    'Find a throne for the ruler of the living room.',
    'Find the worst thing to step on in the dark.',
    'Find something that’s been in your house since dinosaurs roamed.',
    'Find a questionable pillow for an unexpected guest.',
    'Find something a cat would knock over on purpose.',
    'Find an object that pays no rent and takes up too much space.',
    'Find the ugliest thing nobody is allowed to throw away.',
    'Find the most useless thing to grab in an emergency.',
    'Find something someone swore they’d use every day.',
    'Find something you’d hate to hear rolling down the stairs.',
    'Find a terrible decoration for the top of a cake.',
    'Find something you’d put in a museum of family mysteries.',
    'Find the thing a burglar would leave behind out of pity.',
    'Find something that belongs in a villain’s guest bathroom.',
    'Find the most insulting thing to leave someone in your will.',
    'Find the least romantic centerpiece for dinner at home.',
    'Find something that would start an argument if it went missing.',
  ],
  store: [
    'Find the worst thing to bring to a first date.',
    'Find a product that’s way too excited about itself.',
    'Find something a raccoon would buy in bulk.',
    'Find the worst possible apology gift.',
    'Find something that would be awkward to buy 100 of.',
    'Find a product that looks like it’s running for president.',
    'Find something you’d only buy at 2 a.m.',
    'Find the product your mom would say you don’t need.',
    'Find packaging that’s trying really hard to look fancy.',
    'Find the worst possible party favor.',
    'Find a product that sounds like a superhero’s name.',
    'Find the product that best describes your love life.',
    'Find a terrible prize for a game show jackpot.',
    'Find what you’d hide under everything else in your cart.',
    'Find a product that has no business being that color.',
    'Find something that looks like it comes with homework.',
    'Find the weirdest thing to put in a vending machine.',
    'Find a product that solves a problem nobody has.',
    'Find a product that could use a less dramatic name.',
    'Find the most ridiculous replacement for a bouquet of roses.',
    'Find an item you’d hate to carry home on a bike.',
    'Find the saddest possible dinner for one.',
    'Find the tiniest thing that thinks it’s a big deal.',
    'Find the birthday present your worst enemy deserves.',
  ],
  school: [
    'Find the worst excuse for missing homework.',
    'Find an object that looks like it’s about to give a pop quiz.',
    'Find something that would make a bizarre school mascot.',
    'Find the worst possible thing to pack for lunch.',
    'Find an object that would get detention for being too loud.',
    'Find the object that feels most like Monday morning.',
    'Find the worst thing to bring to show-and-tell.',
    'Find a trophy for perfect attendance at recess.',
    'Find something that looks older than the school.',
    'Find a very strange instrument for the school band.',
    'Find an object that would remind the teacher about homework.',
    'Find something that has sat through too many math classes.',
    'Find an object that would win the school talent show.',
    'Find the worst prize for winning the spelling bee.',
    'Find something that would be a disaster on picture day.',
    'Find the object that would give the worst advice.',
    'Find the worst thing to use as a bookmark.',
    'Find a substitute teacher that isn’t a person.',
    'Find the object that best describes your feelings about homework.',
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
