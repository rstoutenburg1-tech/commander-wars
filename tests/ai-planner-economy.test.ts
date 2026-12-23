import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorld, defaultSettings, step, type GameAction, type World } from '../src/game/core';
import { assignAiProfile, observeAiActions, observePlans, plan, previewPlan, stepAI } from '../src/game/ai';
import { homeStructure } from '../src/game/structures';
import { ensurePlannerBalance } from './fixtures/planner-balance';

// #199: the planner runs the economy. Goals, Tasks, completion tests, seat profiles, and the Keep Tier times against the present AI.

function plannerWorld(settingsOf?: (settings: ReturnType<typeof defaultSettings>) => void): World {
  const settings = defaultSettings();
  settings.balance = ensurePlannerBalance();
  settingsOf?.(settings);
  return createWorld(settings);
}
function allAi(planner: boolean, difficulty: 'easy' | 'normal' | 'hard' = 'normal'): World {
  const settings = defaultSettings();
  settings.slots.forEach((slot, index) => { slot.controller = 'ai'; slot.difficulty = difficulty; slot.alliance = index; });
  if (planner) settings.balance = ensurePlannerBalance();
  return createWorld(settings);
}
function developed(w: World, team: number, tier = 1) {
  const p = w.players[team];
  Object.assign(p, { tier, gold: 3000, wood: 2000, ore: 2000, aiTimer: 0 });
  const levels = { barracks: tier === 1 ? 2 : 3, forest: Math.min(3, tier), quarry: Math.min(3, tier), goldmine: Math.min(3, tier), crafting: tier === 1 ? 1 : 2 };
  for (const [kind, level] of Object.entries(levels) as [keyof typeof levels, number][]) homeStructure(w, team, kind)!.level = level;
  return p;
}

test('the planner core takes a cost that depends on the state the Task starts in', () => {
  const tasks = [
    { id: 'slow', cost: (f: Readonly<Record<string, number | boolean | string>>) => f.n as number * 10, preconditions: () => true, effects: (f: Readonly<Record<string, number | boolean | string>>) => ({ ...f, done: true }) },
    { id: 'step', cost: 1, preconditions: (f: Readonly<Record<string, number | boolean | string>>) => (f.n as number) > 0, effects: (f: Readonly<Record<string, number | boolean | string>>) => ({ ...f, n: (f.n as number) - 1 }) },
  ];
  const result = plan({ n: 2, done: false }, tasks, { satisfied: f => f.done === true }, { maxDepth: 5, maxNodes: 100 });
  assert.deepEqual(result.found && [result.tasks, result.cost], [['step', 'step', 'slow'], 2]);
});

test('with wood short the AI builds a forest before a barracks', () => {
  const w = plannerWorld(settings => settings.slots.forEach(slot => { slot.controller = 'ai'; }));
  w.time = 200; // the early Barracks upgrade of seat 2 is due
  const p = Object.assign(w.players[2], { gold: 3000, wood: 0, ore: 2000, aiTimer: 0 });
  const forest = homeStructure(w, 2, 'forest')!, barracks = homeStructure(w, 2, 'barracks')!;
  assert.deepEqual([forest.level, barracks.level], [0, 1]);
  // The Plan for the army goal alone: the Barracks needs wood the seat cannot make without a forest.
  const army = previewPlan(w, 2, 'army');
  assert.ok(army.found);
  const order = army.found ? army.tasks.filter(id => id.startsWith('build:')) : [];
  assert.deepEqual(order.slice(0, 2), ['build:forest:1', 'build:barracks:2']);
  // And what the AI sends: the forest first, never the barracks before it.
  const sent: string[] = [];
  const stop = observeAiActions((seat, action, accepted) => { if (seat === 2 && action.type === 'upgradeStructure' && accepted) sent.push(w.structures.find(s => s.id === action.id)!.structure); });
  try { stepAI(w, .05); } finally { stop(); }
  assert.equal(sent[0], 'forest');
  assert.ok(!sent.includes('barracks'));
  assert.ok(p.planner && p.planner.plan.length > 0 || forest.construction);
});

test('a Plan step has a completion test and a time allowance; a step that passes neither fails the Plan and the reason is recorded', () => {
  // Easy, so that the Keep's time (the Goal that would take over) is far off.
  const w = plannerWorld(settings => settings.slots.forEach(slot => { slot.controller = 'ai'; slot.difficulty = 'easy'; }));
  const p = Object.assign(w.players[2], { gold: 3000, wood: 0, ore: 2000, aiTimer: 0, highestLevel: 0 });
  for (const id of ['forest', 'quarry', 'crafting', 'goldmine'] as const) homeStructure(w, 2, id)!.level = 1;
  // The Plan waits for the wood its forest will bring, but nothing runs the economy here, so none comes in and the step cannot finish.
  w.time = 150; stepAI(w, .05);
  assert.ok(p.planner!.plan.includes('build:barracks:2'), p.planner!.plan.join(','));
  const index = p.planner!.plan.indexOf('build:barracks:2'), allowance = p.planner!.allowances[index], began = p.planner!.stepStart;
  assert.ok(p.planner!.step <= index && allowance > 0);
  p.aiTimer = 0; w.time = began + allowance - 1; stepAI(w, .05);
  assert.equal(p.planner!.plan.includes('build:barracks:2'), true, 'inside its allowance the step waits');
  assert.equal(homeStructure(w, 2, 'barracks')!.construction, undefined);
  p.aiTimer = 0; w.time = began + allowance + 10; stepAI(w, .05);
  assert.match(p.planner!.reason, /^task-failed:/);
  const failedAt = w.time;
  assert.equal(p.planner!.plan.length, 0);
  assert.ok(p.planner!.replanAt > failedAt && p.planner!.replanAt <= failedAt + w.balance.planner.limits.easy.reactionDelay + .01, 'the reaction delay of the difficulty');
  p.aiTimer = 0; w.time = failedAt + .5; stepAI(w, .05);
  assert.equal(p.planner!.plan.length, 0, 'no new Plan before the reaction delay has passed');
  p.aiTimer = 0; w.time = failedAt + 5; stepAI(w, .05);
  assert.ok(p.planner!.plan.length > 0 && /^task-failed/.test(p.planner!.reason), 'planned again after the delay, the reason kept');
});

test('a completed step moves the Plan on, and the Goal, Plan and reason are readable', () => {
  const w = plannerWorld(settings => settings.slots.forEach(slot => { slot.controller = 'ai'; }));
  const seen: string[] = [];
  const stop = observePlans((seat, state) => { if (seat === 1) seen.push(`${state.goal}|${state.reason}|${state.plan.join(',')}`); });
  try { stepAI(w, .05); } finally { stop(); }
  const state = w.players[1].planner!;
  assert.equal(state.profile, 'vanguard');
  assert.equal(state.goal, '', 'at the start every opening is already begun in one think');
  assert.ok(seen[0].startsWith('grow-economy|first|'), seen[0]);
  assert.ok(seen[0].includes('build:forest:1') && seen[0].includes('build:quarry:1') && seen[0].includes('build:crafting:1'));
  for (const id of ['forest', 'quarry', 'crafting'] as const) assert.ok(homeStructure(w, 1, id)!.construction, `${id} is under construction`);
});

test('compositions, training order, craft choice and timing are profiles any seat can play', () => {
  const asSeen = (seat: number, profile?: string) => {
    const w = plannerWorld(settings => settings.slots.forEach(slot => { slot.controller = 'ai'; })); w.time = 100;
    for (const team of [1, 2, 3]) developed(w, team);
    if (profile) assignAiProfile(w, seat, profile);
    stepAI(w, .05);
    return w;
  };
  const byDefault = asSeen(1);
  assert.deepEqual(byDefault.players[1].production.counts, { footman: 3, archer: 1, musketeer: 0, knight: 0, ram: 0, catapult: 0 });
  assert.deepEqual(byDefault.players[2].production.counts, { footman: 2, archer: 0, musketeer: 2, knight: 0, ram: 0, catapult: 0 });
  assert.deepEqual(byDefault.players[3].production.counts, { footman: 2, archer: 2, musketeer: 0, knight: 0, ram: 0, catapult: 0 });
  // Seat 1 plays seat 2's profile: the same make-up, the same opening skill.
  const swapped = asSeen(1, 'duelist');
  assert.deepEqual(swapped.players[1].production.counts, byDefault.players[2].production.counts);
  assert.notDeepEqual(swapped.players[1].skills, byDefault.players[1].skills, 'a different training order');
  assert.equal(swapped.players[1].skills.cleave, 1);
  assert.equal(byDefault.players[1].skills.rally, 1);
  // And seat 2 plays the plain profile.
  assert.deepEqual(asSeen(2, 'raider').players[2].production.counts, byDefault.players[3].production.counts);
  assert.throws(() => assignAiProfile(plannerWorld(), 1, 'nobody'), /Unknown planner profile/);
});

test('with the switch off the AI keeps no planner state and sends no planner actions', () => {
  const w = allAi(false);
  for (let tick = 0; tick < 20 * 30; tick++) step(w, 0.05);
  assert.ok(w.players.every(p => p.planner === undefined));
});

test('in a full match with the switch on every action the planner sends passes validation, and the production interval is sent once per Plan step', () => {
  for (const [difficulty, alliance] of [['normal', [0, 1, 2, 3]], ['hard', [0, 0, 1, 1]], ['easy', [0, 1, 0, 1]]] as const) {
    const w = allAi(true, difficulty); w.settings.slots.forEach((slot, index) => { slot.alliance = alliance[index]; });
    const sent = new Map<string, number>(), refused: string[] = [], intervalAt: number[][] = [[], [], [], []];
    const stop = observeAiActions((seat: number, action: GameAction, accepted: boolean) => {
      sent.set(action.type, (sent.get(action.type) ?? 0) + 1);
      if (!accepted) refused.push(`seat ${seat} t=${w.time.toFixed(1)} ${JSON.stringify(action)}`);
      if (action.type === 'production' && action.field === 'interval') intervalAt[seat].push(w.time);
    });
    try { for (let tick = 0; tick < 20 * 260 && w.winner === null; tick++) step(w, 0.05); } finally { stop(); }
    assert.deepEqual(refused.slice(0, 5), [], `${refused.length} refused actions (${difficulty})`);
    for (const type of ['roster', 'production', 'upgradeStructure', 'skill']) assert.ok(sent.get(type), `the planner sent no ${type} action (${difficulty})`);
    for (const times of intervalAt) for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= w.balance.planner.intervalHold - 1e-6, 'the interval action is not repeated within its hold');
  }
});

test('with the switch on an AI player reaches Keep Tier 2 no later than the present AI does', () => {
  const reach = (planner: boolean) => {
    const w = allAi(planner), times: (number | undefined)[] = [undefined, undefined, undefined, undefined];
    for (let tick = 0; tick < 20 * 290 && w.winner === null; tick++) { step(w, 0.05); w.players.forEach((p, seat) => { if (p.tier >= 2 && times[seat] === undefined) times[seat] = w.time; }); }
    return times;
  };
  const old = reach(false), now = reach(true);
  now.forEach((time, seat) => {
    assert.ok(old[seat] !== undefined, `the present AI reaches Tier 2 (seat ${seat})`);
    assert.ok(time !== undefined && time <= old[seat]!, `seat ${seat}: planner ${time} against present AI ${old[seat]}`);
  });
});
