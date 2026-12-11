export interface ProjectileLease<T> { readonly value: T; readonly slot: number; readonly generation: number }

interface Slot<T> { value: T; generation: number; active: boolean; usedAt: number }

/** Reuses a bounded set of render objects, recycling the oldest live lease at capacity. */
export class ProjectilePool<T> {
  private readonly slots: Slot<T>[] = [];
  private sequence = 0;

  constructor(readonly capacity: number, private readonly create: () => T) {
    if (!Number.isSafeInteger(capacity) || capacity < 1) throw new RangeError('Projectile pool capacity must be a positive integer');
  }

  get activeCount() { return this.slots.reduce((count, slot) => count + Number(slot.active), 0); }

  acquire(): ProjectileLease<T> {
    let index = this.slots.findIndex(slot => !slot.active);
    if (index < 0 && this.slots.length < this.capacity) {
      index = this.slots.length;
      this.slots.push({ value: this.create(), generation: 0, active: false, usedAt: 0 });
    }
    if (index < 0) {
      index = 0;
      for (let candidate = 1; candidate < this.slots.length; candidate++)
        if (this.slots[candidate].usedAt < this.slots[index].usedAt) index = candidate;
    }
    const slot = this.slots[index];
    slot.active = true;
    slot.usedAt = ++this.sequence;
    slot.generation++;
    return { value: slot.value, slot: index, generation: slot.generation };
  }

  isActive(lease: ProjectileLease<T>) {
    const slot = this.slots[lease.slot];
    return !!slot && slot.active && slot.generation === lease.generation;
  }

  release(lease: ProjectileLease<T>) {
    if (!this.isActive(lease)) return false;
    this.slots[lease.slot].active = false;
    return true;
  }
}
