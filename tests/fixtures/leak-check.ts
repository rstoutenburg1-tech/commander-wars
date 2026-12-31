/**
 * Fog of war (ADR 0016): a general search for anything a seat has been sent that it neither sees nor remembers. It does not use the
 * rules' sight: it works out what is in sight by itself, from the Balance radii, one source at a time. Feed it the server's World
 * after every step (`watch`), then every message a seat receives (`check`), and it names the path of each leak. Only attackers
 * made visible by their attack are taken from the World's own record.
 *
 * A later ticket that sends something new about the World should run into this.
 */
import { boxDistance, unitFootprint, type Point, type Unit, type World } from '../../src/game/core';
import { isStructureUnit } from '../../src/game/units';
import { KINGDOM_WELCOME } from '../../src/game/kingdom';

/** The fields an enemy Unit may have on the wire. */
export const ENEMY_FIELDS = new Set(['id', 'team', 'kind', 'x', 'z', 'hp', 'maxHp', 'damage', 'meleeDamage', 'speed', 'range', 'cooldown', 'attackTimer', 'order', 'goal', 'facing',
  'regiment', 'travel', 'tactical', 'footprint', 'opening', 'build', 'deposit', 'working', 'carrying', 'haul', 'target', 'autoTarget', 'garrison', 'elite', 'remembered', 'seenAt']);
/** Keys whose numbers name a Unit. */
const ID_KEYS = new Set(['id', 'target', 'autoTarget', 'source', 'garrison', 'job', 'post', 'postAfter', 'workplace', 'producer', 'market', 'attacker']);

type Source = Point & { r: number };
const radiusOf = (w: World, u: Unit) => u.build ? w.balance.kingdom.sight.unfinished : w.balance.kingdom.sight.radius[u.kind as keyof World['balance']['kingdom']['sight']['radius']] ?? 0;
const sourcesOf = (w: World, alliance: number): Source[] => w.units.filter(u => u.hp > 0 && w.players[u.team]?.alliance === alliance).map(u => ({ x: u.x, z: u.z, r: radiusOf(w, u) }));
const pointSeen = (sources: Source[], p: Point) => sources.some(s => Math.hypot(s.x - p.x, s.z - p.z) <= s.r + 1e-6);
function unitSeen(sources: Source[], u: Unit) {
  const footprint = isStructureUnit(u.kind) ? unitFootprint(u) : undefined;
  if (!footprint) return pointSeen(sources, u);
  const box = { x: u.x, z: u.z, halfWidth: footprint.halfWidth, halfDepth: footprint.halfDepth, yaw: footprint.yaw ?? 0 };
  return sources.some(s => boxDistance(s, box) <= s.r + 1e-6);
}

export class LeakCheck {
  /** Enemy buildings each alliance has ever had in sight. */
  private everSeen = new Map<number, Set<number>>();
  /** What each seat's last message held. */
  private held = new Map<number, Set<number>>();

  /** Call after every step. */
  watch(w: World) {
    for (const alliance of new Set(w.players.map(p => p.alliance))) {
      let ever = this.everSeen.get(alliance);
      if (!ever) this.everSeen.set(alliance, ever = new Set());
      const unseen = w.units.filter(u => u.hp > 0 && isStructureUnit(u.kind) && w.players[u.team].alliance !== alliance && !ever.has(u.id));
      if (!unseen.length) continue;
      const sources = sourcesOf(w, alliance);
      for (const u of unseen) if (unitSeen(sources, u)) ever.add(u.id);
    }
  }

  /** Living Units the seat may know now: its alliance's, and the enemies in sight. */
  visible(w: World, seat: number): Set<number> {
    const alliance = w.players[seat].alliance, sources = sourcesOf(w, alliance), revealed = w.fog?.alliances[alliance]?.revealed ?? {};
    return new Set(w.units.filter(u => u.hp > 0 && (w.players[u.team].alliance === alliance || (revealed[u.id] ?? 0) > w.time || unitSeen(sources, u))).map(u => u.id));
  }

  /**
   * `message` is the parsed message as received; `client` the World the seat's decoder holds after it. Returns every leak as
   * `path: what`.
   */
  check(w: World, seat: number, message: any, client: World): string[] {
    const leaks: string[] = [], alliance = w.players[seat].alliance, visible = this.visible(w, seat), sources = sourcesOf(w, alliance);
    const own = (team: number) => w.players[team]?.alliance === alliance;
    const ever = this.everSeen.get(alliance) ?? new Set<number>(), before = this.held.get(seat) ?? new Set<number>();
    const holds = new Set(client.units.map(u => u.id));
    // Ids: what is held is seen or remembered; anything else named was held a message ago.
    for (const u of client.units) {
      const at = `client.units[${u.id}]`;
      if (u.remembered) {
        if (own(u.team) || !ever.has(u.id) || u.seenAt === undefined) leaks.push(`${at}: remembered, but never seen`);
      } else if (!visible.has(u.id)) leaks.push(`${at}: a ${u.kind} that is not in sight`);
      if (own(u.team)) continue;
      for (const key of Object.keys(u)) if (!ENEMY_FIELDS.has(key)) leaks.push(`${at}.${key}: not a field of an enemy`);
      if (u.goal.x !== u.x || u.goal.z !== u.z) leaks.push(`${at}.goal: says where it is going`);
      // Elite or not is said as it is (ADR 0018).
      if (!u.remembered && !!u.elite !== !!w.units.find(t => t.id === u.id)?.elite) leaks.push(`${at}.elite: says wrongly whether it is elite`);
      if (u.build && (u.build.paid.gold || u.build.paid.wood || u.build.paid.ore)) leaks.push(`${at}.build.paid`);
    }
    const named = (id: number) => holds.has(id) || before.has(id);
    const walk = (value: any, path: string, key: string) => {
      if (value === null || typeof value !== 'object') {
        // A Regiment's, Site's or Territory's `id` is not a Unit's; Unit ids are what the World gave out.
        if (typeof value === 'number' && ID_KEYS.has(key) && value > 0 && !path.includes('.players') && !named(value)) leaks.push(`${path}: names Unit ${value}`);
        return;
      }
      if (key === 'fog' || key === 'memory' || key === 'revealed' || key === 'planner') leaks.push(`${path}: server state`);
      // A patch of a list keyed by id: the keys of `s` and `p`, and `ids`, are ids.
      if (value.a === 1 && (key === 'units' || key === 'gates')) {
        for (const part of ['s', 'p']) for (const id of Object.keys(value[part] ?? {})) if (!holds.has(Number(id))) leaks.push(`${path}.${part}.${id}: names Unit ${id}`);
        for (const id of value.ids ?? []) if (!holds.has(id)) leaks.push(`${path}.ids: names Unit ${id}`);
      }
      for (const [k, v] of Object.entries(value)) walk(v, `${path}.${k}`, k);
    };
    const { left, hud, ...rest } = message;
    delete rest.id;
    walk(rest, 'message', '');
    walk(hud, 'message.hud', 'hud');
    for (const entry of left ?? []) if (!before.has(entry.id)) leaks.push(`message.left: ${entry.id} was never held`);
    // Places: nothing the seat holds lies where a hidden enemy stands. That a Keep stands at its seat's start is told to everybody.
    const atStart = (u: Unit) => u.kind === 'base' && w.kingdom!.starts.some(s => s.x === u.x && s.z === u.z);
    const hidden = w.units.filter(u => u.hp > 0 && !atStart(u) && !own(u.team) && !visible.has(u.id) && !holds.has(u.id));
    const places = new Map(hidden.map(u => [`${u.x.toFixed(2)},${u.z.toFixed(2)}`, u]));
    const seek = (value: any, path: string) => {
      if (!value || typeof value !== 'object') return;
      if (typeof value.x === 'number' && typeof value.z === 'number') {
        const u = places.get(`${value.x.toFixed(2)},${value.z.toFixed(2)}`);
        if (u) leaks.push(`${path}: where hidden ${u.kind} ${u.id} stands`);
      }
      for (const [k, v] of Object.entries(value)) seek(v, `${path}.${k}`);
    };
    seek(client.units.filter(u => !own(u.team)), 'client.units');
    seek(client.regiments.filter(r => !own(r.team)), 'client.regiments');
    seek(client.gates.filter(g => !own(g.owner)), 'client.gates');
    seek(client.projectileHits.filter(h => !own(h.attacker.team)), 'client.projectileHits');
    // An effect may run from or to a place out of sight, when its other end is in sight or its maker is.
    for (const [i, e] of client.effects.entries()) if (!(e.source !== undefined && holds.has(e.source)) && !pointSeen(sources, e) && !(e.to && pointSeen(sources, e.to))) {
      // Sight may have moved on since the effect was sent.
      if ((message.fx ?? []).some((f: any) => f.x === e.x && f.z === e.z && f.kind === e.kind) && e.source === undefined && e.target === undefined) leaks.push(`client.effects[${i}]: nothing of it is in sight`);
    }
    // Orders: nothing an enemy was last seen doing, and what was plundered only to the two sides of it.
    for (const u of client.units) if (!own(u.team) && u.lastSeen !== undefined) leaks.push(`client.units[${u.id}].lastSeen`);
    for (const [i, e] of client.effects.entries()) if (e.kind === 'plunder' && !own(e.seat!) && !own(e.from!)) leaks.push(`client.effects[${i}]: others' plunder`);
    // Enemy players: the public facts, a Tier only for a Keep that is known, and nothing else.
    for (const [i, p] of client.players.entries()) {
      if (own(i)) { if (i !== seat && p.notices) leaks.push(`client.players[${i}].notices: an ally's`); continue; }
      const at = `client.players[${i}]`;
      for (const key of ['gold', 'wood', 'ore', 'xp', 'mana', 'bankedXP', 'aiTimer', 'respawn', 'siegeUntil'] as const) if (p[key]) leaks.push(`${at}.${key}: ${p[key]}`);
      for (const key of ['notices', 'rally', 'rallyWork', 'food', 'foodTold', 'keepUpgrade', 'craft', 'planner'] as const) if (p[key] !== undefined) leaks.push(`${at}.${key}`);
      for (const key of ['plundered', 'lostGoods', 'cartWarnedAt', 'branches'] as const) if (p[key] !== undefined) leaks.push(`${at}.${key}`);
      if (Object.values(p.cooldowns).some(Boolean) || Object.values(p.auraTimers).some(Boolean)) leaks.push(`${at}.cooldowns`);
      if (Object.keys(p.production.counts).length || Object.keys(p.items).length) leaks.push(`${at}.production or items`);
      const keep = client.units.some(u => u.team === i && u.kind === 'base');
      if (p.tier !== 1 && !keep) leaks.push(`${at}.tier: without a known Keep`);
    }
    // Regiments with nobody in sight.
    for (const [i, r] of client.regiments.entries()) {
      if (own(r.team) || client.units.some(u => !u.remembered && u.team === r.team && u.regiment === r.index && !isStructureUnit(u.kind))) continue;
      const start = w.kingdom!.starts[r.team], at = `client.regiments[${i}]`;
      if (Math.abs(r.anchor.x - start.x) > 0.01 || Math.abs(r.goal.x - start.x) > 0.01 || Math.abs(r.anchor.z - start.z) > 0.01) leaks.push(`${at}.anchor: says where it is`);
      if (r.cohesion !== 100 || r.movement !== 'hold' || r.target !== undefined || r.order !== undefined || r.routing !== undefined) leaks.push(`${at}: says what it is doing`);
    }
    // Events: the seat's own notices and the greeting.
    const told = new Set([...w.players[seat].notices ?? [], KINGDOM_WELCOME]);
    for (const [i, line] of client.events.entries()) if (!told.has(line)) leaks.push(`client.events[${i}]: "${line}"`);
    this.held.set(seat, holds);
    return leaks;
  }
}
