import type { Balance } from './balance';
import { isTroop } from './config';
import { distance } from './math';
import type { World } from './types';
import { grantLevelPoints } from './skills';
import { equipmentBonuses, maxMana } from './items';
import { hasUnitFlag, unitDefinition } from './unit-registry';
export const xpRequired = (level: number, balance: Balance) => level * balance.rules.hero.xpPerLevel;
export function refreshStats(w: World, team: number) {
  const p = w.players[team]; if (!p) return;
  const gear = equipmentBonuses(p, w.balance);
  for (const u of w.units) {
    const definition = unitDefinition(u.kind);
    if (u.team !== team || definition.flags.gate) continue;
    const s = w.balance.stats[definition.statsKey];
    // Keep tiers open technology; combat experience grows the hero. Army
    // upgrades stay small enough for composition and positioning to counter them.
    const factor = definition.flags.keep ? 1 + (p.tier - 1) * w.balance.tuning.hero.baseHpPerTier : definition.flags.hero
      ? 1 + (p.level - 1) * w.balance.tuning.hero.heroStatsPerLevel : 1 + (p.tier - 1) * w.balance.tuning.hero.unitStatsPerTier;
    const ratio = u.hp / u.maxHp;
    const troop = isTroop(u.kind);
    u.maxHp = s.hp * factor * (definition.flags.hero ? 1 + p.skills.resilience * w.balance.tuning.hero.resilienceHpPerRank : troop ? 1 + p.skills.discipline * w.balance.tuning.hero.disciplineHpPerRank : 1) + (definition.flags.hero ? gear.hp + p.training.vitality * w.balance.tuning.hero.vitalityHpPerRank : 0);
    u.hp = u.maxHp * ratio;
    u.damage = (s.damage * factor + (definition.flags.hero ? gear.ranged + p.training.warfare * w.balance.tuning.hero.warfareRangedDamagePerRank : 0)) * (definition.flags.hero ? 1 + p.skills.martial * w.balance.tuning.hero.martialDamagePerRank : troop ? 1 + p.skills.inspiration * w.balance.tuning.hero.inspirationDamagePerRank : 1);
    u.meleeDamage = definition.flags.hero ? (s.damage * factor * w.balance.tuning.hero.meleeDamageMultiplier + gear.melee + p.training.warfare * w.balance.tuning.hero.warfareMeleeDamagePerRank) * (1 + p.skills.martial * w.balance.tuning.hero.martialDamagePerRank) : u.damage;
    u.range = s.range + (definition.flags.hero ? gear.range : 0); u.speed = s.speed * (definition.flags.hero ? 1 + gear.speed : 1);
    u.cooldown = s.cooldown / (definition.flags.hero ? 1 + p.skills.martial * w.balance.tuning.hero.martialAttackSpeedPerRank : 1);
  }
}
export function progressHero(w: World, dt: number) {
  for (const p of w.players) {
    if (p.eliminated) continue;
    let changed = false;
    while (p.level < p.tier * w.balance.tuning.hero.levelsPerTier && p.xp >= xpRequired(p.level, w.balance)) {
      p.xp -= xpRequired(p.level, w.balance); p.level++; changed = true;
    }
    if (changed) refreshStats(w, p.id);
    grantLevelPoints(p);
    if (p.level === p.tier * w.balance.tuning.hero.levelsPerTier) { p.bankedXP += p.xp; p.xp = 0; }
    const gear = equipmentBonuses(p, w.balance);
    p.mana = Math.min(maxMana(p, w.balance), p.mana + (w.balance.rules.hero.manaRegen + gear.manaRegen) * dt);
    for (const ability of Object.keys(p.cooldowns) as (keyof typeof p.cooldowns)[]) p.cooldowns[ability] = Math.max(0, p.cooldowns[ability] - dt);
    const hero = w.units.find(u => u.team === p.id && hasUnitFlag(u.kind, 'hero') && u.hp > 0);
    if (hero) hero.hp = Math.min(hero.maxHp, hero.hp + (w.balance.rules.hero.hpRegen + p.skills.resilience * w.balance.tuning.hero.resilienceRegenPerRank + gear.hpRegen) * (distance(hero, w.map.territories[p.id].base) < w.balance.tuning.hero.baseRegenRadius ? w.balance.tuning.hero.baseRegenMultiplier : 1) * dt);
  }
}
