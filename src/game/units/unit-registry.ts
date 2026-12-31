import type { Balance } from '../balance';
import { cloneDefinition, deepFreeze, type World } from '../core';

/** A 'worker' is neither a troop nor an army unit: it joins no Regiment and nothing that counts, trains or commands troops sees it. */
export type UnitCategory = 'troop' | 'hero' | 'boss' | 'structure-unit' | 'worker';
export type AttackStyle = 'melee' | 'ranged' | 'none';
export interface UnitDefinition {
  id: string;
  category: UnitCategory;
  /** Collision footprint around a static building Unit, in world units. */
  footprint?: { halfWidth: number; halfDepth: number };
  statsKey: string;
  /** A Classic wave can hold it. A Branch's kind (ADR 0018) cannot: a Kingdom building trains it by Balance `kingdom.branches`. */
  trainable: boolean;
  /** What a Kingdom defence is made of (ADR 0016). */
  material?: 'timber' | 'stone';
  attack: { style: AttackStyle; projectile?: 'arrow' | 'shot' | 'stone' | 'grenade' };
  model: {
    type: 'character' | 'keep' | 'gate' | 'building';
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
    /** Presentation size of a large moving body (a siege engine), in metres: half its width across and half its length along its facing. It does not block ground; the body that collides is the Balance radius (#151). */
    size?: { halfWidth: number; halfDepth: number };
  };
  /** `kingdomRole` is shown in place of `role` in Kingdom, where what the unit does differs. */
  hud: { name: string; portrait: string; role: string; kingdomRole?: string; noun?: string; plural?: string; claimedTerritoryLabel?: string; claimedTerritoryLabelHeight?: number };
  flags: {
    canGarrison: boolean;
    rangedTroop: boolean;
    aiGarrison?: boolean;
    mounted?: boolean;
    frontline?: boolean;
    /** Braces against a charge from any side, not only to his front as `frontline` does (ADR 0015, 0018). */
    braceAllSides?: boolean;
    /** Carries a big shield: arrows and shot from his front arc do `tuning.combat.shieldFactor` of their damage (ADR 0018). */
    shield?: boolean;
    /** The kinds of the Archery Range and Gunsmith Branches (ADR 0018). What they do is their numbers; a client tells them apart by these. */
    longbow?: boolean;
    heavyBolt?: boolean;
    marksman?: boolean;
    /** Throws an area hit at a place (Balance `tuning.siege.thrown`): it lands there after a flight and hurts every enemy whose body reaches into the area. */
    thrown?: boolean;
    cavalry?: boolean;
    /** The kinds of the Stables Branches (ADR 0018). What they do is their numbers; a client tells them apart by these. */
    lance?: boolean;
    lightHorse?: boolean;
    hero?: boolean;
    boss?: boolean;
    keep?: boolean;
    gate?: boolean;
    /** A Kingdom wall piece or Tower (ADR 0016); a Kingdom Gate has `gate`. */
    wall?: boolean;
    tower?: boolean;
    /** A builder (ADR 0016): an unarmed worker that only moves and holds. */
    builder?: boolean;
    /** A Cart (ADR 0016): a worker that carries a producer's goods to the Keep. Nobody commands it. */
    cart?: boolean;
    /** A Caravan (ADR 0016): a carrier (it has `cart` too) that trades a Market's goods with the merchant, and may stand in his zone. */
    caravan?: boolean;
    initialRecruit?: boolean;
    /** A siege engine (#151): a large crewed machine. It never fights as an individual when its Regiment is engaged, and does not open an engagement. */
    siege?: boolean;
    /** A ram (#151): strikes Structures from reach, hits gates hardest and only while no defender stands at the gate's passage; does not seek soldiers. */
    ram?: boolean;
    /** Artillery (#151): an arcing shot with a flight time and an area at the impact point, a minimum range, and a bonus against towered gates (Balance tuning.siege.artillery). */
    artillery?: boolean;
  };
  /** Named Balance tuning path (under `tuning.economy`) for troop unlock requirements, when needed. */
  unlock?: 'musketeerBarracksTier' | 'knightBarracksTier' | 'ramKeepTier' | 'catapultKeepTier';
  /** What the `unlock` level is a level of: the Barracks (the default) or the Keep Tier (#151). */
  unlockAt?: 'barracks' | 'keep';
}

export const UNIT_DEFINITION_DATA = {
  hero: { id: 'hero', category: 'hero', statsKey: 'hero', trainable: false, attack: { style: 'melee' }, model: { type: 'character', asset: 'character_barbarian', scale: 1.35, props: ['axe', 'cape', 'crown_trim'], visibleProps: ['1H_Axe', 'Barbarian_Cape', 'Barbarian_Hat'], weapon: 'sword', discScale: 1.3, healthBarWidth: 2.3, ringScale: 1.6, attackDuration: 0.4, hitFrame: 0.2 }, hud: { name: 'Hero', noun: 'hero', plural: 'heroes', portrait: '♛', role: 'The commander leads the army and uses learned skills.' }, flags: { canGarrison: false, rangedTroop: false, hero: true } },
  footman: { id: 'footman', category: 'troop', statsKey: 'footman', trainable: true, attack: { style: 'melee' }, model: { type: 'character', asset: 'character_knight', props: ['sword', 'round_shield'], visibleProps: ['1H_Sword', 'Round_Shield'], weapon: 'sword', discScale: 0.8, healthBarWidth: 1.75, attackDuration: 0.4, hitFrame: 0.2 }, hud: { name: 'Footman', noun: 'footman', plural: 'footmen', portrait: '⚔', role: 'Shield wall blocks frontal cavalry charges. +{bonus:knight} damage to knights.' }, flags: { canGarrison: false, rangedTroop: false, frontline: true, initialRecruit: true } },
  archer: { id: 'archer', category: 'troop', statsKey: 'archer', trainable: true, attack: { style: 'ranged', projectile: 'arrow' }, model: { type: 'character', asset: 'character_rogue_hooded', props: ['crossbow'], visibleProps: ['1H_Crossbow'], weapon: 'bow', discScale: 0.8, healthBarWidth: 1.75 }, hud: { name: 'Archer', noun: 'archer', plural: 'archers', portrait: '➶', role: '+{bonus:footman} damage to footmen; weak against knights and structures.' }, flags: { canGarrison: true, rangedTroop: true, aiGarrison: true } },
  musketeer: { id: 'musketeer', category: 'troop', statsKey: 'musketeer', trainable: true, attack: { style: 'ranged', projectile: 'shot' }, model: { type: 'character', asset: 'character_rogue', props: ['procedural_musket'], visibleProps: [], weapon: 'musket', discScale: 0.8, healthBarWidth: 1.75 }, hud: { name: 'Musketeer', noun: 'musketeer', plural: 'musketeers', portrait: '✸', role: '+{bonus:knight} damage to knights, +{bonus:hero} to heroes; vulnerable to cavalry.' }, flags: { canGarrison: true, rangedTroop: true, aiGarrison: true }, unlock: 'musketeerBarracksTier' },
  knight: { id: 'knight', category: 'troop', statsKey: 'knight', trainable: true, attack: { style: 'melee' }, model: { type: 'character', asset: 'character_knight', scale: 1.08, props: ['2h_sword', 'cape'], visibleProps: ['2H_Sword', 'Knight_Cape'], weapon: 'sword', twoHanded: true, discScale: 1.3, healthBarWidth: 1.75, attackDuration: 0.4, hitFrame: 0.2 }, hud: { name: 'Knight', noun: 'knight', plural: 'knights', portrait: '♞', role: '+{bonus:archer} damage to archers and +{bonus:musketeer} to musketeers. Flank shield walls to land charges.' }, flags: { canGarrison: false, rangedTroop: false, mounted: true, cavalry: true }, unlock: 'knightBarracksTier' },
  // The kinds of the Barracks Branches (ADR 0018), Kingdom only, in stand-in looks; a client can tell them apart by the `braceAllSides` and `shield` flags.
  pikeman: { id: 'pikeman', category: 'troop', statsKey: 'pikeman', trainable: false, attack: { style: 'melee' }, model: { type: 'character', asset: 'character_knight', props: ['2h_sword'], visibleProps: ['2H_Sword'], weapon: 'sword', twoHanded: true, discScale: 0.8, healthBarWidth: 1.75, attackDuration: 0.4, hitFrame: 0.2 }, hud: { name: 'Pikeman', noun: 'pikeman', plural: 'pikemen', portrait: '↑', role: 'Long reach, and stops a charge from any side. +{bonus:knight} damage to knights. Weak to arrows.' }, flags: { canGarrison: false, rangedTroop: false, frontline: true, braceAllSides: true } },
  swordsman: { id: 'swordsman', category: 'troop', statsKey: 'swordsman', trainable: false, attack: { style: 'melee' }, model: { type: 'character', asset: 'character_knight', scale: 1.05, props: ['sword', 'round_shield'], visibleProps: ['1H_Sword', 'Round_Shield'], weapon: 'sword', discScale: 0.8, healthBarWidth: 1.75, attackDuration: 0.4, hitFrame: 0.2 }, hud: { name: 'Swordsman', noun: 'swordsman', plural: 'swordsmen', portrait: '†', role: 'A big shield halves arrows and shot from the front. Beats other foot soldiers and hacks through timber Gates faster.' }, flags: { canGarrison: false, rangedTroop: false, frontline: true, shield: true } },
  // The kinds of the Archery Range and Gunsmith Branches (ADR 0018), Kingdom only, in stand-in looks; a client can tell them apart by the `longbow`, `heavyBolt`, `marksman` and `thrown` flags.
  longbowman: { id: 'longbowman', category: 'troop', statsKey: 'longbowman', trainable: false, attack: { style: 'ranged', projectile: 'arrow' }, model: { type: 'character', asset: 'character_rogue_hooded', props: ['crossbow'], visibleProps: ['1H_Crossbow'], weapon: 'bow', discScale: 0.8, healthBarWidth: 1.75 }, hud: { name: 'Longbowman', noun: 'longbowman', plural: 'longbowmen', portrait: '➳', role: 'Shoots half again as far as an archer. Weak against knights.' }, flags: { canGarrison: true, rangedTroop: true, aiGarrison: true, longbow: true } },
  crossbowman: { id: 'crossbowman', category: 'troop', statsKey: 'crossbowman', trainable: false, attack: { style: 'ranged', projectile: 'arrow' }, model: { type: 'character', asset: 'character_rogue_hooded', props: ['crossbow'], visibleProps: ['1H_Crossbow'], weapon: 'bow', discScale: 0.8, healthBarWidth: 1.75 }, hud: { name: 'Crossbowman', noun: 'crossbowman', plural: 'crossbowmen', portrait: '✚', role: 'A slow, heavy bolt: +{bonus:knight} damage to knights, +{bonus:hero} to heroes.' }, flags: { canGarrison: true, rangedTroop: true, aiGarrison: true, heavyBolt: true } },
  sharpshooter: { id: 'sharpshooter', category: 'troop', statsKey: 'sharpshooter', trainable: false, attack: { style: 'ranged', projectile: 'shot' }, model: { type: 'character', asset: 'character_rogue', props: ['procedural_musket'], visibleProps: [], weapon: 'musket', discScale: 0.8, healthBarWidth: 1.75 }, hud: { name: 'Sharpshooter', noun: 'sharpshooter', plural: 'sharpshooters', portrait: '◎', role: 'One hard shot from very far off, then a long reload. Weak once foot soldiers reach him.' }, flags: { canGarrison: true, rangedTroop: true, aiGarrison: true, marksman: true } },
  grenadier: { id: 'grenadier', category: 'troop', statsKey: 'grenadier', trainable: false, attack: { style: 'ranged', projectile: 'grenade' }, model: { type: 'character', asset: 'character_rogue', props: ['procedural_musket'], visibleProps: [], weapon: 'musket', discScale: 0.8, healthBarWidth: 1.75 }, hud: { name: 'Grenadier', noun: 'grenadier', plural: 'grenadiers', portrait: '●', role: 'Throws a short way and hurts every enemy where it lands. Strong against crowds and buildings; nothing to walls.' }, flags: { canGarrison: true, rangedTroop: true, aiGarrison: true, thrown: true } },
  // The kinds of the Stables Branches (ADR 0018), Kingdom only, in stand-in looks; a client can tell them apart by the `lance` and `lightHorse` flags.
  lancer: { id: 'lancer', category: 'troop', statsKey: 'lancer', trainable: false, attack: { style: 'melee' }, model: { type: 'character', asset: 'character_knight', scale: 1.15, props: ['2h_sword', 'cape'], visibleProps: ['2H_Sword', 'Knight_Cape'], weapon: 'sword', twoHanded: true, discScale: 1.3, healthBarWidth: 1.75, attackDuration: 0.4, hitFrame: 0.2 }, hud: { name: 'Lancer', noun: 'lancer', plural: 'lancers', portrait: '♘', role: 'A heavy horseman, slower than a knight, with a far harder charge. Pikemen, and footmen who face him, stop it.' }, flags: { canGarrison: false, rangedTroop: false, mounted: true, cavalry: true, lance: true } },
  hussar: { id: 'hussar', category: 'troop', statsKey: 'hussar', trainable: false, attack: { style: 'melee' }, model: { type: 'character', asset: 'character_knight', props: ['sword'], visibleProps: ['1H_Sword'], weapon: 'sword', discScale: 1.3, healthBarWidth: 1.75, attackDuration: 0.4, hitFrame: 0.2 }, hud: { name: 'Hussar', noun: 'hussar', plural: 'hussars', portrait: '»', role: 'A fast, light raider: double damage to Carts, Caravans, Builders, Catapults and archers. Weak against knights.' }, flags: { canGarrison: false, rangedTroop: false, mounted: true, cavalry: true, lightHorse: true } },
  base: { id: 'base', category: 'structure-unit', statsKey: 'base', trainable: false, attack: { style: 'ranged', projectile: 'arrow' }, footprint: { halfWidth: 12, halfDepth: 12.6 }, model: { type: 'keep', asset: 'building_castle', shadowRadius: 5.9, healthBarWidth: 6 }, hud: { name: 'Keep', portrait: '♜', role: 'The Keep anchors the home base.', claimedTerritoryLabel: 'CLAIMED OUTPOST', claimedTerritoryLabelHeight: 5.85 }, flags: { canGarrison: false, rangedTroop: false, keep: true } },
  boss: { id: 'boss', category: 'boss', statsKey: 'boss', trainable: false, attack: { style: 'melee' }, model: { type: 'character', asset: 'character_knight', scale: 3, props: ['2h_sword'], visibleProps: [], weapon: 'sword', twoHanded: true, shadowRadius: 3.3, healthBarWidth: 5.7, attackDuration: 0.6, hitFrame: 0.3, bodyBob: 0.09, legSwing: 0.18, strikeLunge: 0.3, bossArmStrike: 1.8 }, hud: { name: 'Iron Golem', portrait: '☗', role: 'A powerful neutral boss guards the central arena.' }, flags: { canGarrison: false, rangedTroop: false, boss: true } },
  // Siege engines (#151). Placeholder character assets in the frozen browser view; the Unreal client picks their look by the siege, ram and artillery flags.
  ram: { id: 'ram', category: 'troop', statsKey: 'ram', trainable: true, attack: { style: 'melee' }, model: { type: 'character', asset: 'character_knight', scale: 1.3, props: [], visibleProps: [], discScale: 2.4, healthBarWidth: 3.2, ringScale: 2.4, attackDuration: 1.6, hitFrame: 0.9, size: { halfWidth: 1.5, halfDepth: 3 } }, hud: { name: 'Ram', noun: 'ram', plural: 'rams', portrait: '⛏', role: '+{bonus:gate} damage to gates and +{bonus:base} to keeps, almost none to soldiers. Strikes a gate only while no defender stands at its passage; needs an escort.', kingdomRole: 'Forces Gates, and damages nothing else. Strikes a Gate only while no defender stands at its passage; needs an escort.' }, flags: { canGarrison: false, rangedTroop: false, siege: true, ram: true }, unlock: 'ramKeepTier', unlockAt: 'keep' },
  catapult: { id: 'catapult', category: 'troop', statsKey: 'catapult', trainable: true, attack: { style: 'ranged', projectile: 'stone' }, model: { type: 'character', asset: 'character_rogue', scale: 1.2, props: [], visibleProps: [], discScale: 2.2, healthBarWidth: 3, ringScale: 2.2, attackDuration: 1.4, hitFrame: 0.8, size: { halfWidth: 1.4, halfDepth: 2.2 } }, hud: { name: 'Catapult', noun: 'catapult', plural: 'catapults', portrait: '☄', role: 'Long-range arcing shot that hits everyone where it lands: +{bonus:base} damage to keeps, more against gate towers. Cannot fire at close range; fragile.', kingdomRole: 'Long-range stone that breaks walls and Towers, which nothing else can, and Gates and buildings, and kills Garrisons. Sets up before it throws; never aims at troops on the ground; fragile.' }, flags: { canGarrison: false, rangedTroop: false, siege: true, artillery: true }, unlock: 'catapultKeepTier', unlockAt: 'keep' },
  gate: { id: 'gate', category: 'structure-unit', statsKey: 'gate', trainable: false, attack: { style: 'none' }, model: { type: 'gate', asset: 'wall_straight_gate', variantAssets: { closed: 'wall', open: 'gate' }, shadowRadius: 13, shadowHeight: 2.2, rotateWithFacing: true, healthBarWidth: 10 }, hud: { name: 'Gate', portrait: '⛫', role: 'A gate blocks attacks and ground movement while closed.' }, flags: { canGarrison: false, rangedTroop: false, gate: true } },
  // Kingdom mode only (ADR 0016).
  builder: { id: 'builder', category: 'worker', statsKey: 'builder', trainable: false, attack: { style: 'none' }, model: { type: 'character', asset: 'character_rogue', props: [], visibleProps: [], discScale: 0.8, healthBarWidth: 1.75 }, hud: { name: 'Builder', noun: 'builder', plural: 'builders', portrait: '⚒', role: 'An unarmed worker. It builds, repairs and works at mines, quarries, mills and Farms, and cannot fight.' }, flags: { canGarrison: false, rangedTroop: false, builder: true } },
  cart: { id: 'cart', category: 'worker', statsKey: 'cart', trainable: false, attack: { style: 'none' }, model: { type: 'character', asset: 'character_rogue', props: [], visibleProps: [], discScale: 1.3, healthBarWidth: 2 }, hud: { name: 'Cart', noun: 'cart', plural: 'carts', portrait: '▣', role: 'Carries goods to the Keep. It cannot fight and takes no orders.' }, flags: { canGarrison: false, rangedTroop: false, cart: true } },
  caravan: { id: 'caravan', category: 'worker', statsKey: 'caravan', trainable: false, attack: { style: 'none' }, model: { type: 'character', asset: 'character_rogue', props: [], visibleProps: [], discScale: 1.6, healthBarWidth: 2.4 }, hud: { name: 'Caravan', noun: 'caravan', plural: 'caravans', portrait: '▤', role: 'Takes a Market\'s goods to the merchant and brings gold back. It cannot fight and takes no orders.' }, flags: { canGarrison: false, rangedTroop: false, cart: true, caravan: true } },
  // The Kingdom buildings besides the Keep (see kingdom/buildings.ts).
  farm: { id: 'farm', category: 'structure-unit', statsKey: 'farm', trainable: false, attack: { style: 'none' }, footprint: { halfWidth: 7, halfDepth: 7 }, model: { type: 'building', asset: 'building_lumbermill', rotateWithFacing: true, healthBarWidth: 5 }, hud: { name: 'Farm', portrait: '⚘', role: 'Makes food while builders work there.' }, flags: { canGarrison: false, rangedTroop: false } },
  lumbermill: { id: 'lumbermill', category: 'structure-unit', statsKey: 'lumbermill', trainable: false, attack: { style: 'none' }, footprint: { halfWidth: 8.75, halfDepth: 8.75 }, model: { type: 'building', asset: 'building_lumbermill', rotateWithFacing: true, healthBarWidth: 5 }, hud: { name: 'Lumber Mill', portrait: '♣', role: 'Makes wood from the trees near it while builders work there.' }, flags: { canGarrison: false, rangedTroop: false } },
  goldmine: { id: 'goldmine', category: 'structure-unit', statsKey: 'goldmine', trainable: false, attack: { style: 'none' }, footprint: { halfWidth: 10, halfDepth: 11.875 }, model: { type: 'building', asset: 'building_mine', rotateWithFacing: true, healthBarWidth: 5 }, hud: { name: 'Gold Mine', portrait: '◆', role: 'Makes gold from its Deposit while builders work there.' }, flags: { canGarrison: false, rangedTroop: false } },
  quarry: { id: 'quarry', category: 'structure-unit', statsKey: 'quarry', trainable: false, attack: { style: 'none' }, footprint: { halfWidth: 6.875, halfDepth: 7.75 }, model: { type: 'building', asset: 'building_tower_base', rotateWithFacing: true, healthBarWidth: 5 }, hud: { name: 'Quarry', portrait: '▲', role: 'Makes ore from its Deposit while builders work there.' }, flags: { canGarrison: false, rangedTroop: false } },
  barracks: { id: 'barracks', category: 'structure-unit', statsKey: 'barracks', trainable: false, attack: { style: 'none' }, footprint: { halfWidth: 9.375, halfDepth: 10 }, model: { type: 'building', asset: 'building_barracks', rotateWithFacing: true, healthBarWidth: 5 }, hud: { name: 'Barracks', portrait: '⚒', role: 'Trains footmen.' }, flags: { canGarrison: false, rangedTroop: false } },
  archeryrange: { id: 'archeryrange', category: 'structure-unit', statsKey: 'archeryrange', trainable: false, attack: { style: 'none' }, footprint: { halfWidth: 8, halfDepth: 8 }, model: { type: 'building', asset: 'building_barracks', rotateWithFacing: true, healthBarWidth: 5 }, hud: { name: 'Archery Range', portrait: '➶', role: 'Trains archers.' }, flags: { canGarrison: false, rangedTroop: false } },
  gunsmith: { id: 'gunsmith', category: 'structure-unit', statsKey: 'gunsmith', trainable: false, attack: { style: 'none' }, footprint: { halfWidth: 7.5, halfDepth: 7.5 }, model: { type: 'building', asset: 'building_blacksmith', rotateWithFacing: true, healthBarWidth: 5 }, hud: { name: 'Gunsmith', portrait: '✸', role: 'Trains musketeers.' }, flags: { canGarrison: false, rangedTroop: false } },
  stables: { id: 'stables', category: 'structure-unit', statsKey: 'stables', trainable: false, attack: { style: 'none' }, footprint: { halfWidth: 9, halfDepth: 8 }, model: { type: 'building', asset: 'building_barracks', rotateWithFacing: true, healthBarWidth: 5 }, hud: { name: 'Stables', portrait: '♞', role: 'Trains knights.' }, flags: { canGarrison: false, rangedTroop: false } },
  siegeworkshop: { id: 'siegeworkshop', category: 'structure-unit', statsKey: 'siegeworkshop', trainable: false, attack: { style: 'none' }, footprint: { halfWidth: 10, halfDepth: 10 }, model: { type: 'building', asset: 'building_blacksmith', rotateWithFacing: true, healthBarWidth: 5 }, hud: { name: 'Siege Workshop', portrait: '☄', role: 'Trains siege engines.' }, flags: { canGarrison: false, rangedTroop: false } },
  smithy: { id: 'smithy', category: 'structure-unit', statsKey: 'smithy', trainable: false, attack: { style: 'none' }, footprint: { halfWidth: 8.75, halfDepth: 8.75 }, model: { type: 'building', asset: 'building_blacksmith', rotateWithFacing: true, healthBarWidth: 5 }, hud: { name: 'Workshop', portrait: '⚒', role: 'Makes gear for the hero.' }, flags: { canGarrison: false, rangedTroop: false } },
  market: { id: 'market', category: 'structure-unit', statsKey: 'market', trainable: false, attack: { style: 'none' }, footprint: { halfWidth: 9, halfDepth: 9 }, model: { type: 'building', asset: 'building_tower_base', rotateWithFacing: true, healthBarWidth: 5 }, hud: { name: 'Market', portrait: '¤', role: 'Sends trade Caravans.' }, flags: { canGarrison: false, rangedTroop: false } },
  timberwall: { id: 'timberwall', category: 'structure-unit', statsKey: 'timberwall', trainable: false, material: 'timber', attack: { style: 'none' }, footprint: { halfWidth: 4, halfDepth: 0.75 }, model: { type: 'building', asset: 'building_tower_base', rotateWithFacing: true, healthBarWidth: 4 }, hud: { name: 'Timber wall', portrait: '▬', role: 'A piece of wall.' }, flags: { canGarrison: false, rangedTroop: false, wall: true } },
  stonewall: { id: 'stonewall', category: 'structure-unit', statsKey: 'stonewall', trainable: false, material: 'stone', attack: { style: 'none' }, footprint: { halfWidth: 4, halfDepth: 0.75 }, model: { type: 'building', asset: 'building_tower_base', rotateWithFacing: true, healthBarWidth: 4 }, hud: { name: 'Stone wall', portrait: '▬', role: 'A piece of wall.' }, flags: { canGarrison: false, rangedTroop: false, wall: true } },
  timbergate: { id: 'timbergate', category: 'structure-unit', statsKey: 'timbergate', trainable: false, material: 'timber', attack: { style: 'none' }, model: { type: 'gate', asset: 'wall_straight_gate', variantAssets: { closed: 'wall', open: 'gate' }, rotateWithFacing: true, healthBarWidth: 6 }, hud: { name: 'Timber Gate', portrait: '⛫', role: 'Opens for your own and allied troops and workers, and shuts out everyone else.' }, flags: { canGarrison: false, rangedTroop: false, gate: true } },
  stonegate: { id: 'stonegate', category: 'structure-unit', statsKey: 'stonegate', trainable: false, material: 'stone', attack: { style: 'none' }, model: { type: 'gate', asset: 'wall_straight_gate', variantAssets: { closed: 'wall', open: 'gate' }, rotateWithFacing: true, healthBarWidth: 6 }, hud: { name: 'Stone Gate', portrait: '⛫', role: 'Opens for your own and allied troops and workers, and shuts out everyone else.' }, flags: { canGarrison: false, rangedTroop: false, gate: true } },
  timbertower: { id: 'timbertower', category: 'structure-unit', statsKey: 'timbertower', trainable: false, material: 'timber', attack: { style: 'none' }, footprint: { halfWidth: 2.5, halfDepth: 2.5 }, model: { type: 'building', asset: 'building_tower_base', rotateWithFacing: true, healthBarWidth: 4 }, hud: { name: 'Timber Tower', portrait: '♖', role: 'Archers and musketeers stationed in it shoot farther and harder, and are harder to hurt.' }, flags: { canGarrison: false, rangedTroop: false, tower: true } },
  stonetower: { id: 'stonetower', category: 'structure-unit', statsKey: 'stonetower', trainable: false, material: 'stone', attack: { style: 'none' }, footprint: { halfWidth: 2.5, halfDepth: 2.5 }, model: { type: 'building', asset: 'building_tower_base', rotateWithFacing: true, healthBarWidth: 4 }, hud: { name: 'Stone Tower', portrait: '♖', role: 'Archers and musketeers stationed in it shoot farther and harder, and are harder to hurt.' }, flags: { canGarrison: false, rangedTroop: false, tower: true } },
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
export const isBuilderKind = (kind: string) => definitions.get(kind)?.flags.builder === true;
/** A builder or a Cart. */
export const isWorkerKind = (kind: string) => definitions.get(kind)?.category === 'worker';
/** A unit its owner can select and order one by one: an army unit or a builder. */
export const isCommandable = (kind: string) => isArmyUnit(kind) || isBuilderKind(kind);
/** A siege engine (#151): a ram or artillery. */
export const isSiegeEngine = (kind: string) => definitions.get(kind)?.flags.siege === true;
/**
 * What makes an elite man of a kind (ADR 0018, Balance `kingdom.elite`): factors on his health and damage, and the number of his
 * trait, where it has one. The traits themselves are chosen by role flag where the rule is.
 */
export interface EliteSpec {
  health: number; damage: number;
  /** Metres beyond his reach he strikes over a friend who stands before him. */
  secondRow?: number;
  /** Factor on his damage to siege engines. */
  siegeEngineDamage?: number;
  /** Factor on the damage he takes from an arrow or a shot. */
  shooterDamage?: number;
  /** Share of a Garrison's cover his shots go through. */
  coverIgnored?: number;
  /** Factor on the time he takes to set a Powder keg. */
  kegSetting?: number;
  /** Factor on what he plunders. */
  plunder?: number;
}
export const eliteSpec = (w: Pick<World, 'balance'>, kind: string): EliteSpec | undefined => (w.balance.kingdom.elite as Record<string, EliteSpec>)[kind];

/** A kind's numbers. Given a Kingdom World, a ram has those of Balance `kingdom.ram` in place of its own, and artillery the damage and cooldown of `kingdom.catapult`. */
export function statsFor(worldOrBalance: Pick<World, 'balance' | 'kingdom'> | Balance, kind: string) {
  const world = 'balance' in worldOrBalance ? worldOrBalance : undefined, balance = world ? world.balance : worldOrBalance as Balance;
  const definition = unitDefinition(kind), stats = balance.stats[definition.statsKey];
  if (world?.kingdom && definition.flags.artillery) return { ...stats, damage: balance.kingdom.catapult.damage, cooldown: balance.kingdom.catapult.cooldown };
  return world?.kingdom && definition.flags.ram ? { ...stats, ...balance.kingdom.ram } : stats;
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
