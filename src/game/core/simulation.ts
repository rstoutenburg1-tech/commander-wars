import type { World } from './types';
import { stepCombat, stepRegiments } from '../combat';
import { stepEconomy } from '../economy';
import { stepAI } from '../ai';
import { progressHero } from '../units';
import { stepObjectives } from './objectives';
import { stepGates } from '../structures';
import { syncObstacles } from './world';
import { beginNavigationTick, endNavigationTick } from './navigation';
export function step(w: World, dt: number) {
  if (w.paused || w.winner !== null) return;
  const effectsAtStart = new Set(w.effects);
  w.time += dt;
  stepEconomy(w, dt);
  stepGates(w, dt);
  syncObstacles(w);
  stepAI(w, dt);
  beginNavigationTick(w.map, w.structures, w.units);
  try {
    stepRegiments(w, dt);
    stepCombat(w, dt);
  } finally {
    endNavigationTick(w.structures);
  }
  progressHero(w, dt);
  stepObjectives(w, dt);
  w.effects = w.effects.filter(e => {
    const projectileVisual = e.kind === 'arrow' || e.kind === 'shot' || e.kind === 'stone' || e.kind === 'impact';
    return projectileVisual && !effectsAtStart.has(e) || (e.life -= dt) > 0;
  });
}
