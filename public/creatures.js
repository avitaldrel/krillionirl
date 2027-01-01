// Twelve deep-sea creatures for players who skip the selfie. Each is two or three
// flat colors, drawn to survive at 28px on dark navy. `creature(n)` returns inline SVG.

const dark = '#04101f'
// A dot eye under a heavy lid: unimpressed, which is most of the joke.
const eye = (x, y, r, lid, white = '#f4fbff') =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${white}"/><circle cx="${x}" cy="${y + r * 0.2}" r="${r * 0.5}" fill="${dark}"/>` +
  (lid ? `<path d="M${x - r - 1} ${y - r * 0.15}a${r + 1} ${r + 1} 0 0 1 ${2 * r + 2} 0z" fill="${lid}"/>` : '')
const line = (d, color, width = 4) =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`
const fill = (d, color) => `<path d="${d}" fill="${color}"/>`

const drawings = [
  [
    'Anglerfish',
    fill('M50 40l12-11v24z', '#8f6bff') +
      fill('M4 40C4 25 16 18 30 18c15 0 24 10 24 22S44 61 30 61C15 61 4 54 4 40z', '#8f6bff') +
      fill('M4 38h28c0 11-7 17-15 17C9 55 4 48 4 38z', dark) +
      fill('M6 38h5l-2.5 7zM14 38h5l-2.5 8zM22 38h5l-2.5 7zM9 53l2.5-6 3 8zM18 55l2.5-7 3 5z', '#f4fbff') +
      eye(34, 30, 5, '#6a45e0') +
      line('M30 19C30 7 21 4 13 8', '#8f6bff', 3) +
      `<circle cx="10" cy="11" r="6" fill="#ffe14d"/>`,
  ],
  [
    'Jellyfish',
    line('M18 34c-5 8 4 12-1 24M28 36c-4 8 4 14 0 25M38 36c4 8-4 14 0 25M47 34c5 8-4 12 1 24', '#ff9fce', 4) +
      fill('M6 36C6 17 17 5 32 5s26 12 26 31c-4 4-8 4-11 0-4 5-9 5-12 0h-6c-3 5-8 5-12 0-3 4-7 4-11 0z', '#ff4f9a') +
      line('M17 22c2-5 5-8 10-9', '#ffd0e6', 4),
  ],
  [
    'Goblin shark',
    fill('M2 15l28-1L41 2l5 15c3 2 6 4 8 6l8-13-2 20 2 21-11-11c-4 5-9 8-15 9l-5 13-7-12c-5-1-9-6-10-13-3-4-6-9-12-22z', '#a9bdd3') +
      fill('M9 30h17l-4 17C14 47 9 40 9 30z', '#ff4f9a') +
      fill('M10 30h4.5l-2.2 7zM15.5 30H20l-2.2 7zM12.5 43l3-6 2 9zM18 47l1.5-8 3.5 7z', '#f4fbff') +
      eye(28, 23, 4.5, '#6f88a3') +
      line('M39 27v9M45 27v8', '#3d5570', 3),
  ],
  [
    'Octopus',
    line('M18 38C18 50 6 46 5 56M26 42c0 10-8 10-8 18M38 42c0 10 8 10 8 18M46 38c0 12 12 8 13 18', '#ff7a4d', 6) +
      fill('M12 24C12 11 21 3 32 3s20 8 20 21c0 8-5 10-5 18 0 6-30 6-30 0 0-8-5-10-5-18z', '#ff7a4d') +
      eye(24, 31, 6, '#d6512a') +
      eye(40, 31, 6, '#d6512a'),
  ],
  [
    'Gulper eel',
    line('M26 31C44 32 46 46 54 46s8-12 2-14', '#2fd6a3', 6) +
      fill('M34 27C26 14 14 8 4 10l14 21L8 58c16-1 26-11 28-24z', '#2fd6a3') +
      fill('M8 14l15 17-11 22C22 50 29 42 30 32 27 23 18 16 8 14z', '#b3186a') +
      eye(20, 14, 5.5, '#1c9a78'),
  ],
  [
    'Nautilus',
    line('M14 42c-4 3-5 7-10 8M17 47c-3 4-3 8-7 11M24 49c-2 4-1 8-4 12', '#ff9d7a', 5) +
      `<circle cx="37" cy="29" r="25" fill="#f6ead2"/>` +
      fill('M29 5.3c5-1.7 9-1.7 13-.8L39 20zM50 8c5 3 8 7 10 12L45 23zM62 29c0 6-2 11-5 15L45 30z', '#d2503a') +
      `<circle cx="38" cy="28" r="6" fill="#d2503a"/>` +
      fill('M12 27c-4 13 2 25 16 27 5-4 7-11 5-18-9 1-16-2-21-9z', '#ff9d7a') +
      eye(22, 41, 5.5, '#d2503a'),
  ],
  [
    'Blobfish',
    fill('M4 44c0-4 4-6 7-8C11 18 20 8 32 8s21 10 21 28c3 2 7 4 7 8 0 9-12 13-28 13S4 53 4 44z', '#ffb0b8') +
      fill('M26 30c0-5 12-5 12 0 0 5 4 6 4 11 0 9-20 9-20 0 0-5 4-6 4-11z', '#f0788c') +
      line('M16 53c6-5 26-5 32 0', '#8c2944', 3.5) +
      `<circle cx="20" cy="28" r="3.5" fill="${dark}"/><circle cx="44" cy="28" r="3.5" fill="${dark}"/>`,
  ],
  [
    'Yeti crab',
    line('M20 46L8 54M24 50l-8 10M44 46l12 8M40 50l8 10', '#f4fbff', 4) +
      line('M20 40C10 40 8 32 11 24M44 40c10 0 12-8 9-16', '#f4fbff', 7) +
      fill('M12 26C3 22 3 9 10 3l2 10 7-8c4 8 2 18-7 21zM52 26c9-4 9-17 2-23l-2 10-7-8c-4 8-2 18 7 21z', '#ffc93d') +
      fill('M15 42c0-9 7-14 17-14s17 5 17 14-7 13-17 13-17-4-17-13z', '#f4fbff') +
      `<circle cx="26" cy="40" r="3" fill="${dark}"/><circle cx="38" cy="40" r="3" fill="${dark}"/>` +
      line('M27 48h10', dark, 2.5),
  ],
  [
    'Manta ray',
    line('M32 44c0 8 2 12 8 17', '#3f8cff', 3) +
      fill('M25 10l2 8h10l2-8c4 3 4 7 3 10 8 3 16 11 20 24-10-5-17-3-22 2-4 4-12 4-16 0-5-5-12-7-22-2 4-13 12-21 20-24-1-3-1-7 3-10z', '#3f8cff') +
      fill('M22 27c4 3 6 7 6 12-5-1-8-5-6-12zM42 27c-4 3-6 7-6 12 5-1 8-5 6-12z', '#dcecff'),
  ],
  [
    'Sea urchin',
    line(
      Array.from({ length: 14 }, (_, i) => {
        const a = (i / 14) * 2 * Math.PI + 0.2
        const long = i % 2 ? 29 : 25
        return `M32 32L${(32 + long * Math.cos(a)).toFixed(1)} ${(32 + long * Math.sin(a)).toFixed(1)}`
      }).join(''),
      '#c95cff',
      4
    ) +
      `<circle cx="32" cy="32" r="17" fill="#c95cff"/>` +
      eye(32, 32, 9, '#8a28c4'),
  ],
  [
    'Barreleye',
    fill('M44 36l18-14-3 16 3 15z', '#3a9c98') +
      fill('M4 40c0-6 6-8 12-8h28c6 0 8 4 8 8 0 9-10 16-24 16S4 50 4 40z', '#3a9c98') +
      fill('M8 33C9 18 18 9 30 9s19 10 19 24z', '#bff3ff') +
      fill('M17 33V21a5.5 5.5 0 0 1 11 0v12zM31 33V21a5.5 5.5 0 0 1 11 0v12z', '#0f9d58') +
      `<circle cx="22.5" cy="20" r="3" fill="${dark}"/><circle cx="36.5" cy="20" r="3" fill="${dark}"/>` +
      line('M6 44h8', dark, 3),
  ],
  [
    'Giant squid',
    line('M20 44c0 7-9 7-9 16M28 46c0 7-4 9-4 15M36 46c0 7 4 9 4 15M44 44c0 7 9 7 9 16', '#ff5a52', 5) +
      fill('M32 1c8 5 16 12 20 20l-7 3v20c0 6-26 6-26 0V24l-7-3C16 13 24 6 32 1z', '#ff5a52') +
      eye(32, 33, 9, '#c22f38', '#ffe14d'),
  ],
]

export const names = drawings.map(([name]) => name)
export const creature = (n) => {
  const [, shapes] = drawings[Math.abs(Math.trunc(n) || 0) % drawings.length]
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false">${shapes}</svg>`
}
