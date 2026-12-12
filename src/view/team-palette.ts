/**
 * Single source for presentation team tint. A future per-model team-mask texture
 * (white = team cloth) will multiply by teamClothColor. This stays independent
 * of three.js so game and tooling tests can import it directly.
 */
export const TEAM_HEXES = ['#3FA9F5', '#D7263D', '#F2B630', '#8E3FD9'] as const;
export const TEAM_BEASTS = ['hawk', 'wolf', 'lion', 'stag'] as const;
export const BONE_TRIM = '#E8E2D4';
export const NEUTRAL_STEEL = '#9AA3AD';
export const INSET_BLACK = '#16181B';

export type TeamIndex = 0 | 1 | 2 | 3;
export type HeraldicBeast = typeof TEAM_BEASTS[number];

export const TEAM_PALETTE = [
  { name: 'Azure', cloth: TEAM_HEXES[0], trim: BONE_TRIM, beast: TEAM_BEASTS[0] },
  { name: 'Crimson', cloth: TEAM_HEXES[1], trim: BONE_TRIM, beast: TEAM_BEASTS[1] },
  { name: 'Amber', cloth: TEAM_HEXES[2], trim: BONE_TRIM, beast: TEAM_BEASTS[2] },
  { name: 'Violet', cloth: TEAM_HEXES[3], trim: BONE_TRIM, beast: TEAM_BEASTS[3] },
] as const;

export function teamHex(team: number): string {
  return TEAM_HEXES[team as TeamIndex] ?? TEAM_HEXES[0];
}

export function teamBeast(team: number): HeraldicBeast {
  return TEAM_BEASTS[team as TeamIndex] ?? TEAM_BEASTS[0];
}

export function teamClothColor(team: number | null | undefined): string {
  return team === null || team === undefined ? NEUTRAL_STEEL : teamHex(team);
}

/** WCAG relative luminance for a six-digit sRGB hex colour. */
export function relativeLuminance(hex: string): number {
  const match = /^#?([\da-f]{6})$/i.exec(hex);
  if (!match) throw new RangeError(`Expected a six-digit sRGB hex colour, got "${hex}"`);
  const [red, green, blue] = [0, 2, 4].map(offset => parseInt(match[1].slice(offset, offset + 2), 16) / 255);
  const linear = (channel: number) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
}
