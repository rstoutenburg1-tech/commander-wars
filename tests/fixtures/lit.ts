import type { World } from '../../src/game/core';

/**
 * For rules tests that are not about fog of war (ADR 0016): every seat sees the whole Map, so that orders and placing are answered
 * by the rules under test alone. Nobody eats (kingdom-food.test.ts has that), and computer seats stand idle (kingdom-ai.test.ts has them). The World gets a Balance of its own.
 */
export function lit(w: World): World {
  if (!w.kingdom) return w;
  const balance = structuredClone(w.balance);
  const radius = balance.kingdom.sight.radius as Record<string, number>;
  for (const kind of Object.keys(radius)) radius[kind] = 2000;
  balance.kingdom.sight.unfinished = 2000;
  const eats = balance.kingdom.food.eats as Record<string, number>;
  for (const kind of Object.keys(eats)) eats[kind] = 0;
  w.balance = balance;
  w.aiEnabled = false;
  return w;
}
