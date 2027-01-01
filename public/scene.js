// The home screen's pictures: KRILLION upstairs, and IRL crashing through the ceiling
// into a house, a store, a park and so on. On the floors below, one round of the game.
//
// It reads the page: the ceiling sits under .logo, the floor where .foot begins, and the
// place is written into .place. Without this file the home screen still works.

const LOOP = 7 // seconds in each place
// People leave the home screen quickly, so the first drop starts almost at once and the next
// ones come sooner: 4.75 seconds in the first place, 6 in the second, then LOOP. The time
// comes out of the letters' rest, between the dust settling and the way up.
const hurry = (t) => {
  t += 0.25
  if (t > 3.5) t += 2
  if (t > LOOP + 4.5) t += 1
  return t
}
const places = ['house', 'store', 'park', 'office', 'mall', 'school', 'hotel', 'airport', 'museum']
const calm = matchMedia('(prefers-reduced-motion: reduce)')

const colors = {
  r: '#d83a45', R: '#9c2130', p: '#e6b08c', n: '#c98562', w: '#eef2f4', W: '#b9c4cd',
  b: '#3f6fb5', B: '#2a4d85', g: '#8d99a6', G: '#c3ccd4', k: '#10151c',
}
const art = {
  gnome: `....r....|...rr....|...rrr...|..rrrr...|..rrrrr..|.rrrrrrr.|.RRRRRRR.|.pkpppkp.|.wppnppw.|.wwwwwww.|.Wwwwwww.|.bWwwwWb.|bbbWwWbbb|bBbbWbbBb|pBkkkkkBp|.bbbbbbb.|.kkk.kkk.`,
  bird: `.GG......|gGkG.....|.GGGG....|..GGGGGg.|..GgggGGg|...GGGG..|....n.n..|....n.n..`,
  cat: `G.G......|GGGG.....|GkGk.....|GGGG.....|.GGGG....|.GGGGG...|.GGgGGG.g|.GGGgGG.g|.GGGGGGgg|.GG.GGGg.`,
  scared: `G.G....gg|GGGG..ggg|GkGk..ggg|GGGGGGGg.|.GGGGGGG.|.GGGGGGG.|.GGGGGGG.|G.G...G.G|G.G...G.G`,
}
const sprites = {}
for (const [name, rows] of Object.entries(art)) {
  const lines = rows.split('|')
  const c = (sprites[name] = document.createElement('canvas'))
  c.width = lines[0].length
  c.height = lines.length
  const pen = c.getContext('2d')
  lines.forEach((line, y) => [...line].forEach((key, x) => {
    if (!colors[key]) return
    pen.fillStyle = colors[key]
    pen.fillRect(x, y, 1, 1)
  }))
}
const letters = [
  ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
]

// `x` is the pen. Everything is placed from the middle of the room, the ceiling (top)
// and the floor, so it fits any screen.
//
// Every drawn pixel becomes eight or nine on a phone, so a soft edge here is a blurry
// picture there. Nothing may land between two pixels: no arc(), rotate() or fillText()
// straight onto a scene, and no smoothing when a picture is made bigger.
const box = (x, color, a, b, w, h) => {
  const left = Math.round(a)
  const top = Math.round(b)
  x.fillStyle = color
  x.fillRect(left, top, Math.round(a + w) - left, Math.round(b + h) - top)
}
const sheet = (w, h) => {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const x = c.getContext('2d')
  x.imageSmoothingEnabled = false
  return [c, x]
}
// Drawn once and kept, because a scene is painted twenty times a second.
const baked = {}
const bake = (key, w, h, paint) => {
  if (!baked[key]) {
    const [c, x] = sheet(w, h)
    paint(x)
    baked[key] = c
  }
  return baked[key]
}
// Rings of light around a lamp, the widest first.
const glow = (x, a, b, color, from, step) => {
  const c = bake(['glow', color, from, step].join(), from * 2, from * 2, (pen) => {
    for (let n = from; n > 5; n -= step)
      for (let y = -n; y < n; y++) {
        const half = Math.round(Math.sqrt(n * n - (y + 0.5) ** 2))
        box(pen, color, from - half, from + y, half * 2, 1)
      }
  })
  x.drawImage(c, Math.round(a) - from, Math.round(b) - from)
}
// Something flat that no longer hangs level: its columns slide down, then its rows slide
// left, always by whole pixels. `a` and `b` are the top middle.
const tilted = (x, key, a, b, w, h, slope, paint) => {
  const pad = Math.ceil(Math.max(w, h) * slope) + 1
  const c = bake(key, w + pad * 2, h + pad * 2, (pen) => {
    const [flat, one] = sheet(w, h)
    paint(one)
    const [half, two] = sheet(w, h + pad * 2)
    for (let i = 0; i < w; i++) two.drawImage(flat, i, 0, 1, h, i, pad + Math.round((i - w / 2) * slope), 1, h)
    for (let j = 0; j < h + pad * 2; j++) pen.drawImage(half, 0, j, w, 1, pad - Math.round((j - pad) * slope), j, w, 1)
  })
  x.drawImage(c, Math.round(a - w / 2) - pad, Math.round(b) - pad)
}
const stripes = (x, r, a, b) => {
  box(x, a, 0, r.top, r.w, r.floor - r.top)
  for (let i = r.left % 10; i < r.w; i += 10) box(x, b, i, r.top, 5, r.floor - r.top)
}
const boards = (x, r, a, b) => {
  box(x, a, 0, r.floor, r.w, r.h - r.floor)
  box(x, b, 0, r.floor, r.w, 1)
  for (let j = 0, y = r.floor + 12; y < r.h; j++, y += 14) {
    box(x, b, 0, y, r.w, 1)
    for (let i = (j % 2) * 16; i < r.w; i += 34) box(x, b, i, y - (j ? 13 : 12), 1, j ? 13 : 12)
  }
}
const window_ = (x, a, b, t) => {
  box(x, '#55474a', a - 2, b - 2, 24, 34)
  box(x, '#101a2b', a, b, 20, 30)
  for (let i = 0; i < 5; i++) box(x, `rgba(230,238,245,${0.4 + 0.3 * Math.sin(t * 1.5 + i * 2)})`, a + 3 + ((i * 7) % 16), b + 3 + ((i * 11) % 22), 1, 1)
  box(x, '#55474a', a + 9, b, 2, 30)
  box(x, '#55474a', a, b + 14, 20, 2)
  box(x, '#6a5a5d', a - 4, b + 32, 28, 2)
}
const painting = (x, a, b, crooked) => {
  tilted(x, 'painting' + crooked, a + 10, b, 20, 15, crooked ? 0.22 : 0, (pen) => {
    box(pen, '#b08a4a', 0, 0, 20, 15)
    box(pen, '#26302d', 2, 2, 16, 11)
    box(pen, '#d9c9a8', 7, 4, 6, 5)
    box(pen, '#7a4a3c', 5, 9, 10, 4)
  })
}
const lamp = (x, a, floor, on, sway) => {
  if (on) glow(x, a + 7 + sway, floor - 46, 'rgba(255,214,150,.05)', 40, 7)
  box(x, '#17140f', a + 6, floor - 40, 2, 38)
  box(x, '#17140f', a + 1, floor - 2, 12, 2)
  box(x, on ? '#ffe7b8' : '#5f5a50', a + sway, floor - 51, 14, 3)
  box(x, on ? '#ffd996' : '#504b43', a - 2 + sway, floor - 48, 18, 8)
}
const tubes = (x, r, color) => {
  for (let i = r.left + 10 - 76 * 4; i < r.w; i += 76) box(x, color, i, r.top, 34, 2)
}
const goods = ['#8f3a3f', '#b58a3c', '#3f6f63', '#5b6f8f', '#c2b79c', '#7a4f6a']

// Each place has walls, painted once, and furniture that reacts. `a` is seconds since the
// letters landed, `hit` the wobble, `sink` how far the landing spot gives, `jump` a hop.
const rooms = {
  house: {
    walls(x, r) {
      stripes(x, r, '#1c3a31', '#183229')
      boards(x, r, '#3a2418', '#2e1b12')
    },
    live(x, r, t, a, hit, sink, jump) {
      const { left: l, floor: f } = r
      const high = r.top + Math.min(20, (f - r.top) * 0.14)
      window_(x, l + 92, high, t)
      if (l > 60) window_(x, l - 44, high, t), window_(x, l + 154, high, t)
      painting(x, l + 15, high + 5, a > 0)
      lamp(x, l + 10, f, !(a > 0 && a < 0.5 && Math.floor(a * 10) % 2), Math.round(hit * 2))
      const y = f - 34
      box(x, '#a33a45', l + 25, y + 2, 80, 18)
      box(x, '#6b222c', l + 65, y + 4, 1, 15)
      box(x, '#842c37', l + 27, y + 17 + sink, 76, 13 - sink)
      box(x, '#a33a45', l + 27, y + 17 + sink, 76, 2)
      for (const side of [20, 102]) {
        box(x, '#a33a45', l + side, y + 10, 8, 22)
        box(x, '#842c37', l + side + (side > 50 ? 0 : 7), y + 12, 1, 20)
        box(x, '#15100c', l + side + 2, y + 32, 4, 2)
      }
      x.drawImage(sprites[jump ? 'scared' : 'cat'], l + 117, Math.round(f - 10 - jump))
    },
  },
  store: {
    walls(x, r) {
      box(x, '#39434a', 0, r.top, r.w, r.floor - r.top)
      tubes(x, r, '#9fb0b6')
      for (let n = 0, y = r.floor - 30; y > r.top + 26; y -= 25, n++) {
        box(x, '#232a2f', 0, y - 21, r.w, 21)
        box(x, '#6d7a80', 0, y, r.w, 2)
        for (let i = 2, k = 0; i < r.w - 4; k++) {
          const w = 5 + ((k * 7 + n * 3) % 5)
          const h = 8 + ((k * 5 + n * 7) % 9)
          if ((k * 3 + n) % 7) {
            box(x, goods[(k + n * 2) % 6], i, y - h, w, h)
            box(x, 'rgba(255,255,255,.16)', i + 1, y - h + 3, w - 2, 2)
          }
          i += w + 1
        }
      }
      boards(x, r, '#34393b', '#2a2e30')
    },
    live(x, r, t, a, hit, sink, jump) {
      const { left: l, floor: f } = r
      const give = sink > 1 ? 1 : 0
      box(x, '#22282c', l + 16, f - 18, 98, 18)
      box(x, '#aeb9bd', l + 14, f - 20 + give, 102, 3)
      box(x, '#14181b', l + 20, f - 19 + give, 84, 1)
      box(x, '#a33a45', l + 16, f - 12, 98, 3)
      box(x, '#171b1e', l + 2, f - 30, 12, 30)
      box(x, '#9fb7a4', l + 4, f - 28, 8, 5)
      box(x, '#3a4247', l + 4, f - 20, 8, 1)
      box(x, '#3a4247', l + 4, f - 17, 8, 1)
      if (a > 0 && a < 1.4)
        for (let i = 0; i < 7; i++) {
          const y = f - 106 + (i % 3) * 25 + a * a * 130 + i * 3
          if (y < f - 2 && y > r.top) box(x, goods[i % 6], l + 8 + i * 18 + a * (i % 2 ? 4 : -4), y, 5, 7)
        }
      const c = Math.round(jump * 0.4)
      box(x, '#b9c4c8', l + 116, f - 18 - c, 12, 1)
      for (let i = 0; i < 4; i++) box(x, '#b9c4c8', l + 117 + i * 3, f - 18 - c, 1, 10)
      box(x, '#b9c4c8', l + 117, f - 13 - c, 11, 1)
      box(x, '#b9c4c8', l + 117, f - 8 - c, 11, 1)
      box(x, '#17140f', l + 118, f - 3 - c, 2, 3)
      box(x, '#17140f', l + 125, f - 3 - c, 2, 3)
      x.drawImage(sprites.gnome, l + 118, Math.round(f - 28 - c * 1.6))
    },
  },
  hotel: {
    walls(x, r) {
      stripes(x, r, '#43323c', '#3d2d37')
      box(x, '#5a4650', 0, r.floor - 52, r.w, 1)
      boards(x, r, '#2d2530', '#29212c')
    },
    live(x, r, t, a, hit, sink, jump) {
      const { left: l, floor: f } = r
      const high = r.top + Math.min(20, (f - r.top) * 0.14)
      // Art nobody chose, screwed to the wall, so it stays straight.
      box(x, '#8d8371', l + 12, high + 2, 34, 22)
      box(x, '#cfc4ae', l + 14, high + 4, 30, 18)
      box(x, '#7d8f92', l + 17, high + 8, 14, 9)
      box(x, '#a8604f', l + 27, high + 12, 13, 7)
      window_(x, l + 92, high, t)
      for (const side of [85, 111]) for (let i = 0; i < 3; i++) box(x, i % 2 ? '#6b2a35' : '#7d3440', l + side + i * 3, high - 4, 3, 46)
      box(x, '#2b1c18', l + 18, f - 40, 94, 38)
      box(x, '#3a2620', l + 20, f - 38, 90, 1)
      for (const side of [26, 76]) box(x, '#e9e4da', l + side, f - 31, 28, 10), box(x, '#cfc8bb', l + side, f - 23, 28, 2)
      const y = f - 20 + sink
      box(x, '#f0ebe1', l + 16, y, 98, 20 - sink)
      box(x, '#7d3440', l + 16, y + 7, 98, 13 - sink)
      box(x, '#652833', l + 16, y + 12, 98, 1)
      const on = !(a > 0 && a < 0.5 && Math.floor(a * 10) % 2)
      if (on) glow(x, l + 7, f - 32, 'rgba(255,214,150,.06)', 22, 6)
      box(x, '#2b1c18', l + 1, f - 20, 13, 20)
      box(x, '#b08a4a', l + 6, f - 13, 3, 1)
      box(x, '#b08a4a', l + 7, f - 28, 1, 8)
      box(x, on ? '#ffe0a6' : '#5f5a50', l + 3, f - 35, 9, 8)
      // Someone's suitcase
      const c = Math.round(jump * 0.5)
      box(x, '#8d6548', l + 116, f - 17 - c, 12, 16)
      box(x, '#6b4a34', l + 118, f - 17 - c, 1, 16)
      box(x, '#6b4a34', l + 125, f - 17 - c, 1, 16)
      box(x, '#2b1c18', l + 120, f - 20 - c, 4, 3)
      box(x, '#d8c48f', l + 121, f - 11 - c, 3, 3)
    },
  },
  office: {
    walls(x, r) {
      stripes(x, r, '#3a3d46', '#363942')
      tubes(x, r, '#dfe8e6')
      box(x, '#8b9094', 0, r.floor - 54, r.w, 1)
      boards(x, r, '#2c2f38', '#262932')
    },
    live(x, r, t, a, hit, sink, jump) {
      const { left: l, floor: f } = r
      const high = r.top + Math.min(17, (f - r.top) * 0.12)
      const give = sink > 1 ? 1 : 0
      box(x, '#8b9094', l + 10, high, 38, 26)
      box(x, '#d9dcda', l + 12, high + 2, 34, 22)
      ;[3, 5, 4, 9, 8, 13, 16].forEach((down, i) => box(x, '#a33a45', l + 15 + i * 4, high + 4 + down, 4, 2))
      box(x, '#16181c', l + 91, high + 2, 16, 16)
      box(x, '#d9dcda', l + 92, high + 3, 14, 14)
      box(x, '#16181c', l + 98, high + 5, 1, 6)
      box(x, '#16181c', l + 98, high + 10, 5, 1)
      box(x, '#8d6548', l + 16, f - 20 + give, 98, 4)
      box(x, '#6b4a34', l + 19, f - 16, 4, 16)
      box(x, '#6b4a34', l + 107, f - 16, 4, 16)
      box(x, '#55392a', l + 85, f - 16, 22, 13)
      box(x, '#c9b08a', l + 94, f - 12, 4, 1)
      const wag = Math.round(hit)
      box(x, '#5f9a6a', l + 4, f - 24 + wag, 3, 10)
      box(x, '#3d6e4a', l + 8, f - 28 + wag, 3, 14)
      box(x, '#5f9a6a', l + 1, f - 20, 3, 6)
      box(x, '#a33a45', l + 3, f - 13, 9, 13)
      box(x, '#a9cbd6', l + 118, f - 34, 10, 13)
      box(x, '#c9e3ea', l + 119, f - 32, 2, 9)
      box(x, '#dfe3e4', l + 117, f - 21, 12, 21)
      box(x, '#8b9094', l + 120, f - 17, 6, 4)
      for (let i = 0; i < 3; i++) box(x, '#eef8fb', l + 121 + i * 2, f - 23 - ((t * (a > 0 && a < 2 ? 1.6 : 0.5) + i * 0.33) % 1) * 10, 1, 1)
      if (a > 0 && a < 2.4)
        for (let i = 0; i < 9; i++)
          box(x, '#e8e6de', l + 62 + (i - 4) * (9 + a * 8) + Math.sin(a * 6 + i) * 3, Math.min(f, f - 24 - 60 * a * (1.05 - a * 0.62) + i * 2), 4, 3)
    },
  },
  park: {
    leaves: true,
    walls(x, r) {
      const { w, top, floor: f, left: l } = r
      const tall = f - top
      ;['#1b2c40', '#223549', '#2c4052', '#3a4d59'].forEach((c, i) => box(x, c, 0, top - 8 + (tall * i) / 4, w, tall / 4 + 10))
      for (let i = 0; i < w; i += 23) box(x, '#8fa3b0', i + ((i * 7) % 11), top + 10 + ((i * 13) % Math.round(tall * 0.4)), 1, 1)
      box(x, '#e9e2c8', l + 100, top + 16, 10, 10)
      box(x, '#1b2c40', l + 98, top + 14, 7, 8)
      // Trees far off, then a hedge
      for (let i = (l % 34) - 34, k = 0; i < w; i += 17, k++) {
        const h = 26 + ((k * 11) % 17)
        box(x, '#20352f', i, f - 12 - h, 20, h)
        box(x, '#20352f', i + 4, f - 17 - h, 12, 6)
      }
      box(x, '#274433', 0, f - 15, w, 15)
      for (let i = 0; i < w; i += 7) box(x, '#315540', i, f - 15 + ((i * 5) % 9), 4, 1)
      box(x, '#1e3325', 0, f, w, r.h - f)
      box(x, '#2b4a34', 0, f, w, 2)
      for (let i = 0; i < w * 3; i += 13) box(x, '#284430', (i * 7) % w, f + 6 + ((i * 11) % Math.max(8, r.h - f)), 1, 3)
    },
    live(x, r, t, a, hit, sink, jump) {
      const { left: l, floor: f, top } = r
      const on = !(a > 0 && a < 0.5 && Math.floor(a * 10) % 2)
      const tall = Math.min(74, f - top - 12)
      if (on) glow(x, l + 10, f - tall + 4, 'rgba(255,214,150,.06)', 30, 6)
      box(x, '#12181a', l + 9, f - tall, 3, tall)
      box(x, '#12181a', l + 6, f - 3, 9, 3)
      box(x, on ? '#ffe0a6' : '#5f5a50', l + 7, f - tall, 7, 8)
      box(x, '#12181a', l + 5, f - tall - 2, 11, 2)
      const y = f - 20 + sink
      for (const side of [28, 98]) {
        box(x, '#12181a', l + side, y - 14, 3, 15)
        box(x, '#12181a', l + side, y, 3, 20 - sink)
        box(x, '#12181a', l + side - 2, f - 2, 8, 2)
      }
      box(x, '#8d6548', l + 20, y - 15, 90, 4)
      box(x, '#8d6548', l + 20, y - 9, 90, 4)
      box(x, '#a67a58', l + 18, y, 94, 3)
      box(x, '#6b4a34', l + 18, y + 3, 94, 2)
      if (a > 0 && a < 4)
        for (let i = 0; i < 12; i++) {
          const drop = top + 2 + a * (16 + (i % 5) * 5) + i
          if (drop < f) box(x, i % 2 ? '#3f6f4c' : '#8f7a3c', l + 6 + i * 10 + Math.sin(a * 3 + i) * 5, drop, 3, 2)
        }
      // A bird that has had enough
      x.drawImage(sprites.bird, Math.round(l + 117 + (jump ? Math.sin(a * 40) : 0)), Math.round(f - 8 - jump * 1.3))
    },
  },
  mall: {
    walls(x, r) {
      const { w, top, floor: f, left: l } = r
      box(x, '#4a4640', 0, top, w, f - top)
      tubes(x, r, '#e8dcc0')
      const tall = Math.min(78, f - top - 14)
      // The floor above, and its railing
      const up = f - tall - 9
      if (up - top > 40) {
        box(x, '#3a3732', 0, top + 2, w, up - top - 2)
        for (let i = (l % 42) - 42, k = 0; i < w; i += 42, k++) {
          box(x, '#26292b', i + 4, up - 34, 34, 34)
          box(x, ['#8a6a35', '#7a3840', '#40566e'][((k % 3) + 3) % 3], i + 4, up - 39, 34, 6)
          box(x, '#4f4a3d', i + 8, up - 29, 12, 22)
        }
        for (let i = l % 6; i < w; i += 6) box(x, '#8b8378', i, up - 13, 1, 13)
        box(x, '#b9b2a3', 0, up - 14, w, 2)
        box(x, '#6b655b', 0, up, w, 6)
      }
      const signs = ['#b23a46', '#3f6f63', '#b58a3c', '#5b6f8f']
      for (let i = (l % 65) - 65, k = 0; i < w; i += 65, k++) {
        box(x, signs[k % 4], i + 3, f - tall, 59, 12)
        for (let j = 0; j < 6; j++) if ((j + k) % 5) box(x, '#f1e7d3', i + 14 + j * 6, f - tall + 4, 4, 4)
        box(x, '#1d2226', i + 3, f - tall + 12, 59, tall - 12)
        box(x, '#33404a', i + 6, f - tall + 15, 33, tall - 21)
        box(x, '#3f4f5b', i + 10, f - tall + 15, 4, tall - 21)
        box(x, '#33404a', i + 43, f - tall + 15, 16, tall - 15)
        box(x, '#9aa6a0', i + 45, f - 24, 1, 8)
        for (let j = 0; j < 3; j++) box(x, goods[(j + k * 2) % 6], i + 9 + j * 10, f - tall + 20, 7, 11 + ((j + k) % 2) * 3)
      }
      box(x, '#332f2b', 0, f, w, r.h - f)
      for (let i = l % 26; i < w; i += 26) box(x, '#3c3732', i, f, 13, 7), box(x, '#3c3732', i - 13, f + 7, 13, 7)
      box(x, '#26231f', 0, f, w, 1)
    },
    live(x, r, t, a, hit, sink, jump) {
      const { left: l, floor: f } = r
      const wag = Math.round(hit * 2)
      // A planter nobody has watered, with a bench around it
      for (const side of [16, 102]) {
        for (const [dx, up] of [[-6, 9], [-3, 15], [0, 19], [4, 14], [7, 8]]) box(x, dx % 2 ? '#4f8a5c' : '#386547', l + side + 5 + dx + (up > 12 ? wag : 0), f - 20 - up, 3, up)
        box(x, '#8b8378', l + side - 2, f - 20, 14, 20)
        box(x, '#a39a8d', l + side - 2, f - 20, 14, 2)
      }
      box(x, '#a67a58', l + 24, f - 20 + sink, 82, 4)
      box(x, '#6b4a34', l + 24, f - 16 + sink, 82, 2)
      for (const side of [34, 92]) box(x, '#1d2226', l + side, f - 14 + sink, 4, 14 - sink)
      // The mannequin keeps its pose and loses its head.
      const c = l + 116
      box(x, '#d9cfc0', c + 2, f - 22, 7, 2)
      box(x, '#b23a46', c, f - 21, 10, 11)
      box(x, '#d9cfc0', c - 1, f - 20, 2, 9)
      box(x, '#d9cfc0', c + 9, f - 20, 2, 5)
      box(x, '#2a3b52', c + 1, f - 10, 3, 9)
      box(x, '#2a3b52', c + 6, f - 10, 3, 9)
      box(x, '#1d2226', c - 1, f - 1, 12, 1)
      box(x, '#d9cfc0', c + 3 + (jump ? Math.round(Math.sin(a * 9) * 2) : 0), f - 29 - jump, 5, 6)
    },
  },
  school: {
    walls(x, r) {
      const { w, top, floor: f, left: l } = r
      box(x, '#5b5a48', 0, top, w, f - top)
      box(x, '#45503f', 0, f - 34, w, 34)
      box(x, '#2f382c', 0, f - 35, w, 1)
      tubes(x, r, '#f0ecd8')
      const high = top + Math.min(16, (f - top) * 0.12)
      const tall = Math.min(44, f - top - 50)
      box(x, '#8d6548', l + 12, high, 78, tall)
      box(x, '#1f3b31', l + 14, high + 2, 74, tall - 5)
      const chalk = '#c9d6cb'
      // 2 + 2 = 5
      const marks = { 2: ['111', '001', '111', '100', '111'], 5: ['111', '100', '111', '001', '111'], '+': ['000', '010', '111', '010', '000'], '=': ['000', '111', '000', '111', '000'] }
      ;[...'2+2=5'].forEach((key, n) => marks[key].forEach((row, j) => [...row].forEach((on, i) => on === '1' && box(x, chalk, l + 20 + n * 9 + i * 2, high + 7 + j * 2, 2, 2))))
      for (let i = 0; i < 3; i++) box(x, 'rgba(201,214,203,.35)', l + 20, high + 22 + i * 4, 40 - i * 9, 1)
      box(x, chalk, l + 74, high + tall - 4, 5, 1)
      for (let i = (l % 22) + l - Math.floor(l / 22) * 22 - 22; i < w; i += 22) {
        if (i > l - 12 && i < l + 132) continue
        box(x, '#4f6f86', i, f - 62, 20, 62)
        box(x, '#3b5569', i + 20, f - 62, 2, 62)
        for (let j = 0; j < 3; j++) box(x, '#3b5569', i + 5, f - 56 + j * 3, 10, 1)
        box(x, '#c3ccd4', i + 15, f - 32, 2, 4)
      }
      boards(x, r, '#3a2c1f', '#2f2319')
    },
    live(x, r, t, a, hit, sink, jump) {
      const { left: l, floor: f, top } = r
      const high = top + Math.min(16, (f - top) * 0.12)
      box(x, '#16181c', l + 99, high, 18, 18)
      box(x, '#e8e6de', l + 100, high + 1, 16, 16)
      box(x, '#16181c', l + 107, high + 4, 2, 6)
      box(x, '#16181c', l + 107, high + 8, a > 0 ? 2 : 6, a > 0 ? 6 : 2)
      const give = sink > 1 ? 1 : 0
      // Three desks pushed together
      for (let i = 0; i < 3; i++) {
        const d = l + 18 + i * 32
        box(x, '#b98c58', d, f - 20 + give, 30, 3)
        box(x, '#8a6540', d, f - 17 + give, 30, 2)
        box(x, '#8b9094', d + 3, f - 15, 2, 15)
        box(x, '#8b9094', d + 25, f - 15, 2, 15)
        box(x, '#5b6468', d + 5, f - 11, 20, 1)
      }
      // A globe on its stand
      const c = Math.round(jump * 0.7)
      box(x, '#6b4a34', l + 117, f - 4, 11, 4)
      box(x, '#b08a4a', l + 122, f - 8 - c, 2, 4)
      box(x, '#3f6fb5', l + 118, f - 19 - c, 10, 8)
      box(x, '#3f6fb5', l + 120, f - 21 - c, 6, 12)
      box(x, '#5f9a6a', l + 119 + (Math.floor(t * (a > 0 && a < 2 ? 8 : 1)) % 4), f - 18 - c, 4, 3)
      box(x, '#5f9a6a', l + 121 + (Math.floor(t * (a > 0 && a < 2 ? 8 : 1)) % 3), f - 14 - c, 3, 2)
      // An apple for somebody
      box(x, '#b23a46', l + 5, f - 6 - Math.round(jump * 0.4), 6, 6)
      box(x, '#5f9a6a', l + 8, f - 8 - Math.round(jump * 0.4), 2, 2)
      if (a > 0 && a < 2.4)
        for (let i = 0; i < 9; i++)
          box(x, '#e8e6de', l + 62 + (i - 4) * (9 + a * 8) + Math.sin(a * 6 + i) * 3, Math.min(f, f - 24 - 60 * a * (1.05 - a * 0.62) + i * 2), 4, 3)
    },
  },
  airport: {
    walls(x, r) {
      const { w, top, floor: f, left: l } = r
      box(x, '#3b4650', 0, top, w, f - top)
      tubes(x, r, '#dfe8e6')
      const tall = Math.min(56, f - top - 44)
      const y = f - 22 - tall
      box(x, '#16263a', 0, y, w, tall)
      box(x, '#26333f', 0, y + tall - 9, w, 9)
      for (let i = l % 16; i < w; i += 16) box(x, i % 3 ? '#ffd23e' : '#7fb0d8', i, y + tall - 6, 1, 1)
      // A plane that is not boarding
      box(x, '#d5dbde', l + 62, y + tall - 21, 62, 9)
      box(x, '#d5dbde', l + 58, y + tall - 19, 5, 6)
      box(x, '#b23a46', l + 114, y + tall - 34, 10, 14)
      box(x, '#d5dbde', l + 118, y + tall - 23, 12, 3)
      for (let i = 0; i < 9; i++) box(x, '#33404a', l + 69 + i * 5, y + tall - 18, 2, 2)
      box(x, '#9aa6a0', l + 82, y + tall - 13, 22, 3)
      box(x, '#16181c', l + 68, y + tall - 11, 3, 4)
      box(x, '#16181c', l + 104, y + tall - 11, 3, 4)
      for (let i = l % 44; i < w; i += 44) box(x, '#55626c', i, y, 2, tall)
      box(x, '#55626c', 0, y - 2, w, 2)
      box(x, '#55626c', 0, y + tall, w, 2)
      box(x, '#2b333a', 0, f, w, r.h - f)
      box(x, '#39434b', 0, f, w, 1)
      for (let i = l % 30; i < w; i += 30) box(x, '#333c44', i, f + 1, 1, r.h - f)
    },
    live(x, r, t, a, hit, sink, jump) {
      const { left: l, floor: f, top } = r
      // Every flight changes its mind when something lands.
      const wild = a > 0 && a < 1.6
      box(x, '#0f1316', l + 8, top + 6, 48, 25)
      for (let i = 0; i < 4; i++) {
        const k = wild ? Math.floor(a * 14) + i * 3 : i * 3
        box(x, '#ffd23e', l + 11, top + 9 + i * 5, 7 + (k % 3) * 3, 2)
        box(x, '#c3ccd4', l + 27, top + 9 + i * 5, 8 + (k % 2) * 3, 2)
        box(x, i === 1 || (wild && k % 2) ? '#d83a45' : '#5f9a6a', l + 44, top + 9 + i * 5, 8, 2)
      }
      // The carousel, and the same bags going round
      const y = f - 20 + (sink > 1 ? 1 : 0)
      for (let i = 0; i < 4; i++) {
        const at = ((t * 9 + i * 38) % 152) - 22
        const bag = Math.max(0, Math.min(at + 12, 124) - Math.max(at, 6))
        if (bag > 3) box(x, ['#8d6548', '#3f6f63', '#a33a45', '#5b6f8f'][i], l + Math.max(at, 6), y - 9 - (jump ? (i % 2) * 2 : 0), bag, 9)
      }
      box(x, '#14181b', l + 4, y, 122, 5)
      for (let i = 0; i < 15; i++) box(x, '#39434b', l + 4 + ((i * 8.2 + t * 9) % 121), y, 1, 5)
      box(x, '#9aa6a0', l + 2, y + 5, 126, 2)
      box(x, '#6d7a80', l + 4, y + 7, 122, f - y - 7)
      box(x, '#55626c', l + 4, f - 4, 122, 4)
    },
  },
  museum: {
    walls(x, r) {
      const { w, top, floor: f, left: l } = r
      box(x, '#4b2a2e', 0, top, w, f - top)
      box(x, '#3a2023', 0, f - 20, w, 20)
      box(x, '#5f383c', 0, f - 21, w, 1)
      box(x, '#6b4247', 0, top, w, 2)
      for (const at of [-70, 20, 86, 176])
        for (let y = top; y < f - 20; y++) {
          const half = Math.round((22 * (y - top)) / (f - 20 - top))
          box(x, 'rgba(255,226,170,.07)', l + at + 12 - half, y, half * 2, 1)
        }
      boards(x, r, '#2c201a', '#241a15')
    },
    live(x, r, t, a, hit, sink, jump) {
      const { left: l, floor: f, top } = r
      const high = top + Math.min(16, (f - top) * 0.12)
      // A serious portrait
      box(x, '#b08a4a', l + 14, high, 28, 34)
      box(x, '#1d2320', l + 17, high + 3, 22, 28)
      box(x, '#e6b08c', l + 24, high + 9, 8, 9)
      box(x, '#2b1c18', l + 23, high + 7, 10, 3)
      box(x, '#3a4f6b', l + 20, high + 19, 16, 12)
      // It looks at whatever just came in.
      const look = a > 0 ? 1 : 0
      box(x, '#16181c', l + 25 + look, high + 12, 1, 1)
      box(x, '#16181c', l + 29 + look, high + 12, 1, 1)
      // Modern art, no longer level
      tilted(x, 'modern' + (a > 0), l + 101, high + 2, 32, 24, a > 0 ? 0.2 : 0, (pen) => {
        box(pen, '#e8e2d2', 0, 0, 32, 24)
        box(pen, '#b23a46', 4, 4, 10, 16)
        box(pen, '#ffd23e', 16, 4, 12, 7)
        box(pen, '#2a4d85', 16, 13, 12, 7)
      })
      const y = f - 20
      box(x, '#d9d3c6', l + 20, y, 90, 4)
      box(x, '#b9b2a3', l + 24, y + 4, 82, 13)
      box(x, '#d9d3c6', l + 20, f - 3, 90, 3)
      box(x, '#b08a4a', l + 57, y + 7, 16, 6)
      for (const side of [4, 14]) box(x, '#b08a4a', l + side, f - 18, 2, 18), box(x, '#b08a4a', l + side - 2, f - 2, 6, 2)
      for (let i = 0; i < 8; i++) box(x, '#d83a45', l + 6 + i, f - 15 + Math.round(Math.sin((i / 8) * Math.PI) * 4 + Math.abs(hit) * 2), 1, 2)
      // A very old vase, for now
      box(x, '#b9b2a3', l + 116, f - 12, 12, 12)
      box(x, '#d9d3c6', l + 115, f - 13, 14, 2)
      const c = f - 13 - Math.round(jump * 0.6)
      const tip = jump ? Math.round(Math.sin(a * 18)) : 0
      box(x, '#3f6fb5', l + 120 + tip, c - 13, 5, 2)
      box(x, '#e8e2d2', l + 121 + tip, c - 11, 3, 2)
      box(x, '#e8e2d2', l + 118 + tip, c - 9, 9, 6)
      box(x, '#3f6fb5', l + 118 + tip, c - 7, 9, 2)
      box(x, '#e8e2d2', l + 120, c - 3, 5, 3)
    },
  },
}

/* One round, told on the floors below the first screen. The odd thing in the room on
   the photo floor is what gets photographed there, and it wins on the last one. */

// What each place has to photograph: the prompt it answers, what the player calls it,
// and the second at which it stands in the picture.
const finds = {
  house: [['Looks guilty'], 'The cat'],
  store: [['Somebody’s mom', 'bought this'], 'Garden gnome'],
  park: [['Would survive', 'the apocalypse'], 'This pigeon'],
  office: [['Required', 'but pointless'], 'Water cooler'],
  mall: [['Most likely', 'to be haunted'], 'Mannequin'],
  school: [['Should have', 'retired years ago'], 'Old globe'],
  hotel: [['Hard to explain', 'to the police'], 'Lost suitcase'],
  airport: [['Nobody would', 'steal it'], 'Same bag again', 2],
  museum: [['You’d break it', 'within a week'], 'Old vase'],
}
const nth = (k) => places[((k % places.length) + places.length) % places.length]
// The lettering is drawn on a grid: 11 pixels to a line and 7 to a letter. Browsers smudge
// letters this small, so each line is written 8 times as big and one pixel in 8 is kept.
const LETTER = 7
const write = (x, text, middle, y, color) => {
  const font = '88px Departure'
  if (!document.fonts || !document.fonts.check(font)) return
  const w = text.length * LETTER
  const c = bake(['text', color, text].join(), w, 15, (pen) => {
    const [, big] = sheet(w * 8, 15 * 8)
    big.font = font + ', monospace'
    big.fillStyle = color
    big.fillText(text, 0, 11 * 8)
    pen.drawImage(big.canvas, 0, 0, w, 15)
  })
  x.drawImage(c, Math.round(middle - w / 2), Math.round(y) - 11)
}
const PHOTO = { w: 32, h: 32 }
const photos = {}
function photoOf(name) {
  if (photos[name]) return photos[name]
  const [all, pen] = sheet(130, 130)
  const r = { w: 130, h: 130, top: 0, floor: 112, left: 0 }
  rooms[name].walls(pen, r)
  rooms[name].live(pen, r, finds[name][2] || 0, -1, 0, 0, 0)
  const [c, x] = sheet(PHOTO.w, PHOTO.h)
  x.drawImage(all, 98, 82, PHOTO.w, PHOTO.h, 0, 0, PHOTO.w, PHOTO.h)
  return (photos[name] = c)
}
// A photo with a white edge, `zoom` times its size, standing on `bottom`.
function print(x, name, middle, bottom, zoom, edge = '#f4efe6') {
  const w = PHOTO.w * zoom
  const h = PHOTO.h * zoom
  const left = Math.round(middle - w / 2)
  const top = Math.round(bottom - h - 2)
  box(x, 'rgba(0,0,0,.4)', left, top, w + 4, h + 4)
  box(x, edge, left - 2, top - 2, w + 4, h + 4)
  x.drawImage(photoOf(name), left, top, w, h)
  return top - 2
}
// Down through the ceiling at 0.3 s, there at 0.95 s, and up again at the end.
const fall = (e, high, rest) =>
  e < 0.3 ? high : e < 0.95 ? high + (rest - high) * ((e - 0.3) / 0.65) ** 2 : e < 5.5 ? rest : e < 6.7 ? rest - (rest - high) * ((e - 5.5) / 1.2) ** 1.6 : high
// What the room does `a` seconds after something lands in it.
function shock(a, gone) {
  const hit = a > 0 && a < 2 ? Math.exp(-a * 3.2) * Math.cos(a * 16) : 0
  return [hit, Math.round((a > 0 && !gone ? 3 : 0) + hit * 4), a > 0 && a < 0.75 ? Math.sin((a / 0.75) * Math.PI) * 26 : 0]
}
function cable(x, at, top, end) {
  for (let c = end; c > top - 17; c -= 5) {
    box(x, '#9aa6a0', at, c, 2, 3)
    box(x, '#66716c', at - 1, c + 3, 4, 1)
  }
}
const shade = (x, r) => box(x, 'rgba(10,12,13,.6)', 0, r.top, r.w, r.h)
const votes = [[1, 1.7], [0, 2.1], [1, 2.5], [2, 2.9], [1, 3.3]] // which photo, and when

// `e` is how far into the loop it is, and `k` counts the loops.
const shows = {
  prompt: {
    place: (k) => nth(k + 2),
    lands: 0.95,
    draw(x, r, e, k, sink) {
      const [lines] = finds[nth(k + 1)]
      const tall = lines.length * 13 + 15
      const y = Math.round(fall(e, r.top - 6, r.floor - 21)) + sink
      cable(x, r.left + 64, r.top, y - tall - 3)
      box(x, '#8d8371', r.left + 5, y - tall + 3, 124, tall)
      box(x, '#f1e7d3', r.left + 2, y - tall, 124, tall)
      lines.forEach((line, i) => write(x, line, r.left + 64, y - tall + 17 + i * 13, '#16130e'))
    },
  },
  photo: {
    place: (k) => nth(k + 1),
    aside: 50, // brings the odd thing to the middle
    lands: 2.3, // the flash startles it
    draw(x, r, e, k) {
      const name = nth(k + 1)
      const [, called] = finds[name]
      const middle = r.left + 114
      const near = Math.min(1, Math.max(0, (e - 0.4) / 1.3))
      const ease = near * near * (3 - 2 * near)
      if (e < 2.3) {
        // Looking around, and then there it is.
        const cx = middle - 36 * (1 - ease)
        const cy = r.floor - 14 - 34 * (1 - ease)
        const w = 30 - 9 * ease
        const h = 32 - 9 * ease
        for (const sx of [-1, 1])
          for (const sy of [-1, 1]) {
            box(x, '#f4efe6', cx + sx * w - (sx > 0 ? 8 : 0), cy + sy * h, 8, 2)
            box(x, '#f4efe6', cx + sx * w - (sx > 0 ? 2 : 0), cy + sy * h - (sy > 0 ? 6 : 0), 2, 8)
          }
        return
      }
      if (e > 2.5 && e < 6.6) {
        shade(x, r)
        const pop = e < 2.65 ? 1 : 2
        const bottom = r.floor - 14
        print(x, name, r.w / 2, pop === 1 ? bottom - 18 : bottom, pop)
        const typed = called.slice(0, Math.max(0, Math.floor((e - 2.9) * 16)))
        write(x, typed + (e > 2.8 && typed.length < called.length ? '_' : ''), r.w / 2, bottom + 15, '#ffd23e')
      }
      if (e < 2.7) box(x, `rgba(255,255,255,${Math.min(1, (2.7 - e) / 0.3)})`, 0, r.top, r.w, r.h)
    },
  },
  vote: {
    place: (k) => nth(k + 4),
    lands: 9,
    draw(x, r, e, k) {
      shade(x, r)
      const rest = r.top + Math.round((r.floor - r.top) * 0.6)
      for (let n = 0; n < 3; n++) {
        const middle = r.left + 21 + n * 44
        const late = e - n * 0.18
        const swing = late > 0.95 && late < 2 ? Math.round(Math.exp(-(late - 0.95) * 4) * Math.cos((late - 0.95) * 18) * 4) : 0
        const y = fall(e < 4 ? late : e, r.top - 6, rest) + swing
        const edge = print(x, nth(k + n), middle, y, 1, n === 1 && e > 3.8 ? colors.r : undefined)
        cable(x, middle - 1, r.top, edge - 3)
      }
      const got = [0, 0, 0]
      if (e < 5.6)
        for (const [n, at] of votes) {
          const mine = got[n]++
          if (e < at) continue
          const size = e < at + 0.12 ? 14 : 10
          box(x, '#b23a46', r.left + 21 + n * 44 + (mine - (n === 1 ? 1 : 0)) * 12 - size / 2, rest + 14 - size / 2, size, size)
        }
    },
  },
  win: {
    place: (k) => nth(k + 3),
    lands: 0.95,
    draw(x, r, e, k, sink, a) {
      const name = nth(k + 1)
      const y = Math.round(fall(e, r.top - 6, r.floor - 30)) + sink
      const top = print(x, name, r.left + 65, y, 2)
      cable(x, r.left + 64, r.top, top - 3)
      if (a < 0.5 || e > 5.5) return
      box(x, '#b23a46', r.left + 2, y, 126, 30)
      write(x, finds[name][1], r.left + 65, y + 12, '#fff6ea')
      write(x, '3 votes', r.left + 65, y + 25, '#fff6ea')
    },
  },
}

// Every canvas on the page: the first screen, and the floors below it.
const stages = new Map()
let timer = 0
let began = 0

// Whole device pixels for every drawn one, or the picture shimmers.
function measure(stage) {
  const { canvas, show } = stage
  const area = canvas.parentElement.getBoundingClientRect()
  if (area.bottom < 0 || area.top > innerHeight || !area.width) return false
  const sharp = devicePixelRatio || 1
  const scale = Math.max(1, Math.floor(Math.min(area.width / 130, area.height / (show ? 130 : 200)) * sharp)) / sharp
  const w = Math.ceil(area.width / scale)
  const h = Math.ceil(area.height / scale)
  const edge = (name, side, other) => {
    const el = canvas.parentElement.querySelector(name)
    const at = el && el.getBoundingClientRect()
    return at && at.height ? Math.round((at[side] - area.top) / scale) : other
  }
  const top = show ? 10 : edge('.logo', 'bottom', 0) + 6
  const floor = show ? h - 14 : edge('.foot', 'top', h)
  const { room } = stage
  if (room.w === w && room.h === h && room.top === top && room.floor === floor && canvas.width === w) return true
  stage.room = { w, h, top, floor, left: Math.floor((w - 130) / 2) - ((show && show.aside) || 0) }
  stage.walls = {}
  canvas.width = w
  canvas.height = h
  stage.pen.imageSmoothingEnabled = false // a new size turns it on again
  canvas.style.width = w * scale + 'px'
  canvas.style.height = h * scale + 'px'
  return true
}
function wallsOf({ walls, room, show }, name) {
  if (walls[name]) return walls[name]
  const [c, x] = sheet(room.w, room.h)
  const { w, top, left } = room
  rooms[name].walls(x, room)
  // Upstairs, in the dark
  box(x, '#0a0c0d', 0, 0, w, top)
  // Nothing comes through the ceiling where photos are taken.
  const hole = !show || show === shows.prompt || show === shows.win
  if (rooms[name].leaves) {
    for (let i = (left % 9) - 9, k = 0; i < w; i += 5, k++) {
      const low = (k * 7) % 5
      if (hole && i > left + 48 && i < left + 76) continue
      box(x, '#16281d', i, top - 7, 8, 7 + low)
      box(x, '#203a29', i + 2, top - 5 + low, 3, 2)
    }
    return (walls[name] = c)
  }
  for (let i = (left + 6) % 20; i < w; i += 20) box(x, '#13171a', i, 0, 4, top)
  box(x, '#39413f', 0, top - 5, w, 1)
  box(x, '#232a29', 0, top - 4, w, 4)
  if (!hole) return (walls[name] = c)
  box(x, '#0a0c0d', left + 57, top - 5, 17, 5)
  box(x, '#0a0c0d', left + 55, top - 4, 3, 2)
  box(x, '#0a0c0d', left + 73, top - 2, 3, 2)
  return (walls[name] = c)
}
function dust(x, r, a, rest) {
  if (a <= 0 || a >= 2.6) return
  const { left, top, floor } = r
  for (let i = 0; i < 34; i++) {
    const fade = 1 - a / 2.6
    if (i < 18) box(x, `rgba(214,204,186,${0.6 * fade})`, left + 65 + (i % 2 ? 1 : -1) * (30 + ((i * 17) % 42) * (1 - Math.exp(-a * 3))), rest + 3 - ((i * 7) % 16) * Math.min(1, a * 2) + a * 3, i % 3 ? 1 : 2, 1)
    else box(x, `rgba(190,200,190,${0.7 * fade})`, left + 56 + ((i * 11) % 20), Math.min(floor - 1, top + 1 + a * a * 90 + ((i * 13) % 20)), 1, i % 3 ? 1 : 2)
  }
}
function drawLetters(x, r, e, sink) {
  const { top, floor, left } = r
  const bottom = Math.round(fall(e, top - 6, floor - 21)) + sink
  for (const [color, off] of [['#8d8371', 2], ['#f1e7d3', 0]])
    letters.forEach((rows, n) => rows.forEach((row, j) => [...row].forEach((on, i) => {
      if (on === '1') box(x, color, left + 31 + n * 24 + i * 4 + off, bottom - 28 + j * 4 + off, 4, 4)
    })))
  return bottom
}
// `t` is seconds since the page opened, `at` the moment in the loop.
function draw(stage, t, at) {
  const { canvas, pen: x, room, show } = stage
  const { top, floor, left } = room
  const k = Math.floor(at / LOOP)
  const e = at - k * LOOP
  const name = show ? show.place(k) : nth(k)
  if (!show) for (const el of canvas.parentElement.querySelectorAll('.place')) if (el.textContent !== name) el.textContent = name
  // A keyboard leaves no height to fall through.
  if (floor - top < 60) return box(x, '#0a0c0d', 0, 0, room.w, room.h)
  const a = e - (show ? show.lands : 0.95) // seconds since it landed
  const [hit, sink, jump] = shock(a, e >= 5.6)
  x.drawImage(wallsOf(stage, name), 0, 0)
  x.save()
  x.beginPath()
  x.rect(0, top, room.w, room.h)
  x.clip()
  rooms[name].live(x, room, t, a, hit, sink, jump)
  const give = a > 0 && e < 5.5 ? sink : 0
  if (show) show.draw(x, room, e, k, give, a)
  const bottom = show ? 0 : drawLetters(x, room, e, give)
  x.restore()
  if (!show) cable(x, left + 64, top, bottom - 31)
  if (!show || show === shows.prompt || show === shows.win) dust(x, room, a, floor - 21)
}
function frame() {
  for (const canvas of stages.keys()) if (!canvas.isConnected) stages.delete(canvas)
  if (!stages.size) {
    clearInterval(timer)
    timer = 0
    return
  }
  if (document.hidden) return
  // Standing still, everything has already landed.
  const t = calm.matches ? 4 : performance.now() / 1000 - began
  for (const stage of stages.values())
    // Each floor starts a little after the one above, and rests while out of sight.
    if (measure(stage)) draw(stage, t, calm.matches ? t : stage.show ? t - stage.late : hurry(t))
}

// Called after every paint. Moving from home to the code keeps the same moment.
export function scene(all) {
  began = began || performance.now() / 1000
  let floors = 0
  for (const canvas of all) {
    const show = shows[canvas.dataset.show]
    if (!stages.has(canvas)) stages.set(canvas, { canvas, pen: canvas.getContext('2d'), show, late: show ? ++floors * 0.5 : 0, room: {}, walls: {} })
  }
  if (!timer && stages.size) timer = setInterval(frame, 50)
  frame()
}
addEventListener('resize', () => stages.size && frame())

/* The start of a round, on every phone at once. IRL smashes down through the floors,
   each floor carries one rule, and the last one is the room under the prompt. */
const ends = ['house', 'hotel', 'store', 'airport', 'school', 'museum']
const DROP = 0.45 // seconds to the first floor
const FALL = 0.6 // and from each floor to the next
let den = null
let denAt // says how many seconds into the start it is

// One storey, `tall` drawn pixels high, at the foot of a page of `h`.
function storey(name, w, h, tall) {
  const r = { w, h: tall, top: 6, floor: tall - 14, left: Math.floor((w - 130) / 2) }
  const c = document.createElement('canvas')
  c.width = w
  c.height = tall
  const x = c.getContext('2d')
  rooms[name].walls(x, r)
  box(x, '#0a0c0d', 0, 0, w, 6)
  box(x, '#39413f', 0, 1, w, 1)
  box(x, '#232a29', 0, 2, w, 4)
  return { name, r, c, y: h - tall, rest: h - tall + r.floor - 21 }
}
function build(canvas, round, rules) {
  const area = canvas.getBoundingClientRect()
  if (!area.width) return null // a phone on its side shows no room
  const sharp = devicePixelRatio || 1
  const scale = Math.max(1, Math.floor(Math.min(area.width / 130, area.height / 200) * sharp)) / sharp
  const w = Math.ceil(area.width / scale)
  const h = Math.ceil(area.height / scale)
  const end = ends[(round - 1) % ends.length]
  const key = [w, h, scale, end, rules].join()
  if (den.key === key) return den
  const above = rules > 1 ? ['store', 'office', 'museum'] : [ends[(round + 4) % ends.length]]
  // style.css leaves the same share free under the prompt.
  const low = Math.round(h * (area.height < 640 ? 0.3 : 0.36))
  Object.assign(den, { key, w, h, scale, pages: [...above.map((name) => storey(name, w, h, Math.round(h * 0.56))), storey(end, w, h, low)] })
  canvas.width = w
  canvas.height = h
  canvas.style.width = w * scale + 'px'
  canvas.style.height = h * scale + 'px'
  return den
}
function drawDen() {
  if (!den) return
  if (!den.canvas.isConnected) return void (den = null)
  const { at, length, round, rules } = denAt()
  const falling = at < length + 0.8
  if (falling && !calm.matches) requestAnimationFrame(drawDen)
  else den.timer = setTimeout(drawDen, 120)
  if (document.hidden) return
  const built = build(den.canvas, round, rules)
  if (!built) return
  const { canvas, pen: x, w, h, scale, pages } = built
  const last = pages.length - 1
  const step = (length - DROP) / last
  const stay = step - FALL
  const i = at >= length ? last : Math.max(0, Math.min(last - 1, Math.floor((at - DROP) / step)))
  const since = at - DROP - i * step // since it landed on this floor
  // Standing still, each floor just gives way to the next.
  const u = calm.matches || i === last ? 0 : Math.max(0, (since - stay) / FALL)
  const rest = (n) => n * h + pages[n].rest
  let y = rest(i)
  if (!calm.matches) {
    if (at < DROP) y = rest(0) * (Math.max(0, at) / DROP) ** 2
    else if (u) y += (rest(i + 1) - y) * u * u
    else if (i < last && since > stay - 0.3) y -= Math.sin(((since - stay + 0.3) / 0.3) * Math.PI) * 13
  }
  const shake = !calm.matches && since > 0 && since < 0.5 ? Math.round(Math.exp(-since * 8) * Math.cos(since * 50) * 4) : 0
  const cam = Math.round((i + u * u) * h) + shake
  const words = canvas.parentElement.querySelector('.strip')
  if (words) {
    words.style.transform = `translateY(${-cam * scale}px)`
    ;[...words.children].forEach((el, n) => (el.style.top = n * h * scale + 'px'))
    words.dataset.on = ''
  }
  box(x, '#0a0c0d', 0, 0, w, h)
  const seconds = calm.matches ? 4 : performance.now() / 1000
  pages.forEach((page, n) => {
    const { name, r, c } = page
    const top = n * h + page.y - cam
    if (top > h || top + r.h < -20) return
    const a = calm.matches ? 9 : at - DROP - n * step
    const gone = n < last && a > stay && !calm.matches
    const [hit, sink, jump] = shock(a, gone)
    const mid = r.left + 65
    x.save()
    x.translate(0, top)
    x.drawImage(c, 0, 0)
    x.beginPath()
    x.rect(0, 6, w, r.h)
    x.clip()
    rooms[name].live(x, r, seconds, a, hit, sink, jump)
    x.restore()
    // The holes it leaves, above and then below.
    if (a > -0.25) box(x, '#0a0c0d', mid - 37, top, 76, 6)
    if (gone) box(x, '#0a0c0d', mid - 39, top + r.floor, 80, 14)
    x.save()
    x.translate(0, top)
    dust(x, r, a, r.floor - 21)
    x.restore()
    if (gone && a < stay + 1)
      for (let k = 0; k < 26; k++) {
        const b = a - stay
        box(x, ['#3a2418', '#8d8371', '#55474a', '#b58a3c'][k % 4], mid + (k % 2 ? 1 : -1) * (6 + ((k * 11) % 34)) * (1 + b * 1.6), top + r.floor + b * b * 330 - ((k * 13) % 22) * b * 6, 2 + (k % 3), 2)
      }
  })
  const sink = u || at < DROP ? 0 : shock(calm.matches ? 9 : since, false)[1]
  const bottom = Math.round(y - cam) + sink
  for (const [color, off] of [['#8d8371', 2], ['#f1e7d3', 0]])
    letters.forEach((rows, n) => rows.forEach((row, j) => [...row].forEach((on, k) => {
      if (on === '1') box(x, color, pages[0].r.left + 31 + n * 24 + k * 4 + off, bottom - 28 + j * 4 + off, 4, 4)
    })))
}
// Called after every paint, with the canvas behind the start or the prompt, if any.
export function descend(canvas, moment) {
  denAt = moment
  if (den && den.canvas === canvas) return
  if (den) clearTimeout(den.timer)
  den = canvas ? { canvas, pen: canvas.getContext('2d') } : null
  drawDen()
}
