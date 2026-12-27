import type { ActionRefusal, GroundBox, Point, World } from '../core';
import { unitDefinition } from '../units';
import { buildingDefinition } from './buildings';
import { buildingPrice, buildRefusal } from './build';
import { defenceDefinition, isDefenceRole } from './defences';
import { orderTarget, withKnownUnits } from './knowledge';
import { selectionLimit } from './troops';
import { wallRefusal } from './walls';
import { countingTrees, treesKnown, treesToFell } from './trees';

/**
 * What a `build` or `buildWall` action would do, for the client's ghost (ADR 0016). The client may not judge a place itself. It
 * asks the very functions the action asks, so the two cannot disagree, and it changes nothing. It knows what the seat knows.
 */

export interface PreviewBox extends GroundBox { kind: string }
interface Price { gold: number; wood: number; ore: number }
/** Filled in by the placement tests (`build.ts`, `walls.ts`, `gate-tower.ts`) as soon as they know where and for how much. */
export interface Shape { boxes?: PreviewBox[]; price?: Price; unseen?: boolean }
/** `unseen`: it can be ordered, but a builder goes to look at the ground first and it may still turn out taken (`plan.ts`). */
/** `trees`: for a Lumber Mill, the nearest trees that would count for it, to be marked. `felled`: the trees that go, each of which a builder clears first; absent when there are none. */
export interface Preview { ok: boolean; unseen?: true; reason?: string; message?: string; at?: Point; price: Price; boxes: PreviewBox[]; trees?: Point[]; felled?: Point[] }
/** At most so many trees are sent with a mill's preview. */
const TREES_SHOWN = 24;

const NOTHING = { gold: 0, wood: 0, ore: 0 };
const round = (n: number) => Math.round(n * 1000) / 1000 + 0;
const invalid: ActionRefusal = { reason: 'invalid', message: 'That cannot be previewed' };

/** Where a refused building would have stood, when the test stopped before it got that far: where it was asked for. */
function asked(w: World, seat: number, id: unknown, point: unknown, yaw: unknown, material: unknown): Shape {
  const p = point as Point | undefined, turn = yaw ?? 0;
  if (!p || typeof p !== 'object' || !Number.isFinite(p.x) || !Number.isFinite(p.z) || typeof turn !== 'number' || !Number.isFinite(turn)) return {};
  if (Math.abs(p.x) > w.map.size.half || Math.abs(p.z) > w.map.size.half) return {};
  const building = buildingDefinition(id), rules = w.balance.kingdom, at = { x: p.x, z: p.z, yaw: turn };
  if (building) return {
    boxes: [{ ...at, halfWidth: unitDefinition(building.kind).footprint!.halfWidth, halfDepth: unitDefinition(building.kind).footprint!.halfDepth, kind: building.kind }],
    price: buildingPrice(w, seat, building),
  };
  const defence = typeof id === 'string' && isDefenceRole(id) && id !== 'wall' ? defenceDefinition(id, material ?? 'timber') : undefined;
  if (!defence) return {};
  const value = (material ?? 'timber') as 'timber' | 'stone', gate = defence.id === 'gate', half = (gate ? rules.gates.width : rules.towers.size) / 2;
  return { boxes: [{ ...at, halfWidth: half, halfDepth: gate ? rules.walls.thickness / 2 : half, kind: defence.kind }], price: (gate ? rules.gates : rules.towers)[value].cost };
}

const pointsOf = (trees: readonly Point[]) => trees.map(t => ({ x: round(t.x), z: round(t.z) }));
const answer = (refusal: ActionRefusal | null, shape: Shape): Preview => {
  const { gold, wood, ore } = shape.price ?? NOTHING;
  return {
    ok: !refusal, ...!refusal && shape.unseen && { unseen: true as const }, ...refusal && { reason: refusal.reason, message: refusal.message }, ...refusal?.at && { at: refusal.at },
    price: { gold: round(gold), wood: round(wood), ore: round(ore) },
    boxes: (shape.boxes ?? []).map(b => ({ x: round(b.x), z: round(b.z), halfWidth: round(b.halfWidth), halfDepth: round(b.halfDepth), yaw: round(b.yaw), kind: b.kind })),
  };
};

/** `input` is plain, possibly hostile data. */
export function previewAction(w: World, seat: number, input: unknown): Preview {
  const a = (input && typeof input === 'object' && !Array.isArray(input) ? input : {}) as Record<string, unknown>;
  if (a.type !== 'build' && a.type !== 'buildWall') return answer(invalid, {});
  const player = w.players[seat];
  if (!player || player.eliminated || w.winner !== null) return answer({ reason: 'not-playing', message: 'You are out of the match' }, {});
  return withKnownUnits(w, seat, () => {
    const ids = a.ids;
    const badIds = ids !== undefined && !(Array.isArray(ids) && ids.length <= selectionLimit(w) && ids.every(id => Number.isSafeInteger(id) && (id as number) > 0) &&
      // As the action: another's Unit that the seat does not know of is as an id that is nobody's.
      !ids.some(id => { const unit = w.kingdom ? orderTarget(w, seat, id) : w.units.find(u => u.id === id); return !!unit && unit.team !== seat; }));
    if (badIds) return answer(invalid, {});
    const shape: Shape = {};
    // Trees are part of the Map, which every seat knows; what is felled already goes by the buildings it knows of.
    const felled = (of: Shape) => { const go = treesToFell(w, seat, of.boxes ?? []).flat(); return go.length > 0 && { felled: pointsOf(go) }; };
    if (a.type === 'buildWall') { const refusal = wallRefusal(w, seat, a.from, a.to, a.material, shape); return { ...answer(refusal, shape), ...felled(shape) }; }
    const refusal = buildRefusal(w, seat, a.building, a.point, a.yaw, a.material, shape);
    const shown = shape.boxes ? shape : asked(w, seat, a.building, a.point, a.yaw, a.material), out = { ...answer(refusal, shown), ...felled(shown) };
    const box = buildingDefinition(a.building as string)?.woods && treesKnown(w) ? shown.boxes?.[0] : undefined;
    return box ? { ...out, trees: pointsOf(countingTrees(w, seat, box).slice(0, TREES_SHOWN)) } : out;
  });
}
