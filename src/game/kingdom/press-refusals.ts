import type { ActionRefusal, World } from '../core';
import { isStructureUnit } from '../units';
import { isGate } from './defences';
import { garrisonRefusal } from './towers';

/** The reasons for the refused Kingdom actions that had none: `cancelBuild`, `gate`, `garrison` and `dismount`. A pure read. */
export function pressRefusal(w: World, seat: number, a: { type?: unknown; id?: unknown; action?: unknown; gate?: unknown; tower?: unknown; unit?: unknown }): ActionRefusal | null {
  if (!w.kingdom) return null;
  const own = (id: unknown) => w.units.find(u => u.id === id && u.team === seat && u.hp > 0);
  if (a.type === 'cancelBuild') {
    const building = own(a.id);
    // A builder's id cancels what he is on his way to look at.
    return building && (building.plan || isStructureUnit(building.kind) && building.build) ? null : { reason: 'not-building', message: 'That is not a building of yours under construction' };
  }
  if (a.type === 'gate') {
    if (a.action !== 'lock' && a.action !== 'holdOpen' && a.action !== 'auto') return { reason: 'invalid', message: 'A Gate takes Lock, Hold open or Auto' };
    const gate = own(a.gate);
    if (!gate || !isGate(gate)) return { reason: 'not-yours', message: 'That is not a Gate of yours' };
    return gate.forced ? { reason: 'forced-open', message: 'The Gate is forced open: Builders must repair its doors first' } : null;
  }
  if (a.type === 'garrison') return garrisonRefusal(w, seat, a.tower, a.unit);
  if (a.type === 'dismount') return own(a.unit) ? null : { reason: 'not-yours', message: 'That is not a unit of yours' };
  return null;
}
