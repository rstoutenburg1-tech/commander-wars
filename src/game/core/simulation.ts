import type { World } from './types';
import { stepCombat, stepRegiments } from '../combat';
import { stepEconomy } from '../economy';
import { stepAI } from '../ai';
import { progressHero } from '../units';
import { stepObjectives } from './objectives';
import { stepGates } from '../structures';
import { syncObstacles } from './world';
import { isKingdom, stepBoarding, stepBreaches, stepDefeat, stepEscorts, stepFood, stepGoods, stepKegs, stepKingdom, stepKingdomAI, stepLevels, stepPlans, stepQuarry, stepSight, stepTiers, stepTrade, stepTraining } from '../kingdom';
import { beginNavigationTick, endNavigationTick, refreshNavigationTick } from './navigation';
export function step(w: World, dt: number) {
  if (w.paused || w.winner !== null) return;
  const effectsAtStart = new Set(w.effects);
  w.time += dt;
  w.step = (w.step ?? 0) + 1;
  // A Kingdom match has no classic income, waves or construction, and no classic AI (ADR 0016); it spawns no boss.
  const kingdom = isKingdom(w);
  if (!kingdom) stepEconomy(w, dt);
  stepGates(w, dt);
  syncObstacles(w);
  // The AI's orders place every soldier on ground its body fits on (slotGround, #142): hundreds of ground queries a tick, so they
  // share one navigation grid with combat. The Map's ground does not change after syncObstacles; the footprints are checked again
  // before anyone moves, in case the AI built something.
  const structuresAtStart = w.structures;
  beginNavigationTick(w.map, w.structures, w.units);
  try {
    // Kingdom: the computer players choose, builders are given their places and do their work, producers make goods, Carts haul them, everybody eats and Caravans trade (ADR 0016).
    if (kingdom) { stepKingdomAI(w); stepPlans(w); stepKingdom(w, dt); stepGoods(w, dt); stepFood(w, dt); stepTrade(w); } else stepAI(w, dt);
    refreshNavigationTick(w.map, w.structures, w.units);
    if (kingdom) { stepEscorts(w); stepKegs(w, dt); }
    stepRegiments(w, dt);
    if (kingdom) { stepQuarry(w); stepBreaches(w); }
    stepCombat(w, dt);
    if (kingdom) stepBoarding(w);
  } finally {
    endNavigationTick(structuresAtStart);
    endNavigationTick(w.structures);
  }
  // Kingdom: after the fighting, so that a seat is out in the step its Keep falls.
  if (kingdom) { stepTiers(w, dt); stepLevels(w, dt); stepTraining(w, dt); stepDefeat(w); }
  progressHero(w, dt);
  stepObjectives(w, dt);
  w.effects = w.effects.filter(e => {
    const projectileVisual = e.kind === 'arrow' || e.kind === 'shot' || e.kind === 'stone' || e.kind === 'grenade' || e.kind === 'impact';
    return projectileVisual && !effectsAtStart.has(e) || (e.life -= dt) > 0;
  });
  // Fog of war (ADR 0016), last: what each alliance sees of the step's outcome. A client's picture of a match keeps none.
  if (kingdom && !w.fogged) stepSight(w);
}
