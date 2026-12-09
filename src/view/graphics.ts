import { TEAMS, type Building, type Kind } from '../game/config';
import characterProps from './character-props.json';

export type AssetChoice = { asset: string; procedural: boolean; scale?: number; props?: string[] };

export const GATE_ASSETS = { wall: 'wall', gate: 'gate' } as const;
export function characterPropNodes(kind: Kind): string[] {
  const asset = CHARACTER[kind]?.asset;
  const nodes = (characterProps as Record<string, Record<string, string[]>>)[asset]?.[kind];
  return nodes ? [...nodes] : [];
}

const CHARACTER: Record<string, AssetChoice> = {
  footman: { asset: 'character_knight', procedural: false, props: ['sword', 'round_shield'] },
  archer: { asset: 'character_rogue_hooded', procedural: false, props: ['crossbow'] },
  musketeer: { asset: 'character_rogue', procedural: false, props: ['procedural_musket'] },
  hero: { asset: 'character_barbarian', procedural: false, scale: 1.35, props: ['axe', 'cape', 'crown_trim'] },
  knight: { asset: 'character_knight', procedural: false, props: ['2h_sword', 'cape'], scale: 1.08 },
  boss: { asset: 'character_knight', procedural: false, scale: 3, props: ['2h_sword'] },
  base: { asset: 'building_castle', procedural: false },
  gate: { asset: 'wall_straight_gate', procedural: false },
};

const BUILDINGS: Record<Building, string> = {
  base: 'building_castle', barracks: 'building_barracks', crafting: 'building_blacksmith',
  goldmine: 'building_mine', forest: 'building_lumbermill', quarry: 'building_tower_base',
};

export function assetForKind(kind: Kind): AssetChoice { return CHARACTER[kind]; }
export function assetForBuilding(building: Building, level: number, claimedOutpost = false): AssetChoice {
  if (building === 'base' && claimedOutpost) return { asset: 'building_tower_A', procedural: false, props: level > 1 ? ['tier_flags'] : [] };
  if (level === 0 && building !== 'base') return { asset: 'building_scaffolding', procedural: false };
  if (building === 'base' && level === 0) return { asset: 'building_tower_A', procedural: false };
  return { asset: BUILDINGS[building], procedural: false, props: level > 1 ? ['tier_flags', 'tier_towers'] : [] };
}

export type AnimationInput = { moving: boolean; attacking: boolean; attackKind?: string; hit: boolean; dead: boolean; combatStyle: 'melee' | 'ranged'; twoHanded?: boolean };
export function animationClip(state: AnimationInput): string {
  if (state.dead) return 'Death_A';
  if (state.hit) return 'Hit_A';
  if (state.attacking) {
    if (state.attackKind === 'boss-warning') return 'Idle';
    if (state.attackKind === 'boss-smash' || state.twoHanded) return '2H_Melee_Attack_Slice';
    if (state.attackKind === 'spell' || ['rally', 'wind', 'cleave', 'warcry', 'standfast', 'ultimate'].includes(state.attackKind ?? '')) return 'Spellcast_Shoot';
    return ['ranged', 'arrow', 'shot'].includes(state.attackKind ?? '') || state.combatStyle === 'ranged' ? '1H_Ranged_Shoot' : '1H_Melee_Attack_Chop';
  }
  return state.moving ? 'Running_A' : 'Idle';
}

export type HorseAnimationInput = { moving: boolean; speed: number; attacking: boolean; hit: boolean; dead: boolean; attackStyle?: 'kick' | 'headbutt' };
/** Both the KayKit unit facing convention and Horse.gltf use +Z as forward. */
export const HORSE_MODEL_SCALE = 0.43;
export const HORSE_YAW_CORRECTION = 0;
export function horseAnimationClip(state: HorseAnimationInput): string {
  if (state.dead) return 'Death';
  if (state.hit) return 'Idle_HitReact1';
  if (state.attacking) return state.attackStyle === 'kick' || state.attackStyle === 'headbutt' ? `Attack_${state.attackStyle === 'kick' ? 'Kick' : 'Headbutt'}` : state.speed >= 4.8 ? 'Attack_Kick' : 'Attack_Headbutt';
  if (state.moving) return state.speed >= 4.8 ? 'Gallop' : 'Walk';
  return 'Idle';
}

export const QUALITY = {
  low: { pixelRatio: 0.75, shadows: false, shadowMap: 0, particles: 0.55, decorDistance: 110, distantAnimationRate: 0.5 },
  medium: { pixelRatio: 1, shadows: true, shadowMap: 1024, particles: 1, decorDistance: 180, distantAnimationRate: 0.5 },
  high: { pixelRatio: 1.5, shadows: true, shadowMap: 2048, particles: 1.5, decorDistance: 280, distantAnimationRate: 1 },
} as const;

export function teamColour(team: number): string { return TEAMS[team]?.color ?? TEAMS[0].color; }
