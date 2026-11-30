export type BallKind = 'ball' | 'fluted' | 'striped' | 'ridged' | 'bubble'

// Weighted ball mixes; a campaign picks one (ball_theme), a screen can override it with ?theme=.
export const THEMES: Record<string, [color: string, kind: BallKind, weight: number][]> = {
  // Jewellery-window mix; the screen maps each colour to a finish (pearl, polished gold,
  // mirror chrome, brushed champagne, black onyx).
  studio: [
    ['#f1ebdf', 'ball', 36], // pearl
    ['#c8a46a', 'ball', 24], // polished gold
    ['#dcdde0', 'ball', 20], // mirror chrome
    ['#cdbb98', 'ball', 10], // brushed champagne
    ['#24211d', 'ball', 6], // black onyx
    ['#c8a46a', 'fluted', 4], // fluted gold
  ],
  neon: [
    ['#e5342b', 'ball', 22], // red
    ['#e45bd4', 'ball', 13], // magenta
    ['#a05cf0', 'ball', 9], // violet
    ['#2f58e6', 'ball', 10], // blue
    ['#f1f0f5', 'ball', 10], // white
    ['#d9a63d', 'ball', 5], // gold
    ['#b6d64a', 'ball', 3], // lime
    ['#ffffff', 'striped', 9],
    ['#e4e6ec', 'ridged', 9],
    ['#e4e6ec', 'bubble', 10],
  ],
  pastel: [
    ['#dcdeb9', 'ball', 18], // celadon
    ['#e5d46c', 'ball', 17], // butter
    ['#a2c25e', 'ball', 13], // lime
    ['#5e9dd5', 'ball', 11], // sky
    ['#dd86c1', 'ball', 11], // pink
    ['#b3d4e1', 'ball', 10], // aqua
    ['#efefea', 'ball', 12], // white
    ['#ecebe6', 'fluted', 5],
    ['#a9abae', 'fluted', 3],
  ],
  silver: [
    ['#b4b8be', 'ball', 52],
    ['#ede8dc', 'ball', 28],
    ['#e6d38e', 'ball', 14],
    ['#ecebe6', 'fluted', 6],
  ],
}

export const isTheme = (v: unknown): v is string => typeof v === 'string' && Object.prototype.hasOwnProperty.call(THEMES, v)
