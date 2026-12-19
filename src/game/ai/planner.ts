// The planner core (#197, ADR 0013): a pure, bounded A* over Fact states. It knows nothing of the game: Facts are plain values,
// a Task has preconditions, effects and a cost, a Goal says when a state is good enough. Nothing in the game calls it yet.
// Deterministic: no random numbers, Tasks are tried in the order given, ties go to the earlier Task.

/** A Fact value. Plain data only, so states can be compared and hashed. */
export type FactValue = number | boolean | string;
export type Facts = Readonly<Record<string, FactValue>>;

export interface PlannerTask {
  id: string;
  /** Cost of this step (seconds of delay plus a price for resources, ADR 0013). Never negative. A function gives the cost from the state the Task starts in (#199: the wait to afford a build depends on it). */
  cost: number | ((facts: Facts) => number);
  /** True when the Task may run in this state. */
  preconditions(facts: Facts): boolean;
  /** The state after the Task. Must return a new object; the input is not changed. */
  effects(facts: Facts): Facts;
}

export interface PlannerGoal {
  satisfied(facts: Facts): boolean;
  /** Optional lower bound on the remaining cost. Must be admissible (never above the true cost); absent means zero. */
  heuristic?(facts: Facts): number;
}

export interface PlannerLimits { maxDepth: number; maxNodes: number }

export type NoPlanReason = 'no-plan' | 'depth-limit' | 'node-limit';
export type PlanResult =
  | { found: true; tasks: string[]; cost: number; nodes: number }
  | { found: false; reason: NoPlanReason; nodes: number };

/** The canonical text of a state: keys sorted, so two equal states give the same text whatever the key order. */
export function factsKey(facts: Facts): string {
  return Object.keys(facts).sort().map(key => `${key}=${typeof facts[key]}:${String(facts[key])}`).join('\n');
}

export function factsEqual(a: Facts, b: Facts): boolean { return factsKey(a) === factsKey(b); }

/** A 32-bit FNV-1a hash of the canonical text; equal states always hash equal. */
export function hashFacts(facts: Facts): number {
  let hash = 0x811c9dc5;
  const text = factsKey(facts);
  for (let i = 0; i < text.length; i++) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 0x01000193) >>> 0; }
  return hash >>> 0;
}

interface Node { facts: Facts; key: string; g: number; f: number; depth: number; seq: number; parent: Node | undefined; task: string | undefined; dead?: boolean }

/** A binary min-heap ordered by f, then by creation order (the earlier-generated node, hence the earlier Task, first). */
class Open {
  private items: Node[] = [];
  get size() { return this.items.length; }
  private less(a: Node, b: Node) { return a.f < b.f || (a.f === b.f && a.seq < b.seq); }
  push(node: Node) {
    const items = this.items; let i = items.push(node) - 1;
    while (i > 0) { const parent = (i - 1) >> 1; if (!this.less(items[i], items[parent])) break; [items[i], items[parent]] = [items[parent], items[i]]; i = parent; }
  }
  pop(): Node {
    const items = this.items, top = items[0], last = items.pop()!;
    if (items.length) {
      items[0] = last; let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < items.length && this.less(items[l], items[m])) m = l;
        if (r < items.length && this.less(items[r], items[m])) m = r;
        if (m === i) break;
        [items[i], items[m]] = [items[m], items[i]]; i = m;
      }
    }
    return top;
  }
}

/**
 * The cheapest sequence of Tasks from `start` to a state that satisfies `goal`, within the limits.
 * `maxDepth` bounds the Tasks in a Plan; `maxNodes` bounds the states expanded. A start that already satisfies the goal gives an empty Plan.
 * No Plan gives a reason: `depth-limit` or `node-limit` when a limit cut the search short, `no-plan` when the whole reachable space was searched.
 */
export function plan(start: Facts, tasks: readonly PlannerTask[], goal: PlannerGoal, limits: PlannerLimits): PlanResult {
  const costOf = (task: PlannerTask, facts: Facts) => {
    const cost = typeof task.cost === 'function' ? task.cost(facts) : task.cost;
    if (!(cost >= 0) || !Number.isFinite(cost)) throw new Error(`Task ${task.id} has an invalid cost`);
    return cost;
  };
  for (const task of tasks) if (typeof task.cost === 'number') costOf(task, start);
  const h = (facts: Facts) => goal.heuristic?.(facts) ?? 0;
  // Per state, the non-dominated (cost, depth) routes found so far: a dearer route may still be the only one that fits the depth limit.
  const open = new Open(), best = new Map<string, Node[]>();
  let seq = 0, expanded = 0, depthCut = false;
  const root: Node = { facts: start, key: factsKey(start), g: 0, f: h(start), depth: 0, seq: seq++, parent: undefined, task: undefined };
  best.set(root.key, [root]);
  open.push(root);
  while (open.size) {
    const node = open.pop();
    if (node.dead) continue; // a route at most as dear and as long was found since
    if (goal.satisfied(node.facts)) {
      const ids: string[] = [];
      for (let at: Node | undefined = node; at?.task !== undefined; at = at.parent) ids.push(at.task);
      return { found: true, tasks: ids.reverse(), cost: node.g, nodes: expanded };
    }
    if (node.depth >= limits.maxDepth) { depthCut = true; continue; }
    if (expanded >= limits.maxNodes) return { found: false, reason: 'node-limit', nodes: expanded };
    expanded++;
    for (const task of tasks) {
      if (!task.preconditions(node.facts)) continue;
      const facts = task.effects(node.facts), key = factsKey(facts), g = node.g + costOf(task, node.facts), depth = node.depth + 1, routes = best.get(key) ?? [];
      if (routes.some(route => route.g <= g && route.depth <= depth)) continue;
      const child: Node = { facts, key, g, f: g + h(facts), depth, seq: seq++, parent: node, task: task.id };
      for (const route of routes) if (g <= route.g && depth <= route.depth) route.dead = true;
      best.set(key, [...routes.filter(route => !route.dead), child]);
      open.push(child);
    }
  }
  return { found: false, reason: depthCut ? 'depth-limit' : 'no-plan', nodes: expanded };
}
