import { TEAMS, isTroop } from './config';
import { distance, clamp } from './math';
import type { World, Unit, Priority } from './types';
import { notify, spawn } from './world';
import { refreshStats } from './hero';
import { inSafeZone } from './objectives';
import { walkable, projectWalkable } from './navigation';
import { abilityRank, equipmentBonuses } from './items';
import { blockingGate, moveWithGates, leaveTower } from './gates';
import { captureTerritory } from './territories';
import { allied, enemies, localPlayer, updateVictory } from './match';
import type { Player } from './types';
import { hasUnitFlag, isRangedTroopDefinition, isStructureUnit, statsFor, unitDefinition } from './unit-registry';

function activeAura(w: World, unit: Unit, ability: 'rally' | 'warcry' | 'standfast'): Player | undefined {
  const timer = ability === 'rally' ? 'rallyUntil' : ability === 'warcry' ? 'warcryUntil' : 'standfastUntil';
  return w.players.filter(p => allied(w, p.id, unit.team) && p[timer] > w.time && w.units.some(hero => hero.hp > 0 && hasUnitFlag(hero.kind, 'hero') && hero.team === p.id && distance(hero, unit) < w.balance.abilities[ability].radius))
    .sort((a, b) => abilityRank(b, ability) - abilityRank(a, ability))[0];
}
export const matchesPriority = (u: Unit, priority: Priority) => priority === 'ranged' ? isRangedTroopDefinition(u.kind) : u.kind === priority;
export function ordinaryAttackModifier(w: World, attacker: Unit, victim: Unit, meleeAttack = false) {
  const structure = isStructureUnit(victim.kind);
  const ranged = isRangedTroopDefinition(attacker.kind);
  if (structure && ranged && w.players[attacker.team]?.siegeUntil > w.time) return w.balance.attackModifiers.siege;
  const table = meleeAttack ? w.balance.attackModifiers.melee : w.balance.attackModifiers.normal;
  return table[attacker.kind]?.[victim.kind] ?? 1;
}
export function bracedAgainst(w: World, victim: Unit, attacker: Unit) {
  const r = w.regiments.find(r => r.team === victim.team && r.index === victim.regiment);
  return hasUnitFlag(victim.kind, 'frontline') && victim.garrison === undefined && r?.formation === 'wall' && r.cohesion >= w.balance.tuning.combat.shieldWallMinCohesion &&
    Math.cos(Math.atan2(attacker.x - victim.x, attacker.z - victim.z) - r.facing) > w.balance.tuning.combat.frontalCosThreshold;
}
export function clampBoss(w: World, boss: Unit) {
  const center = w.map.boss, radius = center.radius - statsFor(w, boss.kind).radius, d = distance(boss, center);
  if (d > radius) { boss.x = center.x + (boss.x - center.x) / d * radius; boss.z = center.z + (boss.z - center.z) / d * radius; }
}
export function damageUnit(w: World, victim: Unit, attacker: Unit, amount: number) {
  if (victim.hp <= 0 || !enemies(w, attacker.team, victim.team) || inSafeZone(victim, w.map) || inSafeZone(attacker, w.map) || w.invulnerable && victim.team === localPlayer(w)) return;
  const victimDefinition = unitDefinition(victim.kind);
  if (blockingGate(w, attacker, victim, [attacker.garrison ?? -1, victim.garrison ?? -1, victimDefinition.flags.gate ? victim.id : -1])) return;
  const r = w.regiments.find(r => r.team === victim.team && r.index === victim.regiment);
  const frontal = r && Math.cos(Math.atan2(attacker.x - victim.x, attacker.z - victim.z) - r.facing) > w.balance.tuning.combat.frontalCosThreshold;
  if (r && isTroop(victim.kind) && victim.garrison === undefined && frontal) {
    const reduction = hasUnitFlag(victim.kind, 'frontline') ? w.balance.formations[r.formation].frontalReduction : w.balance.formations[r.formation].frontalReduction * w.balance.tuning.combat.nonFootmanFrontalFactor;
    amount *= 1 - reduction * r.cohesion / 100;
  }
  if (victimDefinition.flags.hero) amount *= 1 - equipmentBonuses(w.players[victim.team], w.balance).mitigation;
  if (victim.garrison !== undefined) amount *= 1 - w.balance.gates.mitigation;
  const standfast = activeAura(w, victim, 'standfast');
  if (standfast) amount *= 1 - (w.balance.tuning.combat.standfastReduction + abilityRank(standfast, 'standfast') * w.balance.tuning.combat.standfastReductionPerRank);
  victim.hp -= amount;
  if (victimDefinition.flags.boss && w.players[attacker.team]) w.players[attacker.team].xp += Math.min(amount, victim.hp + amount) * w.balance.tuning.combat.bossXpFraction;
  if (victim.hp <= 0) kill(w, victim, attacker);
}
export function kill(w: World, victim: Unit, attacker: Unit) {
  if (!enemies(w, attacker.team, victim.team)) return;
  victim.hp = 0;
  leaveTower(w, victim);
  const p = w.players[attacker.team];
  const definition = unitDefinition(victim.kind);
  if (p && attacker.team !== victim.team) { p.gold += w.balance.stats[definition.statsKey].cost * w.balance.rules.killBounty; p.xp += w.balance.stats[definition.statsKey].xp; }
  const regiment = w.regiments.find(r => r.team === victim.team && r.index === victim.regiment);
  if (regiment && isTroop(victim.kind)) regiment.cohesion = clamp(regiment.cohesion - w.balance.cohesion.casualtyLoss, 0, 100);
  if (definition.flags.gate) {
    const gate = w.gates.find(g => g.id === victim.id);
    if (gate) { gate.open = true; gate.tower = false; gate.towerRemaining = 0; for (const id of [...gate.garrison]) { const u = w.units.find(u => u.id === id); if (u) leaveTower(w, u); } }
    notify(w, `${TEAMS[victim.team].name} gate breached.`);
  }
  if (definition.flags.boss && p) { p.gold += w.balance.boss.gold; p.ore += w.balance.boss.ore; notify(w, `${TEAMS[p.id].name} defeated the Iron Golem: +${w.balance.boss.gold} gold, +${w.balance.boss.ore} ore.`); }
  if (definition.flags.hero) {
    const owner = w.players[victim.team];
    owner.respawn = w.balance.rules.hero.respawn[owner.tier - 1];
    owner.level = Math.max(1, owner.level - w.balance.rules.hero.deathLevels); refreshStats(w, victim.team);
    owner.xp = 0; owner.rallyUntil = 0;
    for (const r of w.regiments.filter(r => r.team === victim.team)) r.cohesion = clamp(r.cohesion - w.balance.cohesion.heroDeathLoss, 0, 100);
    notify(w, `${TEAMS[victim.team].name} commander fell. Respawning in ${owner.respawn}s.`);
  }
  if (definition.flags.keep) {
    w.players[victim.team].eliminated = true;
    for (const u of w.units) if (u.team === victim.team) u.hp = 0;
    notify(w, `${TEAMS[victim.team].name} base destroyed.`);
    if (p) captureTerritory(w, victim.team, p.id);
    updateVictory(w);
  }
}
export function stepCombat(w: World, dt: number) {
  const living = w.units.filter(u => u.hp > 0);
  for (const u of living) {
    const definition = unitDefinition(u.kind);
    if (u.hp <= 0 || definition.flags.gate || definition.attack.style === 'none') continue;
    u.attackTimer = Math.max(0, u.attackTimer - dt);
    if (u.order === 'move' && distance(u, u.goal) < w.balance.tuning.formations.movingDestinationThreshold) u.order = 'advance';
    const r = isTroop(u.kind) ? w.regiments.find(r => r.team === u.team && r.index === u.regiment) : undefined;
    // Attack-moving reinforcements can engage locally while traveling. Once in
    // place, the destination slot defines their defended area.
    const withinLeash = (t: Unit) => !r || u.tactical || distance(u, u.goal) > w.balance.cohesion.separationDistance && u.order !== 'hold' || distance(t, u.goal) <= w.balance.doctrine[r.engagement].leash + u.range;
    const hero = w.units.find(h => h.team === u.team && hasUnitFlag(h.kind, 'hero'));
    const rally = activeAura(w, u, 'rally');
    const groundMelee = u.garrison === undefined && (definition.flags.hero ? w.players[u.team].combatStyle === 'melee' : u.range < w.balance.tuning.combat.meleeReach);
    const melee = definition.flags.hero && u.garrison === undefined && w.players[u.team].combatStyle === 'melee';
    const attackRange = melee ? w.balance.tuning.combat.meleeReach : u.range + (u.garrison !== undefined ? w.balance.gates.rangeBonus : 0);
    const ranged = isRangedTroopDefinition(u.kind) || definition.flags.hero && !melee;
    const targetValid = (t: Unit) => t.hp > 0 && enemies(w, u.team, t.team) && !inSafeZone(t, w.map) && !(groundMelee && t.garrison !== undefined) && (!definition.flags.boss || !isStructureUnit(t.kind) && distance(t, w.map.boss) <= w.map.boss.radius);
    if (definition.flags.boss) { clampBoss(w, u); if (u.target && !living.some(t => t.id === u.target && targetValid(t))) u.target = undefined; }
    const explicit = !inSafeZone(u, w.map) ? living.find(t => t.id === u.target && targetValid(t)) : undefined;
    let enemy = explicit;
    if (!enemy && !inSafeZone(u, w.map) && u.order !== 'move' && u.order !== 'retreat' && (definition.flags.boss || definition.flags.keep || w.players[u.team].autoTracking)) {
      const awareness = u.garrison !== undefined ? u.range + w.balance.gates.rangeBonus + w.balance.tuning.combat.garrisonAwarenessBonus : definition.flags.keep ? u.range : definition.flags.boss ? w.balance.tuning.combat.bossAwareness : u.order === 'hold' ? u.range + w.balance.tuning.combat.holdAwarenessBonus : r ? w.balance.doctrine[r.engagement].aggro : w.balance.tuning.combat.defaultAwareness;
      // Defensive doctrine must still notice enemies already within firing range.
      const aggro = ranged ? Math.max(awareness, attackRange) : awareness;
      const priority = definition.flags.hero ? w.players[u.team].heroPriority : r?.priority ?? 'closest';
      const retained = living.find(t => t.id === u.autoTarget && targetValid(t) && !(hasUnitFlag(t.kind, 'gate') && w.gates.find(g => g.id === t.id)?.open) && !blockingGate(w, u, t, [u.garrison ?? -1, t.garrison ?? -1, hasUnitFlag(t.kind, 'gate') ? t.id : -1]) && distance(u, t) <= aggro * w.balance.tuning.combat.targetRetentionMultiplier && withinLeash(t));
      enemy = retained;
      let best = Infinity;
      for (const t of living) {
        // Cheap range checks first: gate tests are the expensive part of this loop.
        // An axis gap beyond the range already proves the distance is out of range.
        const reach = aggro + statsFor(w, t.kind).radius;
        if (Math.abs(u.x - t.x) > reach || Math.abs(u.z - t.z) > reach) continue;
        const d = distance(u, t) - statsFor(w, t.kind).radius;
        if (d > aggro || !targetValid(t)) continue;
        // Neutral boss responds to nearby attackers; ordinary units need an explicit boss order.
        if (hasUnitFlag(t.kind, 'boss') && !definition.flags.keep) continue;
        if (!withinLeash(t)) continue;
        if (hasUnitFlag(t.kind, 'gate') && w.gates.find(g => g.id === t.id)?.open || blockingGate(w, u, t, [u.garrison ?? -1, t.garrison ?? -1, hasUnitFlag(t.kind, 'gate') ? t.id : -1])) continue;
        const preferred = matchesPriority(t, priority);
        const score = d - (preferred ? w.balance.tuning.combat.targetPriorityBias : 0);
        if (score < best && (!retained || preferred && !matchesPriority(retained, priority))) { enemy = t; best = score; }
      }
      u.autoTarget = enemy?.id;
    }
    const barrier = blockingGate(w, u, enemy ?? u.goal, [u.garrison ?? -1, enemy?.garrison ?? -1, enemy && hasUnitFlag(enemy.kind, 'gate') ? enemy.id : -1]);
    if (barrier && enemy) enemy = enemies(w, u.team, barrier.team) ? barrier : undefined;
    else if (barrier && enemies(w, u.team, barrier.team) && u.order !== 'move' && u.order !== 'retreat' && u.order !== 'hold' && w.players[u.team]?.autoTracking) { enemy = barrier; u.autoTarget = barrier.id; }
    const d = enemy ? distance(u, enemy) - statsFor(w, enemy.kind).radius : Infinity;
    if (enemy && d <= attackRange + 1e-6) {
      u.facing = Math.atan2(enemy.x - u.x, enemy.z - u.z);
      if (u.attackTimer === 0) {
        const charge = definition.flags.cavalry && r?.engagement === 'charge' && u.travel > w.balance.tuning.combat.chargeTravelMinimum && !bracedAgainst(w, enemy, u);
        const warcry = activeAura(w, u, 'warcry');
        const aura = hero && isTroop(u.kind) && distance(u, hero) < w.balance.tuning.combat.commandAuraRadius ? 1 + w.players[u.team].training.command * w.balance.tuning.combat.commandAuraDamagePerRank : 1;
        const meleeAttack = definition.attack.style === 'melee' || definition.flags.hero && u.garrison === undefined && (melee || d < w.balance.tuning.combat.meleeReach);
        const damage = (definition.flags.hero && u.garrison === undefined && (melee || d < w.balance.tuning.combat.meleeReach) ? u.meleeDamage : u.damage) * ordinaryAttackModifier(w, u, enemy, meleeAttack) * (charge ? r?.formation === 'wedge' ? w.balance.tuning.combat.chargeWedgeMultiplier : w.balance.tuning.combat.chargeOtherMultiplier : 1) * (warcry ? w.balance.tuning.combat.warcryMultiplier + abilityRank(warcry, 'warcry') * w.balance.tuning.combat.warcryDamagePerRank : 1) * aura * (u.garrison !== undefined ? w.balance.gates.damageBonus : 1);
        damageUnit(w, enemy, u, damage);
        if (charge) {
          const defender = w.regiments.find(r => r.team === enemy!.team && r.index === enemy!.regiment);
          if (defender) defender.cohesion = clamp(defender.cohesion - w.balance.cohesion.chargeLoss, 0, 100);
          w.effects.push({ x: enemy.x, z: enemy.z, radius: 3, life: 0.5, duration: 0.5, color: '#ffd676', kind: 'charge', source: u.id, target: enemy.id });
        }
        u.travel = 0;
        u.attackTimer = u.cooldown / (rally ? w.balance.abilities.rally.attackSpeed + (abilityRank(rally, 'rally') - 1) * w.balance.tuning.combat.rallyAttackSpeedPerRank : 1);
        const kind = meleeAttack ? 'melee' : definition.attack.projectile ?? 'arrow';
        const duration = kind === 'arrow' ? 0.5 : 0.3;
        w.effects.push({ x: u.x, z: u.z, to: { x: enemy.x, z: enemy.z }, color: TEAMS[u.team]?.color ?? '#ffc872', life: duration, duration, radius: 0.3, kind, source: u.id, target: enemy.id,
          height: u.garrison !== undefined ? 6.5 : 0, toHeight: enemy.garrison !== undefined ? 6.5 : 0 });
      }
    } else if (u.speed > 0 && u.garrison === undefined) {
      const goal = definition.flags.boss ? enemy ?? w.map.boss : enemy && u.order !== 'hold' ? enemy : u.goal;
      u.facing = distance(u, goal) > 0.1 ? Math.atan2(goal.x - u.x, goal.z - u.z) : r?.facing ?? u.facing;
      let speed = u.speed * (r && !u.tactical ? w.balance.formations[r.formation].speed : 1) * (rally ? w.balance.abilities.rally.movement : 1) * (u.order === 'retreat' ? w.balance.tuning.combat.retreatSpeedMultiplier : 1);
      if (definition.flags.hero && w.players[u.team].marchWithArmy && !inSafeZone(u, w.map)) {
        const escorts = w.units.filter(t => t.hp > 0 && t.team === u.team && isTroop(t.kind) && t.garrison === undefined && distance(t, u) < w.balance.tuning.combat.heroEscortRadius && !t.tactical && w.regiments.some(group => group.team === u.team && group.index === t.regiment && group.movement === 'follow'));
        if (escorts.length) speed = Math.min(speed, Math.min(...escorts.map(t => t.speed * w.balance.formations[w.regiments.find(group => group.team === t.team && group.index === t.regiment)!.formation].speed)));
      }
      // Stop at the target's hitbox plus weapon reach, even on a large movement tick.
      const amount = ranged && enemy && u.order !== 'hold' ? Math.min(speed * dt, Math.max(0, d - attackRange)) : speed * dt;
      u.travel = Math.min(w.balance.tuning.combat.maxTravelDistance, u.travel + Math.min(distance(u, goal), amount));
      moveWithGates(w, u, goal, amount);
      if (!definition.flags.hero && distance(u, w.map.merchant) < w.map.merchant.radius + statsFor(w, u.kind).radius) {
        const angle = Math.atan2(u.z - w.map.merchant.z, u.x - w.map.merchant.x);
        u.x = w.map.merchant.x + Math.cos(angle) * (w.map.merchant.radius + statsFor(w, u.kind).radius);
        u.z = w.map.merchant.z + Math.sin(angle) * (w.map.merchant.radius + statsFor(w, u.kind).radius);
      }
      u.x = clamp(u.x, -w.map.size.half + 1, w.map.size.half - 1); u.z = clamp(u.z, -w.map.size.half + 1, w.map.size.half - 1);
    }
  }
  for (const u of living) if (u.hp > 0 && !walkable(u, w.map)) Object.assign(u, projectWalkable(u, w.map));
  // Small local separation keeps units readable while allowing loose formation slots.
  for (let i = 0; i < living.length; i++) for (let j = i + 1; j < living.length; j++) {
    const a = living[i], b = living[j];
    // Separation distance never exceeds (4 + 4) * 0.8 = 6.4, so pairs 7+ apart on either axis never interact.
    if (Math.abs(a.x - b.x) >= 7 || Math.abs(a.z - b.z) >= 7) continue;
    if (a.hp <= 0 || b.hp <= 0 || isStructureUnit(a.kind) || isStructureUnit(b.kind) || a.garrison !== undefined || b.garrison !== undefined) continue;
    const d = distance(a, b), min = (statsFor(w, a.kind).radius + statsFor(w, b.kind).radius) * 0.8;
    if (d >= min) continue;
    const angle = d > 0.01 ? Math.atan2(b.z - a.z, b.x - a.x) : (a.id * 1.618) % (Math.PI * 2);
    const push = (min - d) * 0.3;
    const beforeA = { x: a.x, z: a.z }, beforeB = { x: b.x, z: b.z };
    a.x -= Math.cos(angle) * push; a.z -= Math.sin(angle) * push;
    b.x += Math.cos(angle) * push; b.z += Math.sin(angle) * push;
    if (!walkable(a, w.map)) Object.assign(a, projectWalkable(a, w.map)); if (!walkable(b, w.map)) Object.assign(b, projectWalkable(b, w.map));
    if (blockingGate(w, beforeA, a)) Object.assign(a, beforeA); if (blockingGate(w, beforeB, b)) Object.assign(b, beforeB);
  }
  w.units = w.units.filter(u => u.hp > 0);
  for (const boss of w.units.filter(u => hasUnitFlag(u.kind, 'boss'))) clampBoss(w, boss);
  for (const p of w.players) {
    if (p.eliminated) continue;
    if (p.respawn > 0) {
      p.respawn -= dt;
      if (p.respawn <= 0) spawn(w, p.id, 'hero', { ...w.map.territories[p.id].heroSpawn });
    }
  }
}
