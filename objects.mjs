// How niche an object is: 10 obvious, 40 common, 70 less common, 100 the rest.
// Synonyms sit beside each other. Compounds are listed when their last word
// would mislead ("tuning fork" is not a fork). Spaces are ignored when matching,
// so "shoe horn" and "shoehorn" are the same entry.
const tiers = {
  10: `
    mug, cup, glass, drinking glass, bottle, water bottle, plate, bowl, fork,
    spoon, teaspoon, knife, butter knife, pan, frying pan, pot, can, jar, box,
    cardboard box, bag, backpack, bookbag, purse, handbag, wallet, key, car key,
    house key, phone, cell phone, cellphone, mobile phone, mobile, smartphone,
    iphone, android, charger, phone charger, phone case, cable, cord, wire,
    laptop, macbook, computer, pc, monitor, screen, keyboard, mouse,
    computer mouse, tablet, ipad, tv, television, remote, remote control,
    tv remote, controller, headphones, earphones, earbuds, airpods, speaker,
    watch, clock, lamp, light, chair, table, desk, couch, sofa, bed, pillow,
    blanket, sheet, rug, carpet, mat, door, window, wall, floor, curtain, mirror,
    picture, photo, picture frame, frame, painting, poster, book, notebook,
    textbook, magazine, paper, piece of paper, pen, pencil, marker, sharpie,
    highlighter, eraser, scissors, tape, ruler, card, shoe, sneaker, trainer,
    boot, sandal, slipper, flip flop, sock, shirt, t shirt, tee, pants, trousers,
    jeans, shorts, jacket, coat, sweater, hoodie, sweatshirt, hat, cap, belt,
    glasses, eyeglasses, spectacles, ring, necklace, bracelet, earring,
    toothbrush, toothpaste, soap, shampoo, towel, paper towel, toilet paper,
    tissue, kleenex, napkin, toilet, sink, shower, bathtub, bath, trash can,
    trash, garbage can, rubbish bin, bin, wastebasket, fridge, refrigerator,
    oven, stove, microwave, toaster, coffee maker, coffee machine, kettle,
    car, bike, bicycle, plant, houseplant, flower, tree, leaf, rock, stone,
    stick, apple, banana, orange, food, snack, water, coffee, soda, coin, money,
    dollar, penny, toy, ball, dog, cat, person, man, woman, hand, comb, brush,
    hairbrush, shelf, drawer, cabinet, umbrella, dish, ceiling
  `,
  40: `
    wine glass, sunglasses, measuring cup, wooden spoon, tongs, spatula, ladle,
    whisk, peeler, vegetable peeler, grater, cheese grater, colander, strainer,
    can opener, bottle opener, corkscrew, cutting board, chopping board,
    baking sheet, baking tray, tray, tupperware, lunch box, lunchbox, thermos,
    tumbler, straw, chopstick, blender, mixer, air fryer, slow cooker,
    rice cooker, dishwasher, washing machine, washer, dryer, hair dryer,
    hairdryer, blow dryer, straightener, curling iron, iron, ironing board,
    vacuum, vacuum cleaner, hoover, broom, mop, dustpan, bucket, sponge,
    dish soap, detergent, spray bottle, glove, oven mitt, apron, foil,
    aluminum foil, plastic wrap, ziploc, tea bag, teapot, coaster, placemat,
    tablecloth, vase, candle, candlestick, lighter, match, flashlight, torch,
    light bulb, bulb, light switch, switch, outlet, socket, plug, adapter,
    extension cord, power strip, battery, power bank, router, modem, printer,
    camera, webcam, microphone, mic, usb, usb stick, flash drive, hard drive,
    calculator, radio, fan, heater, air conditioner, ac, thermostat,
    smoke detector, smoke alarm, alarm clock, fire extinguisher, doorbell,
    doorknob, door handle, handle, lock, padlock, hinge, hook, hanger,
    coat hanger, clothes hanger, coat rack, laundry basket, hamper, basket,
    doormat, welcome mat, stool, bench, ottoman, armchair, recliner, dresser,
    chest of drawers, nightstand, wardrobe, closet, bookcase, bookshelf,
    mattress, comforter, duvet, throw, cushion, blinds, stapler, staple,
    staple remover, paper clip, paperclip, binder clip, clip, pushpin, thumbtack,
    tack, pin, safety pin, binder, folder, envelope, stamp, sticky note, post it,
    post it note, index card, sticker, label, glue, glue stick, pencil case,
    pencil sharpener, sharpener, crayon, chalk, whiteboard, blackboard,
    chalkboard, whiteboard marker, dry erase marker, bulletin board, clipboard,
    sign, map, globe, flag, calendar, planner, diary, journal, newspaper, letter,
    receipt, ticket, gift card, credit card, debit card, id card, id,
    student id, passport, driver s license, keychain, key ring, lanyard,
    rubber band, elastic band, hair tie, scrunchie, hair clip, bobby pin,
    headband, scarf, tie, bow tie, dress, skirt, suit, vest, underwear, boxers,
    bra, pajamas, robe, bathrobe, swimsuit, zipper, button, shoelace, shoe box,
    suitcase, luggage, duffel bag, tote bag, tote, plastic bag, paper bag,
    fanny pack, razor, deodorant, perfume, cologne, lotion, sunscreen, chapstick,
    lip balm, lipstick, mascara, makeup, nail polish, nail clipper, nail file,
    tweezers, cotton swab, q tip, cotton ball, floss, dental floss, mouthwash,
    band aid, bandage, thermometer, pill bottle, pill, medicine, vitamin,
    hand sanitizer, conditioner, body wash, shower curtain, plunger, scale,
    toilet brush, hammer, screwdriver, screw, nail, bolt, wrench, pliers, drill,
    tape measure, measuring tape, saw, axe, ladder, toolbox, rope, string, chain,
    shovel, rake, hose, flower pot, pot plant, watering can, cactus, succulent,
    brick, pebble, seashell, shell, feather, grass, guitar, piano, drum, violin,
    basketball, football, soccer ball, baseball, tennis ball, golf ball,
    baseball bat, bat, tennis racket, racket, dumbbell, weight, skateboard,
    scooter, helmet, playing card, deck of cards, dice, die, board game, puzzle,
    video game, chess board, lego, doll, teddy bear, stuffed animal, plushie,
    action figure, figurine, statue, trophy, medal, mailbox, trash bag,
    garbage bag, shopping cart, shopping bag, bottle cap, lid, tire, wheel,
    license plate, truck, bus, egg, bread, milk, cheese, cereal, chips, cookie,
    chocolate, candy, gum, lemon, onion, potato, tomato, salt, salt shaker,
    pepper, pepper grinder, sugar, ketchup, mustard, hot sauce, peanut butter,
    tea, juice, beer, wine, cookbook, dictionary, bible, bookmark, cd, dvd,
    paintbrush, paint, canvas, pipe, tile, vent, faucet, tap, pet bowl, leash,
    dog leash, collar, dog toy, case, cover, charging cable, tripod, soap dispenser, stairs, railing, fence,
    vending machine, street light, pole, skillet, cutlery, vape, lip gloss,
    tin foil, hot dog, water fountain
  `,
  70: `
    shot glass, magnifying glass, measuring spoon, slotted spoon, rolling pin,
    pizza cutter, garlic press, mortar and pestle, salad spinner, potato masher,
    ice cream scoop, melon baller, zester, meat thermometer, kitchen scale,
    kitchen timer, timer, funnel, sieve, mandoline, cookie cutter, muffin tin,
    cake stand, cake pan, wok, dutch oven, cast iron skillet, waffle maker,
    waffle iron, french press, coffee grinder, espresso machine, tea infuser,
    tea strainer, cocktail shaker, ice cube tray, ice bucket, wine rack,
    wine stopper, cork, trivet, napkin holder, paper towel holder, dish rack,
    knife block, knife sharpener, cheese knife, bread knife, pocket knife,
    swiss army knife, multitool, nutcracker, skewer, toothpick, butter dish,
    gravy boat, wax paper, parchment paper, wrapping paper, bow, ribbon,
    lava lamp, salt lamp, night light, book light, string lights, lampshade,
    humidifier, dehumidifier, diffuser, air purifier, incense, snow globe,
    music box, jewelry box, piggy bank, litter box, cat tree, scratching post,
    fish tank, aquarium, bird feeder, birdhouse, wind chime, garden gnome,
    dreamcatcher, wreath, christmas tree, ornament, stocking, menorah, pumpkin,
    bookend, paperweight, letter opener, hole punch, three hole punch, compass,
    protractor, fountain pen, quill, wax seal, laser pointer, projector,
    overhead projector, microscope, telescope, binoculars, beaker, test tube,
    petri dish, bunsen burner, abacus, typewriter, record player, turntable,
    vinyl record, vinyl, record, cassette, cassette tape, vhs, vhs tape,
    walkman, game boy, polaroid camera, film camera, film, landline,
    rotary phone, pager, fax machine, scanner, paper shredder, shredder,
    laminator, sewing machine, sewing kit, needle, thread, thimble, yarn,
    knitting needle, crochet hook, lint roller, shoe rack, shoe polish,
    drying rack, clothespin, washboard, squeegee, feather duster, duster,
    step stool, doorstop, peephole, deadbolt, fuse box, circuit breaker,
    level, spirit level, allen key, allen wrench, hex key, sandpaper, chisel,
    clamp, vise, crowbar, stud finder, soldering iron, caulk gun, glue gun,
    hot glue gun, staple gun, duct tape, zip tie, bungee cord, carabiner,
    tarp, tent, sleeping bag, cooler, lantern, hammock, canoe, paddle, kayak,
    fishing rod, tackle box, life jacket, snorkel, goggles, swim cap, flipper,
    surfboard, snowboard, ski, sled, ice skate, roller skate, roller blade,
    hockey stick, puck, golf club, golf tee, bowling pin, bowling ball, frisbee,
    shuttlecock, badminton racket, ping pong ball, ping pong paddle, dart,
    dartboard, pool cue, cue ball, eight ball, yoga mat, foam roller,
    resistance band, kettlebell, jump rope, whistle, stopwatch, boxing glove,
    punching bag, bean bag, beanbag, stress ball, fidget spinner, yo yo,
    rubiks cube, rubik s cube, jack in the box, slinky, kite, marble,
    water gun, nerf gun, rubber duck, puppet, bubble wand, bubble wrap,
    chess piece, domino, poker chip, tarot card, comic book, trading card,
    pokemon card, sd card, sim card, stylus, vr headset, drone, joystick,
    ukulele, harmonica, flute, recorder, trumpet, saxophone, clarinet, cello,
    tambourine, maraca, triangle, cymbal, drumstick, guitar pick, capo,
    metronome, music stand, amplifier, amp, bike pump, bike lock, bike helmet,
    jumper cable, jack, car jack, ice scraper, air freshener, gas can,
    traffic cone, cone, fire hydrant, parking meter, stop sign, manhole cover,
    shoehorn, shoe tree, cane, walking stick, crutch, wheelchair, hearing aid,
    retainer, inhaler, stethoscope, blood pressure monitor, ice pack,
    heating pad, hot water bottle, eyelash curler, loofah, pumice stone,
    bath bomb, bath mat, soap dish, shower caddy, shower head, shower cap, wig,
    crown, tiara, brooch, cufflink, pocket watch, locket, monocle, mask,
    sleep mask, costume, cape, suspenders, hourglass, wheelbarrow, trowel,
    pruning shears, gardening glove, sprinkler, leaf blower, lawn mower, pinecone,
    acorn, driftwood, fossil, crystal, phone stand, phone grip, popsocket,
    ring light, selfie stick, mouse pad, mousepad, laptop stand, webcam cover,
    photo album, ashtray, incense holder, candle holder
  `,
  // Listed only because the last word names something ordinary.
  100: `
    tuning fork, pitchfork, palette knife, oyster knife, putty knife,
    honey dipper, egg cup, suction cup, menstrual cup, singing bowl, bedpan,
    drip pan, neti pot, lobster pot, piano key, skeleton key, church key,
    crystal ball, disco ball, magic 8 ball, magic eight ball, moth ball,
    mothball, wrecking ball, matzo ball, meatball, tea ball, dryer ball,
    pastry brush, bottle brush, basting brush, shaving brush, hubcap,
    percussion cap, pin cushion, whoopee cushion, ouija board, circuit board,
    skirting board, dashboard, cuckoo clock, grandfather clock, sundial,
    metal detector, bear trap, mouse trap, napkin ring, teething ring,
    ice tray, boot jack, pipe cleaner, sand dollar, pet rock, curling stone,
    whetstone, joss stick, dipstick, pogo stick, cattle prod, phone book,
    checkbook, matchbook, flip book, pillbox, snuff box, ballot box,
    money clip, tie clip, nose clip, bike bell, cow bell, branding iron,
    golf glove, spit guard, bolt cutter, box cutter, glass cutter, hole saw,
    nail gun, heat gun, tattoo gun, price gun, fly swatter, paper lantern,
    paper cutter, bookplate, name plate, pressure plate, steam iron press,
    camera lens, light meter, clapperboard, candle snuffer, wine key,
    toe ring, door knocker, bed bug trap, neck pillow, whoopie pie,
    electric toothbrush head, spark plug, ear plug, drain plug,
    fake plant, prosthetic hand, foam finger, back scratcher, bench press,
    paint can stirrer, beach glass, sea glass, looking glass, stained glass,
    contact lens case, table saw, meat hammer, scale model, scratch card,
    punch card, time card, business card, spider plant, venus fly trap,
    chair lift, windmill, tie dye kit, rain stick, glow stick, match box
  `,
}

const irregular = { mice: 'mouse', men: 'man', women: 'woman', people: 'person' }

// Wrappers that say nothing about the object: "pair of scissors" is scissors.
const measures = /^(?:pair|roll|pack|packet|piece|bunch|set|stack|pile|bar|bit|lot|kind|type|stick|tube|sheet)s? of /
const connectors = /^(.+?) (?:of|with|for|from|on|in|that|which|without|and) .+$/

function normalize(name) {
  return String(name ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’‘`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/^(?:(?:a|an|the|my|our|some|this|that) )+/, '')
}

// The word itself comes first so "glasses" is not reduced to "glass".
function singulars(word) {
  const forms = [word]
  if (word.endsWith('ves')) {
    forms.push(`${word.slice(0, -3)}f`, `${word.slice(0, -3)}fe`)
  }
  if (word.endsWith('ies')) forms.push(`${word.slice(0, -3)}y`)
  if (/s$/.test(word) && !/ss$/.test(word)) forms.push(word.slice(0, -1))
  if (/(?:s|x|z|ch|sh|o)es$/.test(word)) forms.push(word.slice(0, -2))
  return forms
}

const scores = new Map()
for (const [score, list] of Object.entries(tiers)) {
  for (const entry of list.split(',')) {
    const key = normalize(entry).replaceAll(' ', '')
    if (!scores.has(key)) scores.set(key, Number(score))
  }
}
// Accept "headphone" or "tong" for names normally written as plurals.
for (const [key, score] of [...scores]) {
  const single = /[^s]s$/.test(key) ? key.slice(0, -1) : key
  if (!scores.has(single)) scores.set(single, score)
}

// Longest known ending wins, so describing words never add rarity.
function lookup(phrase) {
  const words = phrase.split(' ')
  for (let start = 0; start < words.length; start++) {
    const ending = words.slice(start)
    const last = ending.pop()
    const stem = ending.join('')
    for (const form of singulars(Object.hasOwn(irregular, last) ? irregular[last] : last)) {
      const score = scores.get(stem + form)
      if (score) return score
    }
  }
}

export function clean(name) {
  return String(name ?? '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function rarity(name) {
  let phrase = normalize(name)
  if (!phrase) return 10
  // A full listed name can contain a connector: "chest of drawers".
  const exact = scores.get(phrase.replaceAll(' ', ''))
  if (exact) return exact
  phrase = phrase.replace(measures, '').replace(/^(?:a|an|the|my) /, '')
  // "mug with a cat on it" is a mug, and "iphone 15" is an iphone.
  phrase = phrase.replace(connectors, '$1').replace(/(?: \d+)+$/, '')
  return lookup(phrase) ?? 100
}
