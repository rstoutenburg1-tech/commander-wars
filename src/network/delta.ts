import type { Effect, Gate, World } from '../game/core';
import type { Left } from '../game/kingdom';
import { BALANCES } from '../game/balance';
import { kingdomLayout } from '../game/kingdom';
import { cloneMap, gateGeometry, MAPS, type MapDefinition } from '../game/maps';

/**
 * Wire encoding for match snapshots.
 *
 * The server sends a full world once, then only what changed since the previous
 * snapshot that connection received. Numbers are rounded to 3 decimals on the
 * wire (the server keeps full precision). Effects are sent once when created;
 * receivers age them locally exactly as the simulation does (`life -= dt`).
 */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };
export type WorldSnapshot = Omit<World, 'balance' | 'map' | 'obstacleRules' | 'step' | 'gates' | 'fog'> & { gates: ReturnType<typeof wireGate>[] };
/** A Regiment as clients get it. Of the Behaviour state (ADR 0014) `behaviour` is for display; `order` and `behaviourSince` are what the client's movement prediction needs to run the same loop (#192); the rest stays here. */
function wireRegiment({ aiSituation: _situation, peak: _peak, redecide: _redecide, deferredSince: _deferred, pursuit: _pursuit, garrisoned: _garrisoned, garrisonThreatAt: _threat, convoy: _convoy, dealRest: _dealRest, aiOrder: _aiOrder, ...regiment }: World['regiments'][number]) {
  return regiment;
}
/** A Gate as clients get it: its geometry is the Map's, which the client has. */
function wireGate(whole: Gate): Omit<Gate, 'x' | 'z' | 'facing' | 'openingHalf' | 'lineHalf' | 'passageHalf'> {
  // A Kingdom Gate (`site` -1) is built in the match, so no Map has its place: it goes over the wire whole.
  if (whole.site < 0) return whole;
  const { x: _x, z: _z, facing: _facing, openingHalf: _opening, lineHalf: _line, passageHalf: _passage, ...gate } = whole;
  return gate;
}
/** The geometry a client gives a Gate, at the precision of every other number it holds from the server. */
const clientGeometry = (map: MapDefinition, site: number) => quantize(gateGeometry(map, site)) as unknown as ReturnType<typeof gateGeometry>;
export function worldSnapshot(world: World): WorldSnapshot {
  const { balance: _balance, map: _map, obstacleRules: _obstacleRules, step: _step, fog: _fog, kingdomAi: _kingdomAi, ...snapshot } = world; // obstacle rules are server-side only: thousands of entries would exceed the client's message limit
  return {
    ...snapshot,
    units: snapshot.units.map(({ navigationRoute: _route, commitment: _commitment, jobProgress: _progress, cartRun: _run, yardWay: _yardWay, aim: _aim, breach: _breach, lastSeen: _lastSeen, answered: _answered, bringTo: _bring, toldShort: _short, boarding: _boarding, turnedAway: _turnedAway, staffing: _staffing, fullTold: _fullTold, starved: _starved, struck: _struck, kegTarget: _kegTarget, behaviour: _behaviour, behaviourSince: _since, refuge: _refuge, ...unit }) => unit),
    players: (snapshot.players ?? []).map(({ cartWarnedAt: _warned, caravanWarnedAt: _caravan, caravanHome: _home, food: _food, foodTold: _foodTold, ...player }) => player),
    regiments: snapshot.regiments.map(wireRegiment),
    gates: (snapshot.gates ?? []).map(wireGate),
  };
}
/** Object patch: s = set whole values, p = nested patches, d = deleted keys.
 *  Arrays of `{ id }` objects are keyed by id (a = 1); ids gives a new order when membership/order changed. */
export interface Patch { s?: JsonObject; p?: Record<string, Patch>; d?: string[]; a?: 1; ids?: number[] }

/** Exact-time fields stay unrounded so effect identity and playback timing match the server. */
const EXACT = new Set(['time', 'life', 'duration']);
const round = (n: number) => Number.isInteger(n) ? n : Math.round(n * 1000) / 1000 + 0; // + 0 turns -0 into 0

/** Deep JSON copy with rounded numbers. Drops undefined and functions like JSON.stringify. */
export function quantize(value: unknown, key = ''): Json {
  if (typeof value === 'number') return Number.isFinite(value) ? EXACT.has(key) ? value : round(value) : null;
  if (value === null || typeof value !== 'object') return value as Json;
  if (Array.isArray(value)) return value.map(item => item === undefined || typeof item === 'function' ? null : quantize(item));
  const out: JsonObject = {};
  for (const [k, v] of Object.entries(value)) if (v !== undefined && typeof v !== 'function') out[k] = quantize(v, k);
  return out;
}

const isObject = (v: Json | undefined): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);
const keyed = (list: Json[]) => list.every(item => isObject(item) && typeof item.id === 'number');

function equal(a: Json | undefined, b: Json | undefined): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === (b as Json[]).length && a.every((item, i) => equal(item, (b as Json[])[i]));
  const ka = Object.keys(a), kb = Object.keys(b as JsonObject);
  return ka.length === kb.length && ka.every(k => k in (b as JsonObject) && equal(a[k], (b as JsonObject)[k]));
}

/** undefined: unchanged; 'set': replace whole value; Patch: apply nested changes. */
function change(a: Json | undefined, b: Json): Patch | 'set' | undefined {
  if (a === b) return undefined;
  if (isObject(a) && isObject(b)) return diffObject(a, b);
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length && b.length && keyed(a) && keyed(b)) return diffKeyed(a as JsonObject[], b as JsonObject[]);
    // Same-length object arrays (regiments, territories) patch by index.
    if (a.length === b.length && a.length && a.every(isObject) && b.every(isObject))
      return diffObject({ ...a } as unknown as JsonObject, { ...b } as unknown as JsonObject);
  }
  return equal(a, b) ? undefined : 'set';
}

function diffObject(a: JsonObject, b: JsonObject): Patch | undefined {
  const patch: Patch = {};
  for (const [k, v] of Object.entries(b)) {
    const c = change(a[k], v);
    if (c === 'set' || !(k in a)) (patch.s ??= {})[k] = v;
    else if (c) (patch.p ??= {})[k] = c;
  }
  for (const k of Object.keys(a)) if (!(k in b)) (patch.d ??= []).push(k);
  return patch.s || patch.p || patch.d ? patch : undefined;
}

function diffKeyed(a: JsonObject[], b: JsonObject[]): Patch | undefined {
  const before = new Map(a.map(item => [item.id as number, item]));
  const patch: Patch = { a: 1 };
  for (const item of b) {
    const id = item.id as number, old = before.get(id);
    if (!old) { (patch.s ??= {})[id] = item; continue; }
    const c = change(old, item);
    if (c === 'set') (patch.s ??= {})[id] = item; else if (c) (patch.p ??= {})[id] = c;
  }
  if (a.length !== b.length || a.some((item, i) => item.id !== b[i].id)) patch.ids = b.map(item => item.id as number);
  return patch.s || patch.p || patch.ids ? patch : undefined;
}

/** Changes that turn `previous` into `next`; undefined when nothing changed. */
export function diff(previous: Json, next: Json): Patch | undefined {
  const c = change(previous, next);
  return c === 'set' ? { s: { $: next } } : c;
}

const copy = (v: Json): Json => typeof v === 'object' && v !== null ? JSON.parse(JSON.stringify(v)) : v;

/** Apply a patch in place. Returns the patched value (only different for a root replacement). */
export function applyPatch<T>(target: T, patch: Patch): T {
  if (patch.s && '$' in patch.s && Object.keys(patch.s).length === 1 && !patch.p && !patch.d && !patch.a) return copy(patch.s.$) as T;
  if (patch.a) {
    const list = target as unknown as JsonObject[], byId = new Map(list.map(item => [item.id as number, item]));
    for (const [id, p] of Object.entries(patch.p ?? {})) { const item = byId.get(Number(id)); if (item) applyPatch(item, p); }
    for (const [id, v] of Object.entries(patch.s ?? {})) {
      const value = copy(v) as JsonObject, existing = byId.get(Number(id));
      if (existing) { for (const k of Object.keys(existing)) delete existing[k]; Object.assign(existing, value); }
      else byId.set(Number(id), value);
    }
    if (patch.ids) { const order = patch.ids.map(id => byId.get(id)).filter((item): item is JsonObject => !!item); list.length = 0; list.push(...order); }
    return target;
  }
  const object = target as unknown as JsonObject;
  for (const k of patch.d ?? []) delete object[k];
  for (const [k, v] of Object.entries(patch.s ?? {})) object[k] = copy(v);
  for (const [k, p] of Object.entries(patch.p ?? {})) object[k] = applyPatch(object[k], p);
  return target;
}

/** Server side: one encoder per room. Snapshot JSON and patches are built once per room per tick. */
export class SnapshotEncoder {
  seq = 0;
  private previous?: Json;
  private sent = new WeakSet<Effect>();
  private current?: { seq: number; wire: Json; fresh: Effect[]; full?: string; delta?: string | null; previous?: Json };

  /** Prepare a new snapshot. Call once per broadcast; members then read full() or delta(). */
  next(world: World) {
    const { effects, ...rest } = worldSnapshot(world);
    const wire = quantize(rest);
    const fresh = effects.filter(effect => !this.sent.has(effect));
    for (const effect of fresh) this.sent.add(effect);
    this.current = { seq: ++this.seq, wire, fresh, previous: this.previous };
    this.previous = wire;
    return this.seq;
  }
  /** Full snapshot body (JSON text for `world`), including every live effect. */
  full(world: World) {
    const c = this.current!;
    return c.full ??= JSON.stringify({ ...(c.wire as JsonObject), effects: world.effects });
  }
  /** Delta body against the previous snapshot, or null when there is none. */
  delta() {
    const c = this.current!;
    if (c.delta !== undefined) return c.delta;
    if (c.previous === undefined) return c.delta = null;
    return c.delta = JSON.stringify({ base: c.seq - 1, patch: diff(c.previous, c.wire) ?? {}, fx: c.fresh });
  }
  reset() { this.previous = undefined; this.current = undefined; this.sent = new WeakSet(); }
}

/** Client side: rebuilds the authoritative world from full snapshots and deltas. */
export class SnapshotDecoder {
  world?: World;
  seq?: number;
  /** Fog of war: what left the picture with the last message applied, and why. */
  left: Left[] = [];
  reset() { this.world = undefined; this.seq = undefined; this.left = []; }
  /** Install a full world (from a `start` or `snapshot` message). */
  full(snapshot: WorldSnapshot, seq?: number, left: Left[] = []) {
    const name = snapshot.settings?.balance ?? 'default';
    const balance = BALANCES[name];
    if (!balance) throw new Error(`Unknown local Balance: ${name}`);
    const mapName = snapshot.settings?.map ?? 'default';
    const definition = MAPS[mapName];
    if (!definition) throw new Error(`Unknown local Map: ${mapName}`);
    const map = snapshot.kingdom ? kingdomLayout(cloneMap(definition), balance.kingdom.trade.safeRadius).map : cloneMap(definition);
    const world = { ...snapshot, balance: structuredClone(balance), map, gates: snapshot.gates.map(gate => gate.site < 0 ? { ...gate } : { ...gate, ...clientGeometry(map, gate.site) }) } as World;
    this.world = world; this.seq = seq; this.left = left; return world;
  }
  /** Apply a delta. Returns undefined when it does not build on the state we hold (resync needed). */
  delta(seq: number, base: number, patch: Patch, fx: Effect[], left: Left[] = []) {
    const world = this.world;
    if (!world || this.seq !== base) return undefined;
    const before = world.time;
    const { effects } = world;
    applyPatch(world as unknown as Json, patch);
    // A Gate the patch added or replaced (a rebuilt one has a new id) arrives without its geometry.
    for (const gate of world.gates) if (gate.facing === undefined) Object.assign(gate, clientGeometry(world.map, gate.site));
    // Effects are not in the patch: age the ones we hold exactly like step(), then add new ones.
    const elapsed = world.time - before;
    world.effects = effects.filter(effect => (effect.life -= elapsed) > 1e-9).concat(fx);
    this.seq = seq; this.left = left;
    return world;
  }
}
