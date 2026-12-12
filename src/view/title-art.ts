import { TEAM_BEASTS, TEAM_HEXES, type TeamIndex } from './team-palette';

export type HeraldicBeast = typeof TEAM_BEASTS[number];

export interface TitleBannerIdentity {
  beast: HeraldicBeast;
  color: string;
}

/** Returns the approved beast and cloth colour shown for a team in title art. */
export function titleBannerIdentity(team: number): TitleBannerIdentity {
  const index: TeamIndex = Number.isInteger(team) && team >= 0 && team < TEAM_BEASTS.length ? team as TeamIndex : 0;
  return { beast: TEAM_BEASTS[index], color: TEAM_HEXES[index] };
}

/** The unlit, untonemapped title cloth keeps this team hue through the warm scene grade. */
export function titleBannerClothColor(team: number): string {
  return titleBannerIdentity(team).color;
}

export interface TitleBannerBounds {
  left: number;
  right: number;
  center: number;
  scale: number;
}

/** Places four tall banners in the clear viewport lane to the right of the title panel. */
export function computeTitleBannerLayout(viewportWidth: number, viewportHeight: number, panelRight: number, margin = 24): TitleBannerBounds[] {
  const count = TEAM_BEASTS.length;
  const unit = Math.max(1, viewportHeight) / 20;
  const baseWidth = 2.45 * unit;
  const leftEdge = Math.max(0, Math.min(viewportWidth - margin, panelRight + margin));
  const rightEdge = Math.max(leftEdge, viewportWidth - margin);
  const slotWidth = (rightEdge - leftEdge) / count;
  const scale = Math.max(0.05, Math.min(1, slotWidth * 0.72 / baseWidth));
  const width = baseWidth * scale;
  return Array.from({ length: count }, (_, index) => {
    const center = leftEdge + slotWidth * (index + 0.5);
    return { left: center - width / 2, right: center + width / 2, center, scale };
  });
}

export interface BeastEmblemPaths {
  silhouette: string;
  details: readonly string[];
}

const BEAST_DRAWINGS: Record<HeraldicBeast, BeastEmblemPaths> = {
  hawk: {
    silhouette: 'M47 43 C34 33 19 22 4 15 L15 39 4 33 24 58 43 53 50 67 56 54 75 57 97 34 83 40 91 18 59 38 56 31 51 35 Z M50 43 C54 35 59 30 66 28 L74 30 82 36 73 39 66 45 58 43 Z M47 50 L41 73 50 65 58 73 55 50 Z',
    details: ['M41 40 L18 25 33 46 Z', 'M58 39 L81 25 69 44 Z', 'M65 32 C67 30 69 31 69 33 C69 35 67 36 65 35 Z'],
  },
  wolf: {
    silhouette: 'M18 69 L18 30 L32 42 L38 13 L55 32 L70 30 L79 37 L94 45 L83 51 L97 57 L82 62 L75 76 L62 71 L52 89 L41 72 L28 76 Z',
    details: ['M62 43 C65 40 69 41 70 44 C69 47 65 47 62 45 Z', 'M72 57 L91 60 79 65 69 62 Z', 'M28 48 L39 55 33 57 Z'],
  },
  lion: {
    silhouette: 'M50 7 L61 22 78 15 77 33 94 42 82 54 90 69 70 70 63 89 50 78 36 91 30 72 9 70 18 53 5 42 24 32 22 14 40 21 Z M44 34 C52 29 62 34 67 41 L76 46 69 54 72 63 60 69 51 64 41 69 34 61 38 53 30 47 Z',
    details: ['M42 43 C46 39 50 40 51 44 C50 47 46 47 42 45 Z', 'M61 43 C65 40 69 42 69 46 C67 48 63 47 61 45 Z', 'M50 52 L58 54 54 59 48 57 Z', 'M42 61 Q50 67 61 61 L58 65 Q50 70 44 65 Z'],
  },
  stag: {
    silhouette: 'M41 39 L32 29 30 13 24 25 17 7 17 28 7 21 13 40 29 52 35 45 38 63 44 78 50 89 56 78 62 63 65 45 71 52 87 40 93 21 83 28 83 7 76 25 70 13 68 29 59 39 56 33 50 39 44 33 Z',
    details: ['M39 51 C42 48 45 49 46 52 C45 55 41 55 39 53 Z', 'M55 51 C58 48 61 49 62 52 C61 55 57 55 55 53 Z', 'M47 64 L50 61 53 64 50 68 Z'],
  },
};

export function beastEmblemPaths(beast: HeraldicBeast): BeastEmblemPaths {
  return BEAST_DRAWINGS[beast];
}

/** Project-drawn heraldic silhouettes shared by the lobby icons and banner atlas. */
export function beastEmblemSvg(beast: HeraldicBeast): string {
  const drawing = beastEmblemPaths(beast);
  return `<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false"><path d="${drawing.silhouette}" fill="#E8E2D4" stroke="#16181B" stroke-width="2.5" stroke-linejoin="round"/>${drawing.details.map(path => `<path d="${path}" fill="#16181B"/>`).join('')}</svg>`;
}
