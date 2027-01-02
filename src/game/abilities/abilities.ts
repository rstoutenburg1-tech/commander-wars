import './ability-default-hooks';
import { abilityDefinition, hasAbilityDefinition } from './ability-registry';
import { abilityHook, type CastHookContext } from './ability-hooks';
import { resolveBalanceNumber } from '../balance';
import { localPlayer, type World } from '../core';
import { announceTo } from '../kingdom';
import { damageUnit } from '../combat';
import { abilityRank } from './progression';
import { hasUnitFlag, maxMana } from '../units';

export function cast(w: World, team: number, ability: string) {
  if (!hasAbilityDefinition(ability)) return false;
  const definition = abilityDefinition(ability), p = w.players[team], spec = w.balance.abilities[ability];
  const hero = w.units.find(unit => unit.team === team && hasUnitFlag(unit.kind, 'hero') && unit.hp > 0);
  const rank = abilityRank(p, ability);
  if (w.paused || w.winner !== null || !hero || !rank || p.mana < spec.cost || p.cooldowns[ability] > 0) return false;
  const context: CastHookContext = { world: w, team, player: p, hero, rank, damageUnit };
  if (abilityHook('canCast', ability)?.(context) === false) return false;
  p.mana -= spec.cost; p.cooldowns[ability] = spec.cooldown;
  abilityHook('onCast', ability)?.(context);
  const effect = definition.effect;
  const radius = abilityHook('castRadius', ability)?.(w) ?? resolveBalanceNumber(w.balance, effect.radiusSource, ability) ?? 0;
  w.effects.push({ x: hero.x, z: hero.z, life: effect.duration, duration: effect.duration, radius, color: effect.color, kind: ability, source: hero.id, height: hero.garrison !== undefined ? 6.5 : 0 });
  if (w.kingdom || team === localPlayer(w)) announceTo(w, [team], `${definition.name} activated · ${Math.floor(p.mana)} / ${maxMana(p, w.balance)} mana.`);
  return true;
}
