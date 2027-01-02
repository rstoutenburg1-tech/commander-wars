import { TEAMS, clearRoute, updateVictory, type Player, type World } from '../core';
import { hasUnitFlag, isStructureUnit } from '../units';
import { isFinished } from './buildings';
import { removeBuilding } from './demolish';
import { announceTo, tellSeat } from './notice';

/**
 * Defeat in Kingdom (ADR 0016). Every seat starts with a finished Keep and is out in the step it falls; no other can be built.
 * An alliance has lost when none of its seats is left.
 */

/** How long the dust of a removed building shows, in seconds. Presentation only. */
const COLLAPSE = 0.9;

/** Everything the seat had goes: its ground is free at once, and nobody is paid for any of it. */
function eliminate(w: World, player: Player) {
  const seat = player.id;
  player.eliminated = true;
  player.respawn = 0; player.tier = 1;
  delete player.rally; delete player.rallyWork; delete player.craft;
  const own = w.units.filter(u => u.team === seat), ids = new Set(own.map(u => u.id));
  for (const u of own) if (!isStructureUnit(u.kind)) w.units.splice(w.units.indexOf(u), 1);
  for (const building of own) {
    if (!isStructureUnit(building.kind)) continue;
    const size = building.footprint ? Math.max(building.footprint.halfWidth, building.footprint.halfDepth) : 1;
    w.effects.push({ x: building.x, z: building.z, radius: size, area: size, life: COLLAPSE, duration: COLLAPSE, color: TEAMS[seat]?.color ?? '#ffc872', kind: 'impact', source: building.id });
    // An ally's builder who was at work on it stops where he is.
    for (const u of w.units) if (u.job === building.id) { u.goal = { x: u.x, z: u.z }; clearRoute(u); }
    removeBuilding(w, building);
  }
  w.gates = w.gates.filter(g => g.owner !== seat);
  // Its blows and shots still on the way land on nobody, so that nothing is plundered for a seat that is out.
  w.projectileHits = w.projectileHits.filter(hit => hit.attacker.team !== seat);
  w.meleeHits = w.meleeHits.filter(hit => !ids.has(hit.attacker));
}

export function stepDefeat(w: World) {
  // A client's picture does not know every Keep, so only the server says who is out.
  if (!w.kingdom || w.fogged) return;
  const standing = new Set(w.units.filter(u => u.hp > 0 && isFinished(u) && hasUnitFlag(u.kind, 'keep')).map(u => u.team));
  const out = w.players.filter(player => !player.eliminated && player.controller !== 'closed' && !standing.has(player.id));
  if (!out.length) return;
  for (const player of out) {
    eliminate(w, player);
    tellSeat(w, player.id, 'You are out: your Keep has fallen.');
    announceTo(w, w.players.filter(other => other !== player).map(other => other.id), `${TEAMS[player.id].name} is out of the match.`);
  }
  updateVictory(w);
}
