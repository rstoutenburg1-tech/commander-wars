import type { Effect, Player, Regiment, Unit, World } from '../game/core';
import { allianceOf, pictureOf, sawGo, seesAll, seesPoint, whyLeft, KINGDOM_WELCOME, type Left, type Picture } from '../game/kingdom';
import { isStructureUnit, isTroopDefinition } from '../game/units';
import { diff, quantize, worldSnapshot, type Json, type WorldSnapshot } from './delta';

/**
 * Fog of war (ADR 0016): what one seat of a Kingdom match is sent. Everything here is cut from the seat's picture (`pictureOf`);
 * sight itself is decided in kingdom/sight.ts. A classic match never comes here: all its seats share `SnapshotEncoder`.
 */

type Zeroes = Record<string, number>;
const zeroes = (table: object): Zeroes => Object.fromEntries(Object.keys(table).map(id => [id, 0]));

/** An enemy player: what the lobby shows, whether he is out, his Tier when his Keep is known, and for everything else one and the same nothing. */
function hiddenPlayer(w: World, p: Player, tier: number | undefined): Player {
  return {
    id: p.id, name: p.name, alliance: p.alliance, controller: p.controller, difficulty: p.difficulty, eliminated: p.eliminated, tier: tier ?? 1,
    gold: 0, wood: 0, ore: 0, level: 1, xp: 0, respawn: 0,
    production: { interval: w.balance.rules.spawnInterval, counts: {}, reserve: 0, timer: 0, regiment: 0, status: '' },
    mana: 0, auraTimers: zeroes(w.balance.abilities), cooldowns: zeroes(w.balance.abilities), aiTimer: 0, aiState: '',
    highestLevel: 1, skills: zeroes(w.balance.skills) as Player['skills'], abilityOrder: [], bankedXP: 0, items: {}, equipment: {}, itemAbilities: [],
    combatStyle: 'melee', training: { warfare: 0, vitality: 0, command: 0 }, autoTracking: true, heroPriority: 'closest', escortLayout: 'ring',
    siegeUntil: 0, supportReady: { resupply: 0, siege: 0 },
  };
}

/** An ally or the seat itself, without what only the server keeps and without notices, which are each seat's own. */
function sharedPlayer({ notices: _notices, planner: _planner, ...player }: Player): Player { return player; }

/** An own or allied Unit without the ids of what is not in the picture. */
function withoutHidden(u: Unit, known: ReadonlySet<number>): Unit {
  const hidden = (id: number | undefined) => id !== undefined && !known.has(id);
  if (!hidden(u.target) && !hidden(u.autoTarget) && !hidden(u.garrison) && !hidden(u.job) && !hidden(u.post) && !hidden(u.postAfter) && !hidden(u.producer) && !hidden(u.market)) return u;
  const out = { ...u };
  for (const key of ['target', 'autoTarget', 'garrison', 'job', 'post', 'postAfter', 'producer', 'market'] as const) if (hidden(out[key])) delete out[key];
  return out;
}

function alliedRegiment(r: Regiment, known: ReadonlySet<number>): Regiment {
  const lost = r.target !== undefined && !known.has(r.target), ordered = r.order?.target !== undefined && !known.has(r.order.target);
  if (!lost && !ordered) return r;
  const out = { ...r };
  if (lost) delete out.target;
  if (ordered) { const { target: _target, ...order } = r.order!; out.order = order; }
  return out;
}

/** An enemy Regiment: with nobody in sight it is where its seat started and nothing more; else where those in sight stand, and its Cohesion. */
function enemyRegiment(w: World, r: Regiment, members: Unit[]): Regiment {
  const start = w.kingdom!.starts[r.team];
  let at = { x: start.x, z: start.z };
  if (members.length) at = { x: members.reduce((sum, u) => sum + u.x, 0) / members.length, z: members.reduce((sum, u) => sum + u.z, 0) / members.length };
  const routing = members.length > 0 && !!r.routing;
  return { team: r.team, index: r.index, movement: routing ? 'retreat' : 'hold', engagement: 'aggressive', priority: 'closest',
    cohesion: members.length ? r.cohesion : 100, facing: members.length ? r.facing : 0, anchor: at, goal: { ...at }, ...routing && { routing } };
}

/** What the seats of one alliance share: everything but their own notices. */
export interface AllianceView { picture: Picture; known: Set<number>; snapshot: WorldSnapshot; wire?: Json }

export function allianceView(w: World, seat: number): AllianceView {
  const alliance = allianceOf(w, seat)!, all = seesAll(w, alliance), picture = pictureOf(w, seat);
  const known = new Set(picture.units.map(u => u.id));
  const units = picture.units.map(u => allianceOf(w, u.team) === alliance ? withoutHidden(u, known) : u);
  const members = new Map<string, Unit[]>();
  for (const u of picture.units) if (picture.seen.has(u.id) && isTroopDefinition(u.kind)) {
    const key = `${u.team}:${u.regiment}`, list = members.get(key);
    if (list) list.push(u); else members.set(key, [u]);
  }
  const { fog: _fog, ...world } = w;
  const snapshot = worldSnapshot({ ...world,
    units,
    gates: picture.gates,
    players: w.players.map(p => all || p.alliance === alliance ? sharedPlayer(p) : hiddenPlayer(w, p, picture.tiers.get(p.id))),
    regiments: w.regiments.map(r => all ? r : allianceOf(w, r.team) === alliance ? alliedRegiment(r, known) : enemyRegiment(w, r, members.get(`${r.team}:${r.index}`) ?? [])),
    effects: [], projectileHits: [], meleeHits: [], events: [],
    // Ids are given out in turn, so the World's counters would tell how much the others build. A client only needs ids of its own that are free.
    nextId: picture.units.reduce((most, u) => Math.max(most, u.id), 0) + 1, nextProjectileId: 1,
    fogged: true,
  });
  snapshot.projectileHits = hitsFor(w, seat, picture);
  snapshot.meleeHits = w.meleeHits.filter(hit => picture.seen.has(hit.attacker) && picture.seen.has(hit.target));
  return { picture, known, snapshot };
}

/** Shots in flight between what is in sight; the shooter is carried as the picture shows him now, not as he was when he loosed. */
function hitsFor(w: World, seat: number, picture: Picture): World['projectileHits'] {
  if (!w.projectileHits.length) return [];
  const byId = new Map(picture.units.map(u => [u.id, u])), alive = new Set(w.units.filter(u => u.hp > 0).map(u => u.id));
  const alliance = allianceOf(w, seat);
  return w.projectileHits.flatMap(hit => {
    if (hit.area ? !seesPoint(w, seat, hit.area) : !picture.seen.has(hit.target)) return [];
    let attacker = picture.seen.has(hit.attacker.id) ? byId.get(hit.attacker.id) : undefined;
    // A shooter of the seat's own side who has died since.
    if (!attacker && !alive.has(hit.attacker.id) && allianceOf(w, hit.attacker.team) === alliance) attacker = hit.attacker;
    return attacker ? [{ ...hit, target: picture.seen.has(hit.target) ? hit.target : 0, attacker: structuredClone(attacker) }] : [];
  });
}

/** The seat's own copy of its alliance's view: only its notices differ. */
function ownPart<T>(w: World, seat: number, players: T[]) {
  const notices = w.players[seat].notices ?? [];
  return {
    events: [...notices, KINGDOM_WELCOME].slice(0, 5),
    players: players.map((p, i) => i === seat && w.players[seat].notices ? { ...p, notices: [...notices] } : p),
  };
}

/**
 * The effects of `effects` that this view may have: those whose start or end is in sight, or that come from a Unit in sight. The id
 * of a Unit that is not in `shown` is left out.
 */
function effectsFor(w: World, seat: number, view: AllianceView, shown: ReadonlySet<number>, effects: readonly Effect[]): [Effect, Effect][] {
  const alliance = allianceOf(w, seat);
  return effects.flatMap((effect): [Effect, Effect][] => {
    // What was plundered is for the side that took it and the side that lost it.
    if (effect.kind === 'plunder' && allianceOf(w, effect.seat!) !== alliance && allianceOf(w, effect.from!) !== alliance) return [];
    if (!(effect.source !== undefined && view.picture.seen.has(effect.source) || seesPoint(w, seat, effect) || effect.to && seesPoint(w, seat, effect.to))) return [];
    const source = effect.source !== undefined && !shown.has(effect.source), target = effect.target !== undefined && !shown.has(effect.target);
    if (!source && !target) return [[effect, effect]];
    const copy = { ...effect };
    if (source) delete copy.source;
    if (target) delete copy.target;
    return [[effect, copy]];
  });
}

/** The World as `seat` may have it, beside `worldSnapshot`. A classic match has no fog, so there it is `worldSnapshot`. */
export function seatSnapshot(w: World, seat: number): WorldSnapshot {
  if (!w.kingdom) return worldSnapshot(w);
  const view = allianceView(w, seat);
  return { ...view.snapshot, ...ownPart(w, seat, view.snapshot.players), effects: effectsFor(w, seat, view, view.picture.seen, w.effects).map(([, effect]) => effect) };
}

interface Shown { team: number; building: boolean; remembered: boolean }
export interface SeatMessage {
  seq: number;
  /** What has left the seat's picture since the last message made for it. */
  left: Left[];
  /** Full snapshot body (JSON text for `world`), including every live effect the seat may have. */
  full(): string;
  /** Delta body against the previous message, or null when there is none. */
  delta(): string | null;
}

/**
 * Server side: one for each seat of a Kingdom match with a human on it. `next` is called only when a message is really sent, so
 * that a delta builds on what the seat was sent and `left` covers whatever it missed. `views` is shared by the seats of one
 * broadcast, so that an alliance's picture is worked out once.
 */
export class SeatEncoder {
  seq = 0;
  private previous?: Json;
  private shown = new Map<number, Shown>();
  private sent = new WeakSet<Effect>();
  constructor(readonly seat: number) {}

  next(world: World, views = new Map<number, AllianceView>()): SeatMessage {
    const seat = this.seat, alliance = allianceOf(world, seat)!;
    let view = views.get(alliance);
    if (!view) views.set(alliance, view = allianceView(world, seat));
    if (!view.wire) { const { effects: _effects, ...rest } = view.snapshot; view.wire = quantize(rest); }
    const shared = view.wire as Record<string, Json>;
    const own = ownPart(world, seat, shared.players as Json[]);
    const wire: Json = { ...shared, ...own, players: own.players.map(p => quantize(p)) };

    const left: Left[] = [], here = new Set<number>();
    const gone = new Set<number>();
    if (this.shown.size) {
      const alive = new Set(world.units.filter(u => u.hp > 0).map(u => u.id)), saw = sawGo(world, alliance);
      for (const [id, entry] of this.shown) if (!view.known.has(id)) {
        const why = whyLeft(world, alliance, { id, ...entry }, alive, saw);
        left.push({ id, why });
        if (why === 'killed' || why === 'destroyed') gone.add(id);
      }
    }
    this.shown = new Map(view.picture.units.map(u => [u.id, { team: u.team, building: isStructureUnit(u.kind), remembered: !!u.remembered }]));
    for (const id of view.picture.seen) here.add(id);
    for (const id of gone) here.add(id);

    const fresh = effectsFor(world, seat, view, here, world.effects.filter(effect => !this.sent.has(effect))).map(([original, effect]) => { this.sent.add(original); return effect; });
    const previous = this.previous, seq = ++this.seq, current = view;
    this.previous = wire;
    return {
      seq, left,
      full: () => JSON.stringify({ ...(wire as Record<string, Json>), effects: effectsFor(world, seat, current, here, world.effects).map(([, effect]) => effect) }),
      delta: () => previous === undefined ? null : JSON.stringify({ base: seq - 1, patch: diff(previous, wire) ?? {}, fx: fresh, ...left.length && { left } }),
    };
  }
}
