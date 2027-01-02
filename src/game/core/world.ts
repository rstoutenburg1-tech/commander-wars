import { BALANCES } from '../balance';
import { cloneDefinition } from './definition-data';
import { unitDefinition, hasUnitFlag, isTroopDefinition, refreshStats, statsFor, trainableTroopKinds, type Kind } from '../units';
import { type SkillId } from '../abilities';
import { classicObstacles, cloneMap, gateGeometry, MAPS, mapWithObstacles, obstacleActive, obstaclePolygon, type MapTerritory, type ObstacleFile } from '../maps';
import { bodyFits } from './navigation';
import { hasBody, placeUnit } from './placement';
import type { World, Unit, Point } from './types';
import { createStructures } from '../structures';
import { updateRegimentGoals } from '../combat';
import { felledTrees, isTreeId, kingdomHome, kingdomLayout, KINGDOM_WELCOME, fellingSignature, spawnKingdomSeat } from '../kingdom';
import { replaceObstacles } from './navigation';
import { defaultSettings, validateSettings, type MatchSettings } from './match';
/** Units whose spawn point was blocked and who were placed elsewhere; `createWorld` resets their goals once every spawn is done (their spots were dealt from the blocked point). */
const displacedAtSpawn = new WeakSet<Unit>();
export function spawn(w: World, team: number, kind: Kind, pos: Point, regiment = 0): Unit {
  const s = statsFor(w, kind);
    const unit: Unit = { ...pos, id: w.nextId++, team, kind, hp: s.hp, maxHp: s.hp, damage: s.damage, meleeDamage: s.damage,
    speed: s.speed, range: s.range, cooldown: s.cooldown, attackTimer: 0,
    order: 'hold', goal: { ...pos }, facing: 0, regiment, travel: 0, tactical: false };
  w.units.push(unit);
  refreshStats(w, team);
  const r = isTroopDefinition(kind) && w.regiments.find(r => r.team === team && r.index === regiment);
  if (r) updateRegimentGoals(w, r);
  // A body never starts inside something solid: a spawn point that is blocked (an obstacle, a wall) moves to the nearest open ground, and the unit stays there (#142).
  if (hasBody(unit) && !hasUnitFlag(kind, 'boss')) { placeUnit(w, unit, pos); if (unit.x !== pos.x || unit.z !== pos.z) { unit.goal = { x: unit.x, z: unit.z }; displacedAtSpawn.add(unit); } }
  return unit;
}
/** Where a team is at home: the base centre, the muster point (`rally`), the retreat point and the point its hero returns to. */
export type Home = Pick<MapTerritory, 'base' | 'rally' | 'retreat' | 'heroSpawn'>;
/** A team's home: in a classic match its Map Territory's points, allocating nothing; in a Kingdom match see `kingdomHome`. */
export const home = (w: World, team: number): Home => w.kingdom ? kingdomHome(w, team) : w.map.territories[team];
/**
 * Creates the World. `options.obstacles` is a checked obstacle file for the match's Map (see checkObstacles and
 * server/obstacles.ts): its obstacles block ground like the Map's own, and any unit found inside one is moved to the
 * nearest free ground. The file is not checked here.
 */
export function createWorld(settings?: MatchSettings, options: { obstacles?: ObstacleFile } = {}): World {
  const match = validateSettings(settings ?? defaultSettings());
  const balance = cloneDefinition(BALANCES[match.balance ?? 'default']);
  const source = cloneMap(MAPS[match.map ?? 'default']), kingdom = match.mode === 'kingdom' ? kingdomLayout(source, balance.kingdom.trade.safeRadius, options.obstacles) : undefined;
  const obstacles = kingdom ? kingdom.obstacles : classicObstacles(options.obstacles);
  const map = mapWithObstacles(kingdom?.map ?? source, obstacles, () => 1);
  const stock = kingdom ? balance.kingdom.start : { gold: balance.rules.startingGold, wood: balance.rules.startingWood, ore: balance.rules.startingOre };
  const w: World = { time: 0, units: [], players: [], effects: [], projectileHits: [], meleeHits: [], events: [kingdom ? KINGDOM_WELCOME : 'Choose an opening: wood for archers, ore for musketeers, or workshop gear for your hero.'], nextId: 1, nextProjectileId: 1, winner: null, paused: false,
    balance, map, regiments: [], structures: [], gates: [], territories: map.territories.map(({ site }) => ({ site, owner: match.slots[site].controller === 'closed' ? null : site, kind: 'home', regiment: 0 })), aiEnabled: true, invulnerable: false, bossTimer: 0, merchantGold: balance.tuning.world.merchantGold, settings: match, ...kingdom ? { kingdom: kingdom.layout } : {} };
  map.territories.forEach((territory, team) => {
    const base = territory.base;
    const slot = match.slots[team];
    w.players.push({ id: team, ...slot, gold: stock.gold, wood: stock.wood, ore: stock.ore, ...kingdom && { food: balance.kingdom.food.start },
      level: 1, xp: 0, respawn: 0, eliminated: slot.controller === 'closed', tier: 1, keepUpgrade: undefined,
      production: { interval: balance.rules.spawnInterval, counts: Object.fromEntries(trainableTroopKinds().map(kind => [kind, hasUnitFlag(kind, 'initialRecruit') ? balance.rules.startingCycleUnits : 0])), reserve: balance.tuning.world.startingReserve, timer: balance.rules.spawnInterval, regiment: 0, status: 'Ready' },
        mana: balance.rules.hero.mana, auraTimers: Object.fromEntries(Object.keys(balance.abilities).map(id => [id, 0])),
        cooldowns: Object.fromEntries(Object.keys(balance.abilities).map(id => [id, 0])),
      highestLevel: 1, skills: Object.fromEntries(Object.keys(balance.skills).map(id => [id, 0])) as Record<SkillId, number>, abilityOrder: [],
      aiTimer: 0, aiState: 'Muster', bankedXP: 0, items: {}, equipment: {}, itemAbilities: [], combatStyle: 'melee', training: { warfare: 0, vitality: 0, command: 0 },
      autoTracking: true, heroPriority: 'closest', escortLayout: 'ring', siegeUntil: 0, supportReady: { resupply: 0, siege: 0 } });
    const facing = territory.facingDegrees * Math.PI / 180;
    const anchor = kingdom ? kingdomHome(w, team).rally : territory.regimentAnchor;
    for (let index = 0; index < balance.rules.regimentCount; index++) w.regiments.push({ team, index, movement: !kingdom && slot.controller === 'human' && index === 0 ? 'follow' : 'hold', engagement: 'aggressive', priority: 'closest', cohesion: 100, facing,
      anchor: { ...anchor }, goal: { ...anchor } });
    if (slot.controller === 'closed') return;
    if (kingdom) { spawnKingdomSeat(w, team); return; }
    spawn(w, team, 'base', { x: base.x, z: base.z });
    createStructures(w, team);
    const geometry = gateGeometry(map, team), gate = spawn(w, team, 'gate', { x: geometry.x, z: geometry.z }); gate.facing = geometry.facing;
    w.gates.push({ id: gate.id, site: team, owner: team, mode: 'auto', open: false, tower: false, towerRemaining: 0, garrison: [], ...geometry });
    spawn(w, team, 'hero', { ...territory.heroSpawn });
    for (let i = 0; i < balance.rules.startingFootmen; i++) {
      spawn(w, team, 'footman', { ...territory.startingTroops[i] });
    }
  });
  if (!kingdom) spawn(w, 4, 'boss', { x: map.boss.x, z: map.boss.z });
  if (obstacles?.obstacles.length) {
    // Every Keep starts at Tier 1 and owns its own Territory, so Tier-gated obstacles start inactive (see syncObstacles).
    w.obstacleRules = {
      base: [...MAPS[match.map ?? 'default'].obstacles],
      entries: obstacles.obstacles.map(o => ({ polygon: obstaclePolygon(o), territory: o.territory, minTier: o.minTier,
        ...kingdom && isTreeId(o.id) && { tree: { x: o.x, z: o.z, r: o.shape === 'circle' ? o.r : Math.max(o.hx, o.hz) } } })),
      tiers: map.territories.map(() => 1), active: obstacles.obstacles.map(o => obstacleActive(o, () => 1)),
    };
    pushOutOfObstacles(w, false);
  }
  return w;
}
/**
 * The Keep Tier that decides a Territory's Tier-gated obstacles: the Tier of the Territory's current owner (a captured
 * base follows its captor). Unowned, or an owner whose Keep is destroyed (eliminated), counts as Tier 1.
 */
export function territoryKeepTier(w: World, site: number): number {
  const owner = w.territories[site]?.owner;
  const player = owner === null || owner === undefined ? undefined : w.players[owner];
  return !player || player.eliminated ? 1 : player.tier;
}
/**
 * Rule: an obstacle with a `minTier` is solid exactly while territoryKeepTier of its Territory is at least `minTier`,
 * re-read every tick. So it turns solid when the owner's Keep rises to that Tier or when a Territory changes hands to
 * a higher-Tier owner, and it turns passable again only if ownership passes to a lower-Tier owner (or the owner's Keep
 * falls); a Tier on its own never falls. Each change swaps the Map's blockers once (the walk grid rebuilds once) and
 * pushes units now inside to the nearest free ground. Cheap when nothing changed: one comparison per Territory.
 */
export function syncObstacles(w: World) {
  const rules = w.obstacleRules;
  if (!rules) return;
  const tiers = w.map.territories.map(({ site }) => territoryKeepTier(w, site));
  // Kingdom: a standing building has felled the trees it stands on (ADR 0016).
  const buildings = w.kingdom ? fellingSignature(w) : '';
  const sameTiers = tiers.length === rules.tiers.length && tiers.every((tier, i) => tier === rules.tiers[i]);
  if (sameTiers && buildings === (rules.buildings ?? '')) return;
  if (!sameTiers) rules.tiers = tiers;
  rules.buildings = buildings;
  const felled = w.kingdom ? felledTrees(w) : undefined;
  const active = rules.entries.map((entry, i) => obstacleActive(entry, site => territoryKeepTier(w, site)) && !felled?.has(i));
  if (active.every((on, i) => on === rules.active[i])) return;
  const gained = active.some((on, i) => on && !rules.active[i]);
  const changed = rules.entries.filter((_, i) => active[i] !== rules.active[i]).map(entry => entry.polygon);
  rules.active = active;
  const obstacles = [...rules.base, ...rules.entries.filter((_, i) => active[i]).map(entry => entry.polygon)];
  if (w.kingdom) replaceObstacles(w.map, obstacles, changed); else w.map.obstacles = obstacles;
  if (gained) pushOutOfObstacles(w, true);
}
/**
 * A unit whose body is on blocked ground goes to the nearest free ground it can walk to (at load: placed; when an obstacle turns solid mid-match: its goal is
 * reset and `settleUnit` glides it out a step a tick, so nothing jumps). Buildings (a Keep, a Gate) keep their place: the check refuses obstacles that touch them.
 */
function pushOutOfObstacles(w: World, glide: boolean) {
  for (const unit of w.units) {
    if (!hasBody(unit)) continue;
    if (bodyFits(unit, statsFor(w, unit.kind).radius, w.map, w.structures, w.units)) { if (!glide && displacedAtSpawn.has(unit)) unit.goal = { x: unit.x, z: unit.z }; continue; }
    if (!glide) placeUnit(w, unit, unit);
    unit.goal = { x: unit.x, z: unit.z };
  }
}
export function notify(w: World, message: string) { w.events.unshift(message); w.events = w.events.slice(0, 5); }
