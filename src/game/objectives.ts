import { ITEMS } from './config';
import type { MapDefinition } from './maps';
import { distance, clamp } from './math';
import { buyConsumable, sellItem, grantItem } from './items';
export { startCraft } from './items';
import { damageUnit } from './combat';
import { notify } from './world';
import type { Unit, World } from './types';
import { localPlayer } from './match';
import { hasUnitFlag, isStructureUnit } from './unit-registry';
export const inSafeZone = (u: Unit, map: MapDefinition) => distance(u, map.merchant) < map.merchant.radius;
export function merchant(w: World, action: 'buy' | 'sell-sword' | 'sell-armor', team = localPlayer(w)) {
  const hero = w.units.find(u => u.team === team && hasUnitFlag(u.kind, 'hero'));
  if (!hero || !inSafeZone(hero, w.map)) { notify(w, 'Move your commander into the merchant safe zone.'); return false; }
  return action === 'buy' ? buyConsumable(w, 'healing', team) : sellItem(w, action === 'sell-sword' ? 'sword' : 'armor', team);
}
export function stepObjectives(w: World, dt: number) {
  w.merchantGold += dt;
  for (const p of w.players) {
    if (!p.craft || p.eliminated) continue;
    p.craft.remaining -= dt;
    if (p.craft.remaining <= 0) {
      grantItem(w, p.id, p.craft.item);
      if (p.id === localPlayer(w)) notify(w, `${ITEMS[p.craft.item].name} crafted. Manage equipment in Items.`);
      p.craft = undefined;
    }
  }
  const boss = w.units.find(u => hasUnitFlag(u.kind, 'boss'));
  if (!boss) return;
  const nearby = w.units.filter(u => u.hp > 0 && u.team < 4 && !isStructureUnit(u.kind) && !inSafeZone(u, w.map) && distance(u, w.map.boss) <= w.map.boss.radius && distance(u, boss) < w.balance.boss.smashRadius);
  if (!nearby.length) { w.bossTimer = Math.max(0, w.bossTimer - dt); return; }
  w.bossTimer += dt;
  // One-second visible warning gives the commander time to leave the smash radius.
  if (w.bossTimer >= w.balance.boss.smashInterval - 1 && w.bossTimer - dt < w.balance.boss.smashInterval - 1) w.effects.push({ x: boss.x, z: boss.z, radius: w.balance.boss.smashRadius, life: 1, duration: 1, color: '#ff734b', kind: 'boss-warning', source: boss.id });
  if (w.bossTimer < w.balance.boss.smashInterval) return;
  w.bossTimer = 0;
  for (const u of nearby) {
    damageUnit(w, u, boss, w.balance.boss.smashDamage);
    const r = w.regiments.find(r => r.team === u.team && r.index === u.regiment);
    if (r) r.cohesion = clamp(r.cohesion - w.balance.cohesion.chargeLoss * 0.15, 0, 100);
  }
  w.effects.push({ x: boss.x, z: boss.z, radius: w.balance.boss.smashRadius, life: 0.65, duration: 0.65, color: '#ffe083', kind: 'boss-smash', source: boss.id });
}
