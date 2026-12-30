import defaultBalance from './balance-default';
import { cloneDefinition, deepFreeze } from '../core';
import { STRUCTURES, type StructureId } from '../structures';
import { validateUtility, type UtilityBalance } from './utility';

export type Cost = { gold: number; wood: number; ore: number };
export interface ItemBonuses { melee?: number; ranged?: number; hp?: number; mitigation?: number; speed?: number; range?: number; mana?: number; manaRegen?: number; hpRegen?: number }
export type AbilityBalance = { cost: number; cooldown: number; [numberName: string]: number };
type DeepMutable<T> = T extends readonly (infer U)[] ? DeepMutable<U>[] : T extends object ? { -readonly [K in keyof T]: DeepMutable<T[K]> } : T;

export interface TerritoryRuleProfile {
  structureUpgrades: Record<string, Record<number, { cost: Cost; time: number; requiresTier?: number }>>;
  buildableStructures: StructureId[];
  structureCardRows: Record<string, string>;
  structureCommands: ('production' | 'support' | 'workshop')[];
  territoryPanel?: {
    label: string; detail: string; description: string;
    selection: {
      title: string; statsPrefix: string; emptyStats: string; nextWave: string;
      construction: string; idleExtra: string; portraitClass: string;
      manageLabel: string; capturedGateLabel: string;
    };
  };
  playerAggregates: ('structureLevels' | 'structureIncome')[];
  incomeOrder: 'beforeRecruitment' | 'afterRecruitment';
  constructionTargets: ('keep')[];
  productionTimer: 'player' | 'structure';
  productionRegiment: 'player' | 'territory';
  productionPositions: 'territory' | 'site';
  rosterIndexStride: number;
  productionStatus: 'aggregate' | 'perStructure' | 'unchanged';
  pausedProductionMessage?: string;
  readyMessage: string;
  maximumLevelMessage: string;
  resourceFailureText: string;
  failureNotifications: 'seatZero' | 'silent';
  constructionLocks: ('sameStructure' | 'sameSite' | 'sameTerritoryKind')[];
}

type SourceBalance = typeof defaultBalance;

function normalizeBalance(source: SourceBalance): Omit<SourceBalance, 'upgrades' | 'territoryBuilds'> & {
  keepUpgrades: Record<number, { cost: Cost; time: number; requiresTier: number }>;
  territoryRules: Record<'home' | 'captured', TerritoryRuleProfile>;
} {
  const { upgrades, territoryBuilds, ...data } = cloneDefinition(source);
  validateUtility(data.utility);
  const { base: keepUpgrades, ...homeUpgrades } = upgrades;
  const capturedUpgrades = Object.fromEntries(Object.entries(territoryBuilds).map(([id, spec]) => [id, { 1: spec }]));
  return {
    ...data,
    keepUpgrades,
    territoryRules: {
      home: {
        structureUpgrades: homeUpgrades, buildableStructures: Object.keys(STRUCTURES) as StructureId[],
        structureCardRows: { q: 'selected' }, structureCommands: ['production', 'support', 'workshop'],
        playerAggregates: ['structureLevels', 'structureIncome'], incomeOrder: 'beforeRecruitment', constructionTargets: ['keep'],
        productionTimer: 'player', productionRegiment: 'player', productionPositions: 'territory', rosterIndexStride: 1,
        productionStatus: 'aggregate', pausedProductionMessage: 'Paused · saving resources', readyMessage: '{label} level {to} ready.',
        maximumLevelMessage: 'Maximum prototype level', resourceFailureText: 'Need {gold} gold / {wood} wood / {ore} ore',
        failureNotifications: 'seatZero', constructionLocks: ['sameStructure', 'sameTerritoryKind'],
      },
      captured: {
        structureUpgrades: capturedUpgrades, buildableStructures: Object.keys(territoryBuilds) as StructureId[],
        structureCardRows: Object.fromEntries((Object.keys(territoryBuilds) as StructureId[]).slice(0, 4).map((structure, index) => [(['a', 's', 'd', 'f'] as const)[index], structure])), structureCommands: [],
        territoryPanel: {
          label: 'Territory', detail: 'Manage', description: 'See construction and choose the regiment for local waves.',
          selection: {
            title: '{team} territory · captured', statsPrefix: 'Buildings: ', emptyStats: 'none yet',
            nextWave: ' · next local wave {seconds}s', construction: 'Building {building} · {seconds}s',
            idleExtra: 'Use the command card to build here.', portraitClass: 'kind-outpost',
            manageLabel: 'Manage territory', capturedGateLabel: 'Captured gate',
          },
        },
        playerAggregates: [], incomeOrder: 'afterRecruitment', constructionTargets: [],
        productionTimer: 'structure', productionRegiment: 'territory', productionPositions: 'site', rosterIndexStride: 0,
        productionStatus: 'unchanged', readyMessage: 'Captured base {site}: {label} ready.',
        maximumLevelMessage: 'Already built', resourceFailureText: 'Insufficient resources',
        failureNotifications: 'silent', constructionLocks: ['sameSite'],
      },
    },
  };
}

/** JSON-compatible numeric rules selected once when a match is created. */
export type Balance = DeepMutable<Omit<ReturnType<typeof normalizeBalance>, 'stats' | 'troopCosts' | 'keepUpgrades' | 'territoryRules' | 'skills' | 'utility' | 'items' | 'shopTomes' | 'productionIntervals' | 'abilities'> & {
  stats: Record<string, { hp: number; damage: number; range: number; speed: number; cooldown: number; cost: number; xp: number; radius: number; chargeMultiplier?: number }>;
  troopCosts: Record<string, Cost>;
  keepUpgrades: Record<number, { cost: Cost; time: number; requiresTier: number }>;
  territoryRules: Record<'home' | 'captured', TerritoryRuleProfile>;
  abilities: Record<string, AbilityBalance> & typeof defaultBalance.abilities;
  skills: Record<string, { max: number; level: number; tier: number; prerequisiteRank?: number }>;
  shopTomes: Record<string, { buy: number }>;
  items: Record<string, { buy: number; sell: number; bonuses: ItemBonuses; tier?: number; cost?: Cost; craftTime?: number }>;
  productionIntervals: number[];
  utility: UtilityBalance;
}>;

/** Add named definitions here when a rebalance needs to coexist with the default. */
const balances = {} as Record<string, Balance>;
let defaultEntry: Balance | undefined;
Object.defineProperty(balances, 'default', {
  enumerable: true,
  get: () => defaultEntry ??= deepFreeze(normalizeBalance(defaultBalance) as unknown as Balance),
});
export const BALANCES = balances;

/** Register an isolated immutable definition. The returned cleanup removes this exact entry. */
export function registerBalance(name: string, balance: Balance): () => void {
  if (!name.trim() || name === 'default' || Object.hasOwn(BALANCES, name)) throw new Error(`Balance name is unavailable: ${name}`);
  validateUtility(balance.utility);
  const entry = deepFreeze(cloneDefinition(balance));
  BALANCES[name] = entry;
  return () => { if (BALANCES[name] === entry) delete BALANCES[name]; };
}
