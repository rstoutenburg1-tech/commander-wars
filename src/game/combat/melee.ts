import { unitDefinition } from '../units';

/** Seconds from the swing starting until its visible strike frame. */
export function meleeHitDelay(kind: string): number {
  const { model } = unitDefinition(kind);
  return model.hitFrame ?? (model.attackDuration ?? 0.36) * 0.5;
}
