import { BALANCES, registerBalance, type Balance } from '../../src/game/balance';

/** The default Balance with the planner switch on (#199), registered once under `planner`; the name for `MatchSettings.balance`. */
export const PLANNER_BALANCE = 'planner';
export function ensurePlannerBalance(): string {
  if (!Object.hasOwn(BALANCES, PLANNER_BALANCE)) {
    const copy = structuredClone(BALANCES.default) as Balance;
    copy.rules.aiPlanner = true as never;
    registerBalance(PLANNER_BALANCE, copy);
  }
  return PLANNER_BALANCE;
}
