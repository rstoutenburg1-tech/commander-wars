export const DAMAGE_NUMBER_DURATION = 0.9;
export const DAMAGE_NUMBER_BATCH_WINDOW = 0.15;
export const DAMAGE_NUMBER_LIMIT = 40;
export const DAMAGE_NUMBER_RISE = 34;

/** Phase 10 owns the final palette; keep these names stable for palette updates. */
export const DAMAGE_NUMBER_COLORS = {
  friendly: '#9df06c',
  enemy: '#ff8f70',
} as const;

export type DamageNumberRelation = keyof typeof DAMAGE_NUMBER_COLORS;

export interface DamageNumber {
  id: number;
  unitId: number;
  amount: number;
  x: number;
  z: number;
  height: number;
  color: string;
  createdAt: number;
}

interface PendingDamage {
  unitId: number;
  amount: number;
  x: number;
  z: number;
  height: number;
  color: string;
  startedAt: number;
}

export interface DamageNumberState {
  enabled: boolean;
  nextId: number;
  numbers: DamageNumber[];
  pending: PendingDamage[];
  hpByUnit: Map<number, number>;
}

export function createDamageNumberState(enabled = false): DamageNumberState {
  return { enabled, nextId: 1, numbers: [], pending: [], hpByUnit: new Map() };
}

export function setDamageNumbersEnabled(state: DamageNumberState, enabled: boolean): void {
  state.enabled = enabled;
  if (!enabled) {
    state.numbers.length = 0;
    state.pending.length = 0;
  }
}

export function damageNumberColor(relation: DamageNumberRelation): string {
  return DAMAGE_NUMBER_COLORS[relation];
}

function removePendingForUnit(state: DamageNumberState, unitId: number): void {
  for (let index = state.pending.length - 1; index >= 0; index--) {
    if (state.pending[index].unitId === unitId) state.pending.splice(index, 1);
  }
}

function publishPending(state: DamageNumberState, pending: PendingDamage, now: number): void {
  const amount = Math.round(pending.amount);
  if (amount < 1) return;
  if (state.numbers.length === DAMAGE_NUMBER_LIMIT) state.numbers.shift();
  state.numbers.push({
    id: state.nextId++, unitId: pending.unitId, amount,
    x: pending.x, z: pending.z, height: pending.height, color: pending.color, createdAt: now,
  });
}

function makeRoom(state: DamageNumberState): void {
  if (state.pending.length + state.numbers.length < DAMAGE_NUMBER_LIMIT) return;
  const oldestPending = state.pending[0];
  const oldestNumber = state.numbers[0];
  if (oldestPending && (!oldestNumber || oldestPending.startedAt <= oldestNumber.createdAt)) state.pending.shift();
  else if (oldestNumber) state.numbers.shift();
}

/** Track every snapshot so disabled or hidden damage cannot appear later when a unit becomes visible. */
export function observeDamage(
  state: DamageNumberState,
  unitId: number,
  hp: number,
  x: number,
  z: number,
  height: number,
  relation: DamageNumberRelation,
  visible: boolean,
  now: number,
): void {
  if (!Number.isFinite(hp)) return;
  const previousHp = state.hpByUnit.get(unitId);
  state.hpByUnit.set(unitId, hp);
  if (previousHp === undefined) return;
  const drop = previousHp - hp;
  if (drop <= 0) return;
  if (!state.enabled || !visible) {
    removePendingForUnit(state, unitId);
    return;
  }

  const color = damageNumberColor(relation);
  let pending = state.pending.find(batch => batch.unitId === unitId);
  if (pending && now - pending.startedAt >= DAMAGE_NUMBER_BATCH_WINDOW) {
    publishPending(state, pending, now);
    removePendingForUnit(state, unitId);
    pending = undefined;
  }
  if (pending) {
    pending.amount += drop;
    pending.x = x; pending.z = z; pending.height = height; pending.color = color;
  } else {
    makeRoom(state);
    state.pending.push({ unitId, amount: drop, x, z, height, color, startedAt: now });
  }
}

/** Advance active numbers and publish completed short damage batches. Mutates the reusable state. */
export function advanceDamageNumbers(state: DamageNumberState, now: number): void {
  if (!Number.isFinite(now)) return;
  for (let index = state.numbers.length - 1; index >= 0; index--) {
    if (now - state.numbers[index].createdAt >= DAMAGE_NUMBER_DURATION) state.numbers.splice(index, 1);
  }
  for (let index = 0; index < state.pending.length;) {
    const pending = state.pending[index];
    if (now - pending.startedAt < DAMAGE_NUMBER_BATCH_WINDOW) { index++; continue; }
    publishPending(state, pending, now);
    state.pending.splice(index, 1);
  }
}

export function damageNumberProgress(ageSeconds: number): number {
  return Math.max(0, Math.min(1, ageSeconds / DAMAGE_NUMBER_DURATION));
}

export function damageNumberRise(ageSeconds: number): number {
  return DAMAGE_NUMBER_RISE * damageNumberProgress(ageSeconds);
}

export function damageNumberOpacity(ageSeconds: number): number {
  return 1 - damageNumberProgress(ageSeconds);
}
