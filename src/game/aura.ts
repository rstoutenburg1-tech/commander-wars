import type { SkillId } from './config';
import { skillDefinition, skillDefinitions } from './ability-registry';
import { abilityRank } from './items';
import { allied } from './match';
import { distance } from './math';
import { hasUnitFlag } from './unit-registry';
import type { Player, Unit, World } from './types';

export function activeAura(world: World, unit: Unit, id: SkillId): Player | undefined {
  if (!skillDefinition(id).auraChannels?.length) return;
  const radius = world.balance.abilities[id].radius;
  return world.players.filter(player => allied(world, player.id, unit.team) && (player.auraTimers[id] ?? 0) > world.time &&
    world.units.some(hero => hero.hp > 0 && hasUnitFlag(hero.kind, 'hero') && hero.team === player.id && distance(hero, unit) < radius))
    .sort((a, b) => abilityRank(b, id) - abilityRank(a, id))[0];
}

export interface AuraRingData {
  id: SkillId;
  radius: number;
  until: number;
  ringColor: string;
  emblem: { style: 'flag' | 'chevrons' | 'shield'; color: string };
}

export function auraRingData(world: World, team: number): AuraRingData[] {
  const player = world.players[team];
  if (!player) return [];
  return skillDefinitions().flatMap(definition => definition.auraVisual ? [{
    id: definition.id,
    radius: world.balance.abilities[definition.id].radius,
    until: player.auraTimers[definition.id] ?? 0,
    ringColor: definition.auraVisual.ringColor,
    emblem: { ...definition.auraVisual.emblem },
  }] : []);
}
