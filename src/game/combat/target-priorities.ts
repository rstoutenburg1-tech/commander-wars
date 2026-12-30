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

/** The priorities a match offers: a Classic one leaves out the troops no Classic wave holds (ADR 0018). */
export function priorityOptions(kingdom: boolean): [Priority, string][] {
  const classicOnly = (id: string) => !unitDefinitions().some(definition => definition.id === id && definition.category === 'troop' && !definition.trainable);
  return (Object.entries(targetPriorities()) as [Priority, string][]).filter(([id]) => kingdom || classicOnly(id));
}
