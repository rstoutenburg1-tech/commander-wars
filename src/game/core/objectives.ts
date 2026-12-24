import { distance } from './math';
import { changeCohesion, noteFrom } from './cohesion';
import { ITEMS, grantItem, inMerchantZone } from '../items';
import { damageUnit } from '../combat';
import type { Regiment, Unit, World } from './types';
import { localPlayer } from './match';
import { announceTo } from '../kingdom';
import { hasUnitFlag, isStructureUnit } from '../units';
export function stepObjectives(w: World, dt: number) {
  w.merchantGold += dt;
  for (const p of w.players) {
    if (!p.craft || p.eliminated) continue;
    p.craft.remaining -= dt;
    if (p.craft.remaining <= 0) {
      grantItem(w, p.id, p.craft.item);
      if (w.kingdom || p.id === localPlayer(w)) announceTo(w, [p.id], `${ITEMS[p.craft.item].name} crafted. Manage equipment in Items.`);
      p.craft = undefined;
    }
  }
  const boss = w.units.find(u => hasUnitFlag(u.kind, 'boss'));
  if (!boss) return;
  const nearby = w.units.filter(u => u.hp > 0 && u.team < 4 && !isStructureUnit(u.kind) && !inMerchantZone(u, w.map) && distance(u, w.map.boss) <= w.map.boss.radius && distance(u, boss) < w.balance.boss.smashRadius);
  if (!nearby.length) { w.bossTimer = Math.max(0, w.bossTimer - dt); return; }
  w.bossTimer += dt;
  // One-second visible warning gives the commander time to leave the smash radius.
  if (w.bossTimer >= w.balance.boss.smashInterval - 1 && w.bossTimer - dt < w.balance.boss.smashInterval - 1) w.effects.push({ x: boss.x, z: boss.z, radius: w.balance.boss.smashRadius, life: 1, duration: 1, color: '#ff734b', kind: 'boss-warning', source: boss.id });
  if (w.bossTimer < w.balance.boss.smashInterval) return;
  w.bossTimer = 0;
  // One loss for each Regiment the blow reaches, however many of its troops it hits (#181).
  const shaken = new Set<Regiment>();
  for (const u of nearby) {
    damageUnit(w, u, boss, w.balance.boss.smashDamage);
    const r = w.regiments.find(r => r.team === u.team && r.index === u.regiment);
    if (r && !shaken.has(r)) { shaken.add(r); changeCohesion(w, r, 'bossSmash', { by: -w.balance.cohesion.bossSmashLoss }, () => noteFrom(r, boss)); }
  }
  w.effects.push({ x: boss.x, z: boss.z, radius: w.balance.boss.smashRadius, life: 0.65, duration: 0.65, color: '#ffe083', kind: 'boss-smash', source: boss.id });
}
