import type { Player, Unit, World } from '../core';
import { skillDefinitions, type Ability, type SkillId } from './ability-registry';

export type AbilityHookName = 'canCast' | 'onCast' | 'auraTick' | 'damageModifier' | 'statRefresh' | 'cohesionRecovery' | 'onHeroDeath' | 'aiUse' | 'castRadius';
export interface CastHookContext {
  world: World; team: number; player: Player; hero: Unit; rank: number;
  damageUnit: (world: World, victim: Unit, attacker: Unit, amount: number) => void;
}
export interface AuraTickResult {
  player: Player;
  rank: number;
  movement?: number;
  attackSpeed?: number;
  attackDamage?: number;
}
export interface StatRefreshResult {
  hpMultiplier?: number;
  damageMultiplier?: number;
  meleeDamageMultiplier?: number;
  cooldownDivisor?: number;
  hpRegenBonus?: number;
}
export interface CohesionRecoveryContext { world: World; player: Player; moving: boolean; nearHero: boolean }
export interface AIAbilityContext {
  world: World; player: Player; hero?: Unit; visible: readonly Unit[]; tactics: boolean;
  cast: (world: World, team: number, ability: Ability) => boolean;
}
export type AbilityHooks = {
  canCast: (context: CastHookContext) => boolean;
  onCast: (context: CastHookContext) => void;
  auraTick: (world: World, unit: Unit) => AuraTickResult | undefined;
  damageModifier: (world: World, victim: Unit, attacker: Unit, amount: number) => number | undefined;
  statRefresh: (world: World, player: Player, unit: Unit, isHero: boolean, isTroop: boolean) => StatRefreshResult | undefined;
  cohesionRecovery: (context: CohesionRecoveryContext) => number | undefined;
  onHeroDeath: (world: World, player: Player) => void;
  aiUse: (context: AIAbilityContext) => void;
  /** The radius the cast's effect shows, where it is not the one its definition names. */
  castRadius: (world: World) => number | undefined;
};

type HookFor<Name extends AbilityHookName> = AbilityHooks[Name];
const hooks: { [Name in AbilityHookName]: Map<SkillId, HookFor<Name>> } = {
  canCast: new Map(), onCast: new Map(), auraTick: new Map(), damageModifier: new Map(), statRefresh: new Map(), cohesionRecovery: new Map(), onHeroDeath: new Map(), aiUse: new Map(), castRadius: new Map(),
};

export function registerAbilityHook<Name extends AbilityHookName>(name: Name, id: SkillId, hook: HookFor<Name>): () => void {
  const registry = hooks[name] as Map<SkillId, HookFor<Name>>;
  if (registry.has(id)) throw new Error(`Ability hook is already registered: ${name}/${id}`);
  registry.set(id, hook);
  return () => { if (registry.get(id) === hook) registry.delete(id); };
}

export function abilityHook<Name extends AbilityHookName>(name: Name, id: SkillId): HookFor<Name> | undefined {
  return (hooks[name] as Map<SkillId, HookFor<Name>>).get(id);
}

export function dispatchSkillHooks<Name extends AbilityHookName>(
  name: Name,
  visit: (id: SkillId, hook: HookFor<Name>) => void,
  definitions: readonly { id: SkillId }[] = skillDefinitions(),
) {
  for (const definition of definitions) {
    const hook = abilityHook(name, definition.id);
    if (hook) visit(definition.id, hook);
  }
}
