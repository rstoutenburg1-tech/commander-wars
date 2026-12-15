import { BALANCES } from '../balance';
import { cloneDefinition } from './definition-data';
import { unitDefinition, hasUnitFlag, isTroopDefinition, refreshStats, statsFor, trainableTroopKinds, type Kind } from '../units';
import { type SkillId } from '../abilities';
import { cloneMap, MAPS, mapGate, mapWithObstacles, type ObstacleFile } from '../maps';
import { projectWalkable, walkable } from './navigation';
import type { World, Unit, Point } from './types';
import { createStructures, gatePosition } from '../structures';
import { updateRegimentGoals } from '../combat';
import { defaultSettings, validateSettings, type MatchSettings } from './match';
export function spawn(w: World, team: number, kind: Kind, pos: Point, regiment = 0): Unit {
  const s = statsFor(w, kind);
    const unit: Unit = { ...pos, id: w.nextId++, team, kind, hp: s.hp, maxHp: s.hp, damage: s.damage, meleeDamage: s.damage,
    speed: s.speed, range: s.range, cooldown: s.cooldown, attackTimer: 0,
    order: 'hold', goal: { ...pos }, facing: 0, regiment, travel: 0, tactical: false };
  w.units.push(unit); refreshStats(w, team);
  const r = isTroopDefinition(kind) && w.regiments.find(r => r.team === team && r.index === regiment);
  if (r) updateRegimentGoals(w, r, { newMember: unit });
  return unit;
}
/**
 * Creates the World. `options.obstacles` is a checked obstacle file for the match's Map (see checkObstacles and
 * server/obstacles.ts): its obstacles block ground like the Map's own, and any unit found inside one is moved to the
 * nearest free ground. The file is not checked here.
 */
export function createWorld(settings?: MatchSettings, options: { obstacles?: ObstacleFile } = {}): World {
  const match = validateSettings(settings ?? defaultSettings());
  const balance = cloneDefinition(BALANCES[match.balance ?? 'default']);
  const map = mapWithObstacles(cloneMap(MAPS[match.map ?? 'default']), options.obstacles);
  const w: World = { time: 0, units: [], players: [], effects: [], projectileHits: [], meleeHits: [], events: ['Choose an opening: wood for archers, ore for musketeers, or workshop gear for your hero.'], nextId: 1, nextProjectileId: 1, winner: null, paused: false,
    balance, map, regiments: [], movementGroups: [], structures: [], gates: [], territories: map.territories.map(({ site }) => ({ site, owner: match.slots[site].controller === 'closed' ? null : site, kind: 'home', regiment: 0 })), aiEnabled: true, invulnerable: false, bossTimer: 0, merchantGold: balance.tuning.world.merchantGold, settings: match };
  map.territories.forEach((territory, team) => {
    const base = territory.base;
    const slot = match.slots[team];
    w.players.push({ id: team, ...slot, gold: balance.rules.startingGold, wood: balance.rules.startingWood, ore: balance.rules.startingOre,
      level: 1, xp: 0, respawn: 0, eliminated: slot.controller === 'closed', tier: 1, keepUpgrade: undefined,
      production: { interval: balance.rules.spawnInterval, counts: Object.fromEntries(trainableTroopKinds().map(kind => [kind, hasUnitFlag(kind, 'initialRecruit') ? balance.rules.startingCycleUnits : 0])), reserve: balance.tuning.world.startingReserve, timer: balance.rules.spawnInterval, regiment: 0, status: 'Ready' },
        mana: balance.rules.hero.mana, auraTimers: Object.fromEntries(Object.keys(balance.abilities).map(id => [id, 0])),
        cooldowns: Object.fromEntries(Object.keys(balance.abilities).map(id => [id, 0])),
      highestLevel: 1, skills: Object.fromEntries(Object.keys(balance.skills).map(id => [id, 0])) as Record<SkillId, number>, abilityOrder: [],
      aiTimer: 0, aiState: 'Muster', bankedXP: 0, items: {}, equipment: {}, itemAbilities: [], combatStyle: 'melee', training: { warfare: 0, vitality: 0, command: 0 },
      autoTracking: true, heroPriority: 'closest', escortLayout: 'ring', marchWithArmy: true, siegeUntil: 0, supportReady: { resupply: 0, siege: 0 } });
    const facing = territory.facingDegrees * Math.PI / 180;
    for (let index = 0; index < balance.rules.regimentCount; index++) w.regiments.push({ team, index, formation: 'line', movement: slot.controller === 'human' && index === 0 ? 'follow' : 'hold', engagement: 'aggressive', priority: 'closest', cohesion: 100, facing,
      anchor: { ...territory.regimentAnchor }, goal: { ...territory.regimentAnchor } });
    if (slot.controller === 'closed') return;
    spawn(w, team, 'base', { x: base.x, z: base.z });
    createStructures(w, team);
    const gateSite = mapGate(map, team), gate = spawn(w, team, 'gate', gatePosition(team, map)); gate.facing = gateSite.facingDegrees * Math.PI / 180;
    w.gates.push({ id: gate.id, site: team, owner: team, open: slot.controller === 'human', tower: false, towerRemaining: 0, garrison: [] });
    spawn(w, team, 'hero', { ...territory.heroSpawn });
    for (let i = 0; i < balance.rules.startingFootmen; i++) {
      spawn(w, team, 'footman', { ...territory.startingTroops[i] });
    }
  });
  spawn(w, 4, 'boss', { x: map.boss.x, z: map.boss.z });
  if (options.obstacles?.obstacles.length) pushOutOfObstacles(w);
  return w;
}
/** A unit found on blocked ground at load goes to the nearest free ground it can walk to. Buildings (a Keep, a Gate) keep their place: the check refuses obstacles that touch them. */
function pushOutOfObstacles(w: World) {
  for (const unit of w.units) {
    if (unit.hp <= 0 || unitDefinition(unit.kind).footprint || walkable(unit, w.map, w.structures, w.units)) continue;
    Object.assign(unit, projectWalkable(unit, w.map, w.structures, w.units));
    unit.goal = { x: unit.x, z: unit.z };
  }
}
export function notify(w: World, message: string) { w.events.unshift(message); w.events = w.events.slice(0, 5); }
