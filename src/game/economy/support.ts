import { hasUnitFlag, isArmyUnit, isTroopDefinition } from '../units';
import { type Support } from './support-definitions';
import { afford, pay } from './economy';
import { distance, changeCohesion, allied, enemies, localPlayer, type World } from '../core';
import { announceTo } from '../kingdom';
import { playerStructureRoleLevel } from '../structures';
const commander = (w: World, team: number) => w.units.find(u => u.team === team && hasUnitFlag(u.kind, 'hero') && u.hp > 0);
const nearby = (w: World, team: number) => {
  const hero = commander(w, team);
  return hero ? w.units.filter(u => allied(w, u.team, team) && u.hp > 0 && isArmyUnit(u.kind) && distance(u, hero) <= w.balance.support.resupply.radius) : [];
};
export function supportReason(w: World, team: number, action: Support): string | null {
  const p = w.players[team], spec = w.balance.support[action], hero = commander(w, team);
  if (p.eliminated || w.winner !== null) return 'Match ended';
  if (playerStructureRoleLevel(w, team, 'workshop') < spec.tier) return `Requires Workshop ${spec.tier}`;
  if (!hero) return 'Requires living hero';
  if (w.time < p.supportReady[action]) return `Ready in ${Math.ceil(p.supportReady[action] - w.time)}s`;
  if (!afford(p, spec.cost)) return 'Insufficient resources';
  if (action === 'resupply') {
    if (w.units.some(u => u.hp > 0 && enemies(w, team, u.team) && (isArmyUnit(u.kind) || hasUnitFlag(u.kind, 'boss') || hasUnitFlag(u.kind, 'keep')) && distance(u, hero) < w.balance.tuning.support.enemyDistance)) return 'Withdraw hero from enemies to resupply';
    const allies = nearby(w, team), groups = w.regiments.filter(r => allied(w, r.team, team) && allies.some(u => isTroopDefinition(u.kind) && u.team === r.team && u.regiment === r.index));
    if (!allies.some(u => u.hp < u.maxHp) && !groups.some(r => r.cohesion < 100)) return 'Nearby army is fully supplied';
  }
  return null;
}
export function useSupport(w: World, team: number, action: Support) {
  if (supportReason(w, team, action)) return false;
  const p = w.players[team], spec = w.balance.support[action], hero = commander(w, team)!;
  pay(p, spec.cost); p.supportReady[action] = w.time + spec.cooldown;
  if (action === 'siege') p.siegeUntil = w.time + w.balance.support.siege.duration;
  else {
    const allies = nearby(w, team);
    for (const u of allies) u.hp = Math.min(u.maxHp, u.hp + u.maxHp * w.balance.support.resupply.heal);
    for (const r of w.regiments.filter(r => allied(w, r.team, team) && allies.some(u => isTroopDefinition(u.kind) && u.team === r.team && u.regiment === r.index))) changeCohesion(w, r, 'resupply', { by: w.balance.support.resupply.cohesion });
    w.effects.push({ x: hero.x, z: hero.z, radius: w.balance.support.resupply.radius, life: 1.2, duration: 1.2, color: '#70edaa', kind: 'wind', source: hero.id });
  }
  if (w.kingdom || team === localPlayer(w)) announceTo(w, [team], action === 'siege'
    ? `Siege ammunition: archers and musketeers deal ${Math.round(w.balance.attackModifiers.siege * 100)}% damage to structures for ${w.balance.support.siege.duration}s.`
    : `Field resupply: nearby hero and troops healed ${Math.round(w.balance.support.resupply.heal * 100)}%${w.kingdom ? '' : '; cohesion restored'}.`);
  return true;
}
