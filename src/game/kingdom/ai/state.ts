import type { Point, World } from '../../core';

/**
 * What the computer player of a Kingdom seat keeps between its thinks. It is part of the World (`World.kingdomAi`), so that a replay
 * reproduces it, and is never sent to a client. Everything else it reads from the World anew at each think, so it goes on from
 * whatever stands when it takes over a seat.
 */
export interface Price { gold: number; wood: number; ore: number }
export const FREE: Price = { gold: 0, wood: 0, ore: 0 };

export interface RingLine { from: Point; to: Point }
/** `shut`: the sides (1, -1) on which no Tower can stand. `turn`: tries so far, which take the sides in turn. */
export interface RingGate extends Point { yaw: number; noTower?: true; shut?: number[]; turn?: number }
export interface Ring {
  center: Point;
  radius: number;
  gates: RingGate[];
  /** The stretches of wall wanted between the gates, rock and water. */
  lines: RingLine[];
  /** Why the ring is not whole, when it is not: what a player would be told. */
  reason?: string;
  /** Why it is not closed yet. */
  waiting?: string;
  /** A Gate of it has been placed. */
  begun?: true;
  /** The Gate at which the next look for a Tower's place begins. */
  towerAt?: number;
  /** Set once every line stands and the ways out have been looked at. */
  checked?: true;
}
/** A way that is kept clear of buildings, and through which the ring gets a Gate. */
export interface Lane { id: string; points: Point[] }

/** Why the army is where it is. At `home` it grows; `plan` looks for a way; then it gathers outside its Gate, marches, fights and comes back. */
export type WarPhase = 'home' | 'plan' | 'gather' | 'march' | 'fight' | 'return';
export interface WarState {
  phase: WarPhase;
  /** When the phase began and when it ends whatever happens. */
  since: number; limit: number;
  /** The enemy seat it is after, and since when it has been after him. */
  target?: number; chosen: number;
  /** Attacks begun, those in a row that failed by seat, and the strength wanted against a seat that threw one back. */
  attacks: number; failed: Record<number, number>; need: Record<number, number>;
  /** No attack before this time; since then the army is waited for. */
  next: number;
  /** The way to the enemy's town, the leg it is on and when that leg ends at the latest. */
  way: Point[]; leg: number; legLimit: number;
  /** Until when it may turn aside from this leg for what it meets. */
  aside?: number;
  /** Strength at the start, the last time anything was won, and the health of what stands round it. */
  start: number; won: number; standing: number;
  /** The seat whose attack on this town has just failed, and how long he is to be gone after. */
  chase?: { seat: number; until: number };
  /** What it was last ordered to do, and when. */
  aim?: Aim;
  /** What its Catapults were last ordered at, while that is not what the army is after. */
  guns?: Aim;
  /** Since when those without an engine have waited for the men above a Gate to be cleared. */
  held?: number;
  /** The Gate its Powder kegs are for, and until when it waits for them. */
  blow?: { gate: number; until: number };
  /** Thinks in a row at which it was too weak. */
  weak: number;
}
export interface Aim { id?: number; point: Point; at: number; since: number }
/** A small party of its own: scouts, raiders or an escort. `hero`: the hero goes alone. */
export interface PartyState { task: 'scout' | 'raid' | 'escort'; hero?: true; point: Point; seat?: number; charge?: number; limit: number; there?: number; aim?: Aim }

/** A Summon its hero has given (#270): why, which Regiments, when, and until when they are left to answer it. */
export interface CallState { why: 'gather' | 'town' | 'fight'; regiments: number[]; at: number; until: number; over?: true }

export interface KingdomAiState {
  /** World time of the next think. */
  next: number;
  /** No new step of the list before this time (the difficulty's delay). */
  gapUntil: number;
  /** Steps of the list put off, by index, until this time. */
  deferred: Record<number, number>;
  /** Where the search for a site goes on, by what is searched for, and how often it has run out. */
  cursor: Record<string, number>;
  exhausted: Record<string, number>;
  /** Sites found at one think and built on at a later one, so that no think both searches and builds. */
  found: Record<string, { point: Point; yaw: number }>;
  /** Ground kept in the town for buildings that come later, by building; `none` where there was no room. */
  reserved: Record<string, { point: Point; yaw: number } | 'none'>;
  /** What the step waited for costs: training leaves it alone. */
  saving: Price;
  /** Training leaves it alone even while the army is small. */
  keeps?: true;
  /** What is set aside for the next level of a troop building: training leaves it alone. */
  levelSaving?: Price;
  /** Where the lanes were worked out from, and the lanes. */
  anchor?: Point;
  lanes: Lane[];
  ring?: Ring;
  /** The ring's radius while it is looked for, one a think: how many were tried, and the best with the metres of it that stand on buildings. */
  ringSize?: { center: Point; tried: number; radius: number; bad: number };
  /** Since when each Cart has found no way, and sites where a building shut one in: nothing is put there again. */
  jam: Record<number, { since: number; x: number; z: number }>;
  bad: { x: number; z: number; yaw: number }[];
  /** How often a builder has been sent to this unfinished building. */
  sent: Record<number, number>;
  /** Builders sent to look at ground out of sight before they build there (`Unit.plan`), by id. */
  looking: Record<number, { building: string; kind: string; point: Point; yaw: number }>;
  /** The attack, the party, and the danger at home the troops have gone to meet. */
  war: WarState;
  call?: CallState;
  party?: PartyState;
  danger?: Aim & { seat: number; most: number };
  /** When a party may next go out, by task, and when a start was last looked at. */
  partyAt: Record<string, number>;
  scouted: Record<number, number>;
  /** How strong each enemy seat was when last seen. */
  known: Record<number, { strength: number; at: number }>;
  /** How many men were seen on each enemy gatehouse, Tower and wall piece when it was last looked at, by id. */
  garrisons: Record<number, { men: number; at: number }>;
  /** The Carts and Caravans it has, and where one was lost to an enemy last. */
  haulers: Record<number, { from: number }>;
  robbed?: { at: number; from: number };
  /** The hero is hurt and keeps out of everything until he is well. */
  resting?: true;
  /** When a worker was last moved from one post to another. */
  movedAt?: number;
  /** The step last worked on, and why it is waiting: for reports and tests. */
  step?: number;
  waiting?: string;
  /** An action of its own refused, how often in a row, and the longest such row. */
  refused?: { key: string; count: number };
  worstRefused: number;
}

export function kingdomAiState(w: World, seat: number): KingdomAiState {
  const states = w.kingdomAi ??= {};
  return states[seat] ??= {
    // The seats think on different ticks.
    next: w.time + seat * 0.35, gapUntil: 0, deferred: {}, cursor: {}, exhausted: {}, found: {}, reserved: {}, saving: { ...FREE }, lanes: [], sent: {}, looking: {}, jam: {}, bad: [], worstRefused: 0,
    war: { phase: 'home', since: w.time, limit: Infinity, chosen: 0, attacks: 0, failed: {}, need: {}, next: 0, way: [], leg: 0, legLimit: 0, start: 0, won: 0, standing: 0, weak: 0 },
    partyAt: {}, scouted: {}, known: {}, garrisons: {}, haulers: {},
  };
}
