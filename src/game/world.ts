import { BALANCES } from './balance';
import { cloneDefinition } from './definition-data';
import { isTroop, type Kind, type SkillId } from './config';
import { cloneMap, MAPS, mapGate } from './maps';
import type { World, Unit, Point } from './types';
import { refreshStats } from './hero';
import { createStructures } from './structures';
import { gatePosition } from './gates';
import { updateRegimentGoals } from './regiment-movement';
import { defaultSettings, validateSettings, type MatchSettings } from './match';
import { hasUnitFlag, statsFor, trainableTroopKinds } from './unit-registry';
export function spawn(w: World, team: number, kind: Kind, pos: Point, regiment = 0): Unit {
  const s = statsFor(w, kind);
  const unit: Unit = { ...pos, id: w.nextId++, team, kind, hp: s.hp, maxHp: s.hp, damage: s.damage, meleeDamage: s.damage,
    speed: s.speed, range: s.range, cooldown: s.cooldown, attackTimer: 0,
    order: 'hold', goal: { ...pos }, facing: 0, regiment, travel: 0, tactical: false };
  w.units.push(unit); refreshStats(w, team);
  const r = isTroop(kind) && w.regiments.find(r => r.team === team && r.index === regiment);
  if (r) updateRegimentGoals(w, r, { newMember: unit });
  return unit;
}
export function createWorld(settings?: MatchSettings): World {
  const match = validateSettings(settings ?? defaultSettings());
  const balance = cloneDefinition(BALANCES[match.balance ?? 'default']);
  const map = cloneMap(MAPS[match.map ?? 'default']);
  const w: World = { time: 0, units: [], players: [], effects: [], events: ['Choose an opening: wood for archers, ore for musketeers, or workshop gear for your hero.'], nextId: 1, winner: null, paused: false,
    balance, map, regiments: [], structures: [], gates: [], territories: map.territories.map(({ site }) => ({ site, owner: match.slots[site].controller === 'closed' ? null : site, captured: false, buildings: { barracks: 0, goldmine: 0, forest: 0, quarry: 0 }, spawnTimer: balance.rules.spawnInterval, regiment: 0 })), aiEnabled: true, invulnerable: false, bossTimer: 0, merchantGold: balance.tuning.world.merchantGold, settings: match };
  map.territories.forEach((territory, team) => {
    const base = territory.base;
    const slot = match.slots[team];
    w.players.push({ id: team, ...slot, gold: balance.rules.startingGold, wood: balance.rules.startingWood, ore: balance.rules.startingOre,
      level: 1, xp: 0, respawn: 0, eliminated: slot.controller === 'closed', tier: 1, barracks: 1, crafting: 0, goldmine: 1, forest: 0, quarry: 0,
      upgrades: [], production: { interval: balance.rules.spawnInterval, counts: Object.fromEntries(trainableTroopKinds().map(kind => [kind, hasUnitFlag(kind, 'initialRecruit') ? balance.rules.startingCycleUnits : 0])), reserve: balance.tuning.world.startingReserve, timer: balance.rules.spawnInterval, regiment: 0, status: 'Ready' },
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
  return w;
}
export function notify(w: World, message: string) { w.events.unshift(message); w.events = w.events.slice(0, 5); }
