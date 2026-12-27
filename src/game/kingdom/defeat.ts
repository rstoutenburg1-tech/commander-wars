import { TEAMS, clearRoute, updateVictory, type Player, type World } from '../core';
import { hasUnitFlag, isBuilderKind, isStructureUnit } from '../units';
import { isFinished } from './buildings';
import { removeBuilding } from './demolish';
import { announceTo, tellSeat } from './notice';

/**
 * Defeat in Kingdom (ADR 0016). A seat is out at once with no Keep, none being built and no living builder, or after
 * `kingdom.defeat.withoutKeep` seconds without a finished Keep, counted from the start of the match and from each fall; in a long war
 * `inLongWar` seconds, so that a beaten seat does not linger.
 */

/** How long the dust of a removed building shows, in seconds. Presentation only. */
const COLLAPSE = 0.9;

const span = (seconds: number) => seconds % 60 === 0 ? `${seconds / 60} minute${seconds === 60 ? '' : 's'}` : `${seconds} seconds`;
/** The seconds to finish a Keep in, for a seat without one since `lostAt`. */
const keepTime = (w: World, lostAt: number) => { const { defeat, longWar } = w.balance.kingdom; return lostAt >= longWar.from ? defeat.inLongWar : defeat.withoutKeep; };
const finishedKeep = (w: World, seat: number) => w.units.some(u => u.team === seat && u.hp > 0 && isFinished(u) && hasUnitFlag(u.kind, 'keep'));

/** Everything the seat had goes: its ground is free at once, and nobody is paid for any of it. */
function eliminate(w: World, player: Player) {
  const seat = player.id;
  player.eliminated = true;
  player.respawn = 0; player.tier = 1;
  delete player.keepLostAt; delete player.keepWarned; delete player.heroWaiting; delete player.rally; delete player.rallyWork; delete player.craft;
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
  const rules = w.balance.kingdom.defeat, out: { player: Player; why: string }[] = [], fell: Player[] = [];
  for (const player of w.players) {
    if (player.eliminated || player.controller === 'closed') continue;
    let keep = false, site = false, builder = false;
    for (const u of w.units) {
      if (u.team !== player.id || u.hp <= 0) continue;
      if (hasUnitFlag(u.kind, 'keep')) { if (isFinished(u)) keep = true; else site = true; }
      else if (isBuilderKind(u.kind)) builder = true;
    }
    if (keep) { delete player.keepLostAt; delete player.keepWarned; continue; }
    if (!site && !builder) { out.push({ player, why: 'you have no Keep and no builder' }); continue; }
    if (player.keepLostAt === undefined) {
      // The first step of a match: the clock has run since its start. A seat that has already heard something has lost its Keep.
      const start = w.step === 1 && !player.notices?.length;
      player.keepLostAt = start ? 0 : w.time;
      tellSeat(w, player.id, start ? `Build your Keep within ${span(rules.withoutKeep)}.` : `Your Keep has fallen. Build a new one within ${span(keepTime(w, w.time))}.`);
      if (!start) fell.push(player);
    }
    const time = keepTime(w, player.keepLostAt), left = time - (w.time - player.keepLostAt);
    if (left <= 1e-6) out.push({ player, why: 'no Keep was built in time' });
    else if (left <= rules.warning + 1e-6 && time > rules.warning && !player.keepWarned) {
      player.keepWarned = true;
      tellSeat(w, player.id, `${span(rules.warning)} left to build a Keep.`);
    }
  }
  // Everybody hears of it, so that a beaten seat is finished off and does not linger. Told after the round: a notice marks a seat that has played.
  for (const player of fell) announceTo(w, w.players.filter(other => other !== player).map(other => other.id), `${TEAMS[player.id].name} has lost their Keep.`);
  if (!out.length) return;
  for (const { player, why } of out) {
    eliminate(w, player);
    const message = `${TEAMS[player.id].name} is out of the match.`;
    tellSeat(w, player.id, `You are out: ${why}.`);
    announceTo(w, w.players.filter(other => other !== player).map(other => other.id), message);
  }
  updateVictory(w);
}

export interface DefeatInfo {
  /** Seconds left to finish a Keep before the seat is out. */
  keepless?: { secondsLeft: number };
  /** The hero is dead and there is no finished Keep for him to return to. */
  heroWaiting?: true;
}
/** What the HUD says of a seat's danger; nothing in a classic match or for a seat that is out. */
export function defeatInfo(w: World, seat: number): DefeatInfo {
  const player = w.players[seat];
  if (!w.kingdom || !player || player.eliminated) return {};
  const out: DefeatInfo = {};
  if (player.keepLostAt !== undefined) out.keepless = { secondsLeft: Math.max(0, Math.ceil(keepTime(w, player.keepLostAt) - (w.time - player.keepLostAt) - 1e-6)) };
  if ((player.heroWaiting || player.respawn > 0) && !finishedKeep(w, seat)) out.heroWaiting = true;
  return out;
}
