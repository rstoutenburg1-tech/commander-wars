import type { Balance } from '../balance';
import { cloneDefinition, deepFreeze, type World } from '../core';

export type UnitCategory = 'troop' | 'hero' | 'boss' | 'structure-unit';
export type AttackStyle = 'melee' | 'ranged' | 'variable' | 'none';
export interface UnitDefinition {
  id: string;
  category: UnitCategory;
  /** Collision footprint around a static building Unit, in world units. */
  footprint?: { halfWidth: number; halfDepth: number };
  statsKey: string;
  trainable: boolean;
  attack: { style: AttackStyle; projectile?: 'arrow' | 'shot' };
  model: {
    type: 'character' | 'keep' | 'gate';
    asset: string;
    variantAssets?: { open: string; closed: string };
    scale?: number;
    props?: string[];
    visibleProps?: string[];
    weapon?: 'bow' | 'musket' | 'sword';
    twoHanded?: boolean;
    shadowRadius?: number;
    discScale?: number;
    healthBarWidth?: number;
    ringScale?: number;
    attackDuration?: number;
    hitFrame?: number;
    bodyBob?: number;
    legSwing?: number;
    strikeLunge?: number;
    bossArmStrike?: number;
    shadowHeight?: number;
    rotateWithFacing?: boolean;
  };
  hud: { name: string; portrait: string; role: string; noun?: string; plural?: string; claimedTerritoryLabel?: string; claimedTerritoryLabelHeight?: number };
  flags: {
    canGarrison: boolean;
    rangedTroop: boolean;
    aiGarrison?: boolean;
    mounted?: boolean;
    frontline?: boolean;
    cavalry?: boolean;
    hero?: boolean;
    boss?: boolean;
    keep?: boolean;
    gate?: boolean;
    initialRecruit?: boolean;
  };
  /** Named Balance tuning path for troop unlock requirements, when needed. */
  unlock?: 'musketeerBarracksTier' | 'knightBarracksTier';
}

export const UNIT_DEFINITION_DATA = {
  hero: { id: 'hero', category: 'hero', statsKey: 'hero', trainable: false, attack: { style: 'variable' }, model: { type: 'character', asset: 'character_barbarian', scale: 1.35, props: ['axe', 'cape', 'crown_trim'], visibleProps: ['1H_Axe', 'Barbarian_Cape', 'Barbarian_Hat'], weapon: 'sword', discScale: 1.3, healthBarWidth: 2.3, ringScale: 1.6, attackDuration: 0.4, hitFrame: 0.2 }, hud: { name: 'Hero', noun: 'hero', plural: 'heroes', portrait: '♛', role: 'The commander leads the army and uses learned skills.' }, flags: { canGarrison: true, rangedTroop: false, hero: true } },
  footman: { id: 'footman', category: 'troop', statsKey: 'footman', trainable: true, attack: { style: 'melee' }, model: { type: 'character', asset: 'character_knight', props: ['sword', 'round_shield'], visibleProps: ['1H_Sword', 'Round_Shield'], weapon: 'sword', discScale: 0.8, healthBarWidth: 1.75, attackDuration: 0.4, hitFrame: 0.2 }, hud: { name: 'Footman', noun: 'footman', plural: 'footmen', portrait: '⚔', role: 'Shield wall blocks frontal cavalry charges. +{bonus:knight} damage to knights.' }, flags: { canGarrison: false, rangedTroop: false, frontline: true, initialRecruit: true } },
  archer: { id: 'archer', category: 'troop', statsKey: 'archer', trainable: true, attack: { style: 'ranged', projectile: 'arrow' }, model: { type: 'character', asset: 'character_rogue_hooded', props: ['crossbow'], visibleProps: ['1H_Crossbow'], weapon: 'bow', discScale: 0.8, healthBarWidth: 1.75 }, hud: { name: 'Archer', noun: 'archer', plural: 'archers', portrait: '➶', role: '+{bonus:footman} damage to footmen; weak against knights and structures.' }, flags: { canGarrison: true, rangedTroop: true, aiGarrison: true } },
  musketeer: { id: 'musketeer', category: 'troop', statsKey: 'musketeer', trainable: true, attack: { style: 'ranged', projectile: 'shot' }, model: { type: 'character', asset: 'character_rogue', props: ['procedural_musket'], visibleProps: [], weapon: 'musket', discScale: 0.8, healthBarWidth: 1.75 }, hud: { name: 'Musketeer', noun: 'musketeer', plural: 'musketeers', portrait: '✸', role: '+{bonus:knight} damage to knights, +{bonus:hero} to heroes; vulnerable to cavalry.' }, flags: { canGarrison: true, rangedTroop: true, aiGarrison: true }, unlock: 'musketeerBarracksTier' },
  knight: { id: 'knight', category: 'troop', statsKey: 'knight', trainable: true, attack: { style: 'melee' }, model: { type: 'character', asset: 'character_knight', scale: 1.08, props: ['2h_sword', 'cape'], visibleProps: ['2H_Sword', 'Knight_Cape'], weapon: 'sword', twoHanded: true, discScale: 1.3, healthBarWidth: 1.75, attackDuration: 0.4, hitFrame: 0.2 }, hud: { name: 'Knight', noun: 'knight', plural: 'knights', portrait: '♞', role: '+{bonus:archer} damage to archers and +{bonus:musketeer} to musketeers. Flank shield walls to land charges.' }, flags: { canGarrison: false, rangedTroop: false, mounted: true, cavalry: true }, unlock: 'knightBarracksTier' },
  base: { id: 'base', category: 'structure-unit', statsKey: 'base', trainable: false, attack: { style: 'ranged', projectile: 'arrow' }, footprint: { halfWidth: 12, halfDepth: 12.6 }, model: { type: 'keep', asset: 'building_castle', shadowRadius: 5.9, healthBarWidth: 6 }, hud: { name: 'Keep', portrait: '♜', role: 'The Keep anchors the home base.', claimedTerritoryLabel: 'CLAIMED OUTPOST', claimedTerritoryLabelHeight: 5.85 }, flags: { canGarrison: false, rangedTroop: false, keep: true } },
  boss: { id: 'boss', category: 'boss', statsKey: 'boss', trainable: false, attack: { style: 'melee' }, model: { type: 'character', asset: 'character_knight', scale: 3, props: ['2h_sword'], visibleProps: [], weapon: 'sword', twoHanded: true, shadowRadius: 3.3, healthBarWidth: 5.7, attackDuration: 0.6, hitFrame: 0.3, bodyBob: 0.09, legSwing: 0.18, strikeLunge: 0.3, bossArmStrike: 1.8 }, hud: { name: 'Iron Golem', portrait: '☗', role: 'A powerful neutral boss guards the central arena.' }, flags: { canGarrison: false, rangedTroop: false, boss: true } },
  gate: { id: 'gate', category: 'structure-unit', statsKey: 'gate', trainable: false, attack: { style: 'none' }, model: { type: 'gate', asset: 'wall_straight_gate', variantAssets: { closed: 'wall', open: 'gate' }, shadowRadius: 13, shadowHeight: 2.2, rotateWithFacing: true, healthBarWidth: 10 }, hud: { name: 'Gate', portrait: '⛫', role: 'A gate blocks attacks and ground movement while closed.' }, flags: { canGarrison: false, rangedTroop: false, gate: true } },
} satisfies Record<string, UnitDefinition>;

export type Kind = keyof typeof UNIT_DEFINITION_DATA;
export type TroopKind = { [K in Kind]: (typeof UNIT_DEFINITION_DATA)[K]['category'] extends 'troop' ? K : never }[Kind];
export type UnitKindWithFlag<Flag extends keyof UnitDefinition['flags']> = {
  [K in Kind]: (typeof UNIT_DEFINITION_DATA)[K] extends { flags: Record<Flag, true> } ? K : never
}[Kind];
export type UnitModelType = UnitDefinition['model']['type'];

deepFreeze(UNIT_DEFINITION_DATA);
const definitions = new Map<string, UnitDefinition>(Object.entries(UNIT_DEFINITION_DATA));
export function unitDefinitions(): readonly UnitDefinition[] { return Object.freeze([...definitions.values()]); }
export function troopKinds(): readonly TroopKind[] {
  return Object.freeze([...definitions.values()].filter(definition => definition.category === 'troop').map(definition => definition.id as TroopKind));
}
export function trainableTroopKinds(): readonly TroopKind[] {
  return Object.freeze([...definitions.values()].filter(definition => definition.category === 'troop' && definition.trainable).map(definition => definition.id as TroopKind));
}

export function unitDefinition(kind: string): UnitDefinition {
  const definition = definitions.get(kind);
  if (!definition) throw new Error(`Unknown unit definition: ${kind}`);
  return definition;
}

export function unitDefinitionWithFlag(flag: keyof UnitDefinition['flags']): UnitDefinition {
  const definition = [...definitions.values()].find(candidate => candidate.flags[flag] === true);
  if (!definition) throw new Error(`No unit definition has the ${flag} flag`);
  return definition;
}

export function hasUnitDefinition(kind: string): boolean { return definitions.has(kind); }
export function unitHudInfo(kind: string) {
  const { name, portrait, role } = unitDefinition(kind).hud;
  return { name, portrait, role };
}
export function hasUnitFlag(kind: string, flag: keyof UnitDefinition['flags']): boolean { return unitDefinition(kind).flags[flag] === true; }
export const isTroopDefinition = (kind: string) => definitions.get(kind)?.category === 'troop';
export const isRangedTroopDefinition = (kind: string) => definitions.get(kind)?.category === 'troop' && definitions.get(kind)?.flags.rangedTroop === true;
export const isHeroKind = (kind: string) => definitions.get(kind)?.flags.hero === true;
export const isBossKind = (kind: string) => definitions.get(kind)?.flags.boss === true;
export const isKeepKind = (kind: string) => definitions.get(kind)?.flags.keep === true;
export const isGateKind = (kind: string) => definitions.get(kind)?.flags.gate === true;
export const isStructureUnit = (kind: string) => definitions.get(kind)?.category === 'structure-unit';
export const isArmyUnit = (kind: string) => isTroopDefinition(kind) || isHeroKind(kind);
export function statsFor(worldOrBalance: Pick<World, 'balance'> | Balance, kind: string) {
  const balance = 'balance' in worldOrBalance ? worldOrBalance.balance : worldOrBalance;
  return balance.stats[unitDefinition(kind).statsKey];
}

export function registerUnitDefinition(definition: UnitDefinition): () => void {
  if (!definition.id.trim() || !definition.statsKey.trim()) throw new Error(`Unit definition id and statsKey are required: ${definition.id}`);
  if (definitions.has(definition.id)) throw new Error(`Unit definition is already registered: ${definition.id}`);
  const entry = deepFreeze(cloneDefinition(definition));
  definitions.set(entry.id, entry);
  return () => {
    if (definitions.get(entry.id) !== entry) return;
    definitions.delete(entry.id);
  };
}
