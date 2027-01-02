import type { Balance, ItemBonuses } from '../balance';
import { eliteSpec, hasUnitFlag, isTroopDefinition, statsFor, unitDefinition } from './unit-registry';
import { distance, home, type Unit, type World } from '../core';
import { dispatchSkillHooks, grantLevelPoints, type StatRefreshResult } from '../abilities';
import { equipmentBonuses } from '../items';
export const xpRequired = (level: number, balance: Balance) => level * balance.rules.hero.xpPerLevel;
export const maxMana = (player: World['players'][number], balance: Balance) => balance.rules.hero.mana + equipmentBonuses(player, balance).mana;
/** The health and damage a hero starts from, before level, gear and training. A Kingdom hero is weaker (Balance `kingdom.hero`, ADR 0016); his other stats are `stats.hero` in both modes. */
export function heroBase(w: Pick<World, 'balance' | 'kingdom'>) { return w.kingdom ? w.balance.kingdom.hero : classicBase(w.balance); }
const classicBase = ({ stats, tuning }: Balance) => ({ hp: stats.hero.hp, damage: stats.hero.damage, meleeDamageMultiplier: tuning.hero.meleeDamageMultiplier });
/**
 * What fixed bonuses (gear, training, Resilience) are worth to a hero of this World. The Balance has the Classic amounts; in Kingdom
 * health and damage count for the share that the hero's start is of the Classic one (ADR 0016). Shares and other stats are as they stand.
 */
export function heroBonuses<T extends ItemBonuses>(w: Pick<World, 'balance' | 'kingdom'>, bonuses: T): T {
  if (!w.kingdom) return bonuses;
  const start = heroBase(w), classic = classicBase(w.balance), health = start.hp / classic.hp, ranged = start.damage / classic.damage;
  const share = { hp: health, hpRegen: health, ranged, melee: ranged * start.meleeDamageMultiplier / classic.meleeDamageMultiplier };
  const scaled: ItemBonuses = { ...bonuses };
  for (const key of Object.keys(share) as (keyof typeof share)[]) if (scaled[key] !== undefined) scaled[key] *= share[key];
  return scaled as T;
}
function statRefreshValues(w: World, p: World['players'][number], u: World['units'][number], isHero: boolean, isTroop: boolean): Required<StatRefreshResult> {
  const modifiers: Required<StatRefreshResult> = { hpMultiplier: 1, damageMultiplier: 1, meleeDamageMultiplier: 1, cooldownDivisor: 1, hpRegenBonus: 0 };
  dispatchSkillHooks('statRefresh', (_id, hook) => {
    const values = hook(w, p, u, isHero, isTroop);
    if (!values) return;
    if (values.hpMultiplier !== undefined) modifiers.hpMultiplier *= values.hpMultiplier;
    if (values.damageMultiplier !== undefined) modifiers.damageMultiplier *= values.damageMultiplier;
    if (values.meleeDamageMultiplier !== undefined) modifiers.meleeDamageMultiplier *= values.meleeDamageMultiplier;
    if (values.cooldownDivisor !== undefined) modifiers.cooldownDivisor *= values.cooldownDivisor;
    if (values.hpRegenBonus !== undefined) modifiers.hpRegenBonus += values.hpRegenBonus;
  });
  return modifiers;
}
/** Makes a man elite (ADR 0018): the mark is on him, and his numbers go by it from then on. */
export function makeElite(w: World, unit: Unit) {
  unit.elite = true;
  refreshStats(w, unit.team);
}
export function refreshStats(w: World, team: number) {
  const p = w.players[team]; if (!p) return;
  const { vitalityHpPerRank, warfareRangedDamagePerRank, warfareMeleeDamagePerRank } = w.balance.tuning.hero;
  const gear = heroBonuses(w, equipmentBonuses(p, w.balance)), start = heroBase(w);
  const training = heroBonuses(w, { hp: p.training.vitality * vitalityHpPerRank, ranged: p.training.warfare * warfareRangedDamagePerRank, melee: p.training.warfare * warfareMeleeDamagePerRank });
  for (const u of w.units) {
    const definition = unitDefinition(u.kind);
    if (u.team !== team || definition.flags.gate) continue;
    const s = statsFor(w, u.kind), { hp, damage } = definition.flags.hero ? start : s;
    // Keep tiers open technology; combat experience grows the hero. Army
    // upgrades stay small enough for composition and positioning to counter them.
    // A Kingdom building's health is its Balance number: it gains nothing from the Tier (the Keep does).
    const factor = definition.flags.keep ? 1 + (p.tier - 1) * w.balance.tuning.hero.baseHpPerTier : definition.category === 'structure-unit' ? 1 : definition.flags.hero
      ? 1 + (p.level - 1) * w.balance.tuning.hero.heroStatsPerLevel : 1 + (p.tier - 1) * w.balance.tuning.hero.unitStatsPerTier;
    const ratio = u.hp / u.maxHp;
    const troop = isTroopDefinition(u.kind);
    const modifiers = statRefreshValues(w, p, u, definition.flags.hero === true, troop);
    // A Kingdom wall piece has its length's share of the health of a full one.
    const length = definition.flags.wall && u.footprint ? Math.min(1, 2 * u.footprint.halfWidth / w.balance.kingdom.walls.pieceLength) : 1;
    const elite = u.elite ? eliteSpec(w, u.kind) : undefined;
    u.maxHp = hp * length * factor * (elite?.health ?? 1) * modifiers.hpMultiplier + (definition.flags.hero ? gear.hp + training.hp : 0);
    u.hp = u.maxHp * ratio;
    u.damage = (damage * factor * (elite?.damage ?? 1) + (definition.flags.hero ? gear.ranged + training.ranged : 0)) * modifiers.damageMultiplier;
    u.meleeDamage = definition.flags.hero ? (damage * factor * start.meleeDamageMultiplier + gear.melee + training.melee) * modifiers.meleeDamageMultiplier : u.damage;
    u.range = s.range + (definition.flags.hero ? gear.range : 0); u.speed = s.speed * (definition.flags.hero ? 1 + gear.speed : 1);
    u.cooldown = s.cooldown / modifiers.cooldownDivisor;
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
    if (p.level >= p.tier * w.balance.tuning.hero.levelsPerTier) { p.bankedXP += p.xp; p.xp = 0; }
    const gear = heroBonuses(w, equipmentBonuses(p, w.balance));
    p.mana = Math.min(maxMana(p, w.balance), p.mana + (w.balance.rules.hero.manaRegen + gear.manaRegen) * dt);
    for (const ability of Object.keys(p.cooldowns) as (keyof typeof p.cooldowns)[]) p.cooldowns[ability] = Math.max(0, p.cooldowns[ability] - dt);
    const hero = w.units.find(u => u.team === p.id && hasUnitFlag(u.kind, 'hero') && u.hp > 0);
    if (hero) {
      const modifiers = statRefreshValues(w, p, hero, true, false);
      hero.hp = Math.min(hero.maxHp, hero.hp + (w.balance.rules.hero.hpRegen + heroBonuses(w, { hpRegen: modifiers.hpRegenBonus }).hpRegen + gear.hpRegen) * (distance(hero, home(w, p.id).base) < w.balance.tuning.hero.baseRegenRadius ? w.balance.tuning.hero.baseRegenMultiplier : 1) * dt);
    }
  }
}
