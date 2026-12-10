import { unitDefinitions, type TroopKind, type UnitKindWithFlag } from '../units';

export type Priority = 'closest' | 'ranged' | UnitKindWithFlag<'hero'> | TroopKind | UnitKindWithFlag<'keep'>;

const titleCase = (value: string) => `${value[0]?.toUpperCase() ?? ''}${value.slice(1)}`;
let cachedPriorities: Readonly<Record<Priority, string>> | undefined;

/** Unit-specific target entries follow the order of registered unit definitions. */
export function targetPriorities(): Readonly<Record<Priority, string>> {
  return cachedPriorities ??= Object.freeze(Object.fromEntries([
    ['closest', 'Nearest'],
    ...unitDefinitions().filter(definition => definition.flags.hero).map(definition => [definition.id, 'Heroes'] as const),
    ['ranged', 'Ranged troops'],
    ...unitDefinitions().filter(definition => definition.category === 'troop').map(definition => [definition.id, titleCase(definition.hud.plural ?? definition.hud.name)] as const),
    ...unitDefinitions().filter(definition => definition.flags.keep).map(definition => [definition.id, 'Keeps'] as const),
  ]) as Record<Priority, string>);
}
