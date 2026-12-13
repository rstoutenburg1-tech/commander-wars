import { TEAM_BEASTS, teamBeast, teamHex } from './team-palette';
import type { HeraldicBeast as HeraldicBeastType } from './heraldry';

export interface TitleBannerIdentity {
  beast: HeraldicBeastType;
  color: string;
}
/** Returns the approved beast and cloth colour shown for a team in title art. */
export function titleBannerIdentity(team: number): TitleBannerIdentity {
  const index = Number.isInteger(team) && team >= 0 && team < TEAM_BEASTS.length ? team : 0;
  return { beast: teamBeast(index), color: teamHex(index) };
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
