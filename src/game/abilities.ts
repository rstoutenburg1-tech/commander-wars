import { ABILITIES, MAP, isTroop } from './config';
import { hasUnitFlag } from './unit-registry';
import { distance, clamp } from './math';
import type { World } from './types';
import { notify } from './world';
import { damageUnit } from './combat';
import { abilityRank, maxMana } from './items';
import { allied, enemies, localPlayer } from './match';
export function cast(w: World, team: number, ability: keyof typeof ABILITIES) {
  const p = w.players[team], spec = w.balance.abilities[ability];
  const hero = w.units.find(u => u.team === team && hasUnitFlag(u.kind, 'hero') && u.hp > 0);
  const rank = abilityRank(p, ability);
  if (w.paused || w.winner !== null || !hero || !rank || p.mana < spec.cost || p.cooldowns[ability] > 0) return false;
  if (ability === 'cleave' && distance(hero, MAP.merchant) < MAP.merchant.radius) return false;
  p.mana -= spec.cost; p.cooldowns[ability] = spec.cooldown;
  if (ability === 'rally') {
    p.rallyUntil = w.time + w.balance.abilities.rally.duration;
    for (const r of w.regiments) if (allied(w, r.team, team) && distance(r.anchor, hero) < w.balance.abilities.rally.radius) r.cohesion = clamp(r.cohesion + w.balance.abilities.rally.cohesion + (rank - 1) * w.balance.tuning.abilities.rallyCohesionPerRank, 0, 100);
  } else if (ability === 'wind') hero.hp = Math.min(hero.maxHp, hero.hp + hero.maxHp * (w.balance.tuning.abilities.windHealBase + (rank - 1) * w.balance.tuning.abilities.windHealPerRank));
  else if (ability === 'cleave') {
    for (const u of w.units) if (enemies(w, team, u.team) && !hasUnitFlag(u.kind, 'keep') && distance(u, hero) < w.balance.abilities.cleave.radius) damageUnit(w, u, hero, hero.meleeDamage * (w.balance.tuning.abilities.cleaveDamageBase + rank * w.balance.tuning.abilities.cleaveDamagePerRank));
  } else if (ability === 'warcry') p.warcryUntil = w.time + w.balance.abilities.warcry.duration;
  else if (ability === 'standfast') p.standfastUntil = w.time + w.balance.abilities.standfast.duration;
  else if (ability === 'ultimate') {
    hero.hp = Math.min(hero.maxHp, hero.hp + hero.maxHp * w.balance.tuning.abilities.ultimateHeroHeal);
    for (const u of w.units) if (allied(w, u.team, team) && u.hp > 0 && isTroop(u.kind) && distance(u, hero) < w.balance.abilities.ultimate.radius) u.hp = Math.min(u.maxHp, u.hp + u.maxHp * w.balance.tuning.abilities.ultimateTroopHeal);
    for (const r of w.regiments) if (allied(w, r.team, team) && distance(r.anchor, hero) < w.balance.abilities.ultimate.radius) r.cohesion = 100;
  }
  const colors = { rally: '#ffdf65', wind: '#65efa1', cleave: '#ffbc65', warcry: '#fb7759', standfast: '#72cdff', ultimate: '#cc9eff' };
  const duration = ability === 'cleave' ? 0.9 : 1.3;
  const radius = ability === 'wind' ? w.balance.tuning.abilities.windEffectRadius : 'radius' in spec ? spec.radius : 0;
  w.effects.push({ x: hero.x, z: hero.z, life: duration, duration, radius, color: colors[ability], kind: ability, source: hero.id, height: hero.garrison !== undefined ? 6.5 : 0 });
  if (team === localPlayer(w)) notify(w, `${ABILITIES[ability].name} activated · ${Math.floor(p.mana)} / ${maxMana(p, w.balance)} mana.`);
  return true;
}
