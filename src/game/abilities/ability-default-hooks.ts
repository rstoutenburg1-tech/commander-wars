import { blowStopped, materialFactor, targetGap } from '../kingdom';
import { changeCohesion, distance, allied, enemies, type World } from '../core';
import { abilityRank } from './progression';
import { hasUnitFlag, isTroopDefinition } from '../units';
import { activeAura } from './aura';
import { registerAbilityHook, type AuraTickResult, type StatRefreshResult } from './ability-hooks';

registerAbilityHook('canCast', 'cleave', ({ world, hero }) => distance(hero, world.map.merchant) >= world.map.merchant.radius);
registerAbilityHook('onCast', 'rally', ({ world, team, player, hero, rank }) => {
  player.auraTimers.rally = world.time + world.balance.abilities.rally.duration;
  for (const regiment of world.regiments) if (allied(world, regiment.team, team) && distance(regiment.anchor, hero) < world.balance.abilities.rally.radius) changeCohesion(world, regiment, 'ability', { to: regiment.cohesion + world.balance.abilities.rally.cohesion + (rank - 1) * world.balance.tuning.abilities.rallyCohesionPerRank });
});
registerAbilityHook('onCast', 'wind', ({ world, hero, rank }) => {
  hero.hp = Math.min(hero.maxHp, hero.hp + hero.maxHp * (world.balance.tuning.abilities.windHealBase + (rank - 1) * world.balance.tuning.abilities.windHealPerRank));
});
/** Kingdom: a fixed number for each rank, by the damage a hero starts with; it does not grow with him (ADR 0016). */
export function sweepDamage(world: World, rank: number) {
  const { share, sharePerRank } = world.balance.kingdom.sweep, base = world.balance.stats.hero.damage * world.balance.tuning.hero.meleeDamageMultiplier;
  return base * (share + (rank - 1) * sharePerRank);
}
registerAbilityHook('castRadius', 'cleave', world => world.kingdom ? world.balance.tuning.combat.meleeReach : undefined);
registerAbilityHook('onCast', 'cleave', ({ world, team, hero, rank, damageUnit }) => {
  if (world.kingdom) {
    // Whoever his own blows reach from where he stands, all round him, by the same measure.
    for (const unit of world.units) if (unit.hp > 0 && enemies(world, team, unit.team) && (!hasUnitFlag(unit.kind, 'keep') || unit.build) && targetGap(world, hero, unit) <= world.balance.tuning.combat.meleeReach) {
      const factor = materialFactor(world, hero, unit);
      if (factor > 0 && !blowStopped(world, hero, unit)) damageUnit(world, unit, hero, factor * sweepDamage(world, rank));
    }
    return;
  }
  for (const unit of world.units) if (enemies(world, team, unit.team) && (!hasUnitFlag(unit.kind, 'keep') || unit.build) && distance(unit, hero) < world.balance.abilities.cleave.radius) damageUnit(world, unit, hero, hero.meleeDamage * (world.balance.tuning.abilities.cleaveDamageBase + rank * world.balance.tuning.abilities.cleaveDamagePerRank));
});
registerAbilityHook('onCast', 'warcry', ({ world, player }) => { player.auraTimers.warcry = world.time + world.balance.abilities.warcry.duration; });
registerAbilityHook('onCast', 'standfast', ({ world, player }) => { player.auraTimers.standfast = world.time + world.balance.abilities.standfast.duration; });
registerAbilityHook('onCast', 'ultimate', ({ world, team, hero }) => {
  hero.hp = Math.min(hero.maxHp, hero.hp + hero.maxHp * world.balance.tuning.abilities.ultimateHeroHeal);
  for (const unit of world.units) if (allied(world, unit.team, team) && unit.hp > 0 && isTroopDefinition(unit.kind) && distance(unit, hero) < world.balance.abilities.ultimate.radius) unit.hp = Math.min(unit.maxHp, unit.hp + unit.maxHp * world.balance.tuning.abilities.ultimateTroopHeal);
  for (const regiment of world.regiments) if (allied(world, regiment.team, team) && distance(regiment.anchor, hero) < world.balance.abilities.ultimate.radius) changeCohesion(world, regiment, 'ability', { to: 100 });
});

registerAbilityHook('auraTick', 'rally', (world, unit) => {
  const player = activeAura(world, unit, 'rally');
  if (!player) return;
  const rank = abilityRank(player, 'rally');
  return { player, rank, movement: world.balance.abilities.rally.movement, attackSpeed: world.balance.abilities.rally.attackSpeed + (rank - 1) * world.balance.tuning.combat.rallyAttackSpeedPerRank } satisfies AuraTickResult;
});
registerAbilityHook('auraTick', 'warcry', (world, unit) => {
  const player = activeAura(world, unit, 'warcry');
  if (!player) return;
  const rank = abilityRank(player, 'warcry');
  return { player, rank, attackDamage: world.balance.tuning.combat.warcryMultiplier + rank * world.balance.tuning.combat.warcryDamagePerRank } satisfies AuraTickResult;
});
registerAbilityHook('damageModifier', 'standfast', (world, victim) => {
  const player = activeAura(world, victim, 'standfast');
  return player ? 1 - (world.balance.tuning.combat.standfastReduction + abilityRank(player, 'standfast') * world.balance.tuning.combat.standfastReductionPerRank) : undefined;
});
registerAbilityHook('onHeroDeath', 'rally', (_world, player) => { player.auraTimers.rally = 0; });

registerAbilityHook('aiUse', 'wind', context => {
  const { world, player, hero } = context;
  if (hero && hero.hp < hero.maxHp * world.balance.tuning.ai.heroHealThreshold) context.cast(world, player.id, 'wind');
});
registerAbilityHook('aiUse', 'rally', context => {
  const { world, player, hero, visible } = context;
  if (hero && visible.some(unit => distance(unit, hero) < world.balance.tuning.ai.rallyTriggerRadius)) context.cast(world, player.id, 'rally');
});
registerAbilityHook('aiUse', 'cleave', context => {
  const { world, player, hero, visible, tactics } = context;
  if (tactics && hero && visible.some(unit => distance(unit, hero) < world.balance.tuning.ai.rallyTriggerRadius)) context.cast(world, player.id, 'cleave');
});

registerAbilityHook('statRefresh', 'resilience', (world, player, _unit, isHero) => isHero
  ? {
      hpMultiplier: 1 + player.skills.resilience * world.balance.tuning.hero.resilienceHpPerRank,
      hpRegenBonus: player.skills.resilience * world.balance.tuning.hero.resilienceRegenPerRank,
    } satisfies StatRefreshResult : undefined);
registerAbilityHook('statRefresh', 'discipline', (world, player, _unit, _isHero, isTroop) => isTroop
  ? { hpMultiplier: 1 + player.skills.discipline * world.balance.tuning.hero.disciplineHpPerRank } satisfies StatRefreshResult : undefined);
registerAbilityHook('statRefresh', 'martial', (world, player, _unit, isHero) => isHero
  ? {
      damageMultiplier: 1 + player.skills.martial * world.balance.tuning.hero.martialDamagePerRank,
      meleeDamageMultiplier: 1 + player.skills.martial * world.balance.tuning.hero.martialDamagePerRank,
      cooldownDivisor: 1 + player.skills.martial * world.balance.tuning.hero.martialAttackSpeedPerRank,
    } satisfies StatRefreshResult : undefined);
registerAbilityHook('statRefresh', 'inspiration', (world, player, _unit, isHero, isTroop) => !isHero && isTroop
  ? { damageMultiplier: 1 + player.skills.inspiration * world.balance.tuning.hero.inspirationDamagePerRank } satisfies StatRefreshResult : undefined);
registerAbilityHook('cohesionRecovery', 'discipline', ({ world, player, moving, nearHero }) =>
  !moving || nearHero ? player.skills.discipline * world.balance.tuning.regiments.disciplineRecoveryPerRank : 0);
