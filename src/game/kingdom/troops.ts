import type { World } from '../core';

/** The most troops a seat may have: one number for all in Kingdom (ADR 0016), the army cap in a classic match. */
export const troopCap = (w: World): number => w.kingdom ? w.balance.kingdom.troops.max : w.balance.rules.armyCap;

/** The most units one action may name. Kingdom: room for every troop, the hero and every builder. */
export const selectionLimit = (w: World) => w.kingdom ? w.balance.kingdom.troops.max + 1 + w.balance.kingdom.troops.builders : w.balance.rules.armyCap + 1;
