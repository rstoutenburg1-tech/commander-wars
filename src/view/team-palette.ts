/** UI and world-view colours from the approved art bible; gameplay colours stay in TEAMS. */
export const TEAM_HEXES = ['#3FA9F5', '#D7263D', '#F2B630', '#8E3FD9'] as const;
export const TEAM_BEASTS = ['hawk', 'wolf', 'lion', 'stag'] as const;
export const BONE_TRIM = '#E8E2D4';

export type TeamIndex = 0 | 1 | 2 | 3;

export function teamHex(team: number): string {
  return TEAM_HEXES[team as TeamIndex] ?? TEAM_HEXES[0];
}
