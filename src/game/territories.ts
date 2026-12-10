import type { World } from './types';
import { notify } from './world';
import { STRUCTURES } from './structure-registry';

export function captureTerritory(w: World, site: number, team: number) {
  const territory = w.territories[site];
  territory.owner = team; territory.kind = 'captured';
  for (const structure of w.structures.filter(s => s.site === site)) {
    structure.team = team; structure.level = 0; structure.construction = undefined;
    if (STRUCTURES[structure.structure].producesTroops) structure.spawnTimer = w.balance.rules.spawnInterval;
  }
  const gate = w.gates.find(g => g.site === site);
  if (gate) { gate.owner = team; gate.open = true; gate.tower = false; gate.towerRemaining = 0; gate.garrison = []; }
  if (team === 0) notify(w, 'Enemy territory captured. Select its ruined keep or Captured bases to build an outpost.');
}
