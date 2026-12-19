import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAction, applyAiAction, createWorld, defaultSettings, step, type GameAction, type World } from '../src/game/core';
import { observeAiActions } from '../src/game/ai';

// #195: the AI player sends the same actions as a human, through the same checks.

function aiWorld(difficulty: 'easy' | 'normal' | 'hard', alliance = [0, 1, 2, 3]): World {
  const settings = defaultSettings();
  settings.slots.forEach((slot, index) => { slot.controller = 'ai'; slot.difficulty = difficulty; slot.alliance = alliance[index]; });
  return createWorld(settings);
}

test('in a full all-AI match every action the AI sends passes validation', () => {
  for (const [difficulty, alliance] of [['normal', [0, 1, 2, 3]], ['hard', [0, 0, 1, 1]], ['easy', [0, 1, 0, 1]]] as const) {
    const w = aiWorld(difficulty, alliance), sent = new Map<string, number>(), refused: string[] = [];
    const stop = observeAiActions((seat, action, accepted) => {
      sent.set(action.type, (sent.get(action.type) ?? 0) + 1);
      if (!accepted) refused.push(`seat ${seat} t=${w.time.toFixed(1)} ${JSON.stringify(action)}`);
    });
    try { for (let tick = 0; tick < 20 * 240 && w.winner === null; tick++) step(w, 0.05); } finally { stop(); }
    assert.deepEqual(refused.slice(0, 5), [], `${refused.length} refused actions (${difficulty})`);
    for (const type of difficulty === 'easy' ? ['roster', 'production'] : ['roster', 'production', 'assign', 'formation', 'regimentSetting', 'order']) assert.ok(sent.get(type), `the AI sent no ${type} action (${difficulty})`);
  }
});

test('the AI entry works in a networked World and refuses a seat that is not an AI player', () => {
  const settings = defaultSettings();
  settings.slots.forEach((slot, index) => { slot.controller = index === 0 ? 'human' : 'ai'; });
  const w = createWorld(settings);
  w.networked = true;
  const action: GameAction = { type: 'production', field: 'reserve', value: 123 };
  assert.equal(applyAction(w, 1, action), false, 'the human path still refuses an AI seat in a networked World');
  assert.equal(applyAiAction(w, 1, action), true);
  assert.equal(w.players[1].production.reserve, 123);
  assert.equal(applyAiAction(w, 0, action), false, 'a human seat cannot use the AI entry');
  assert.equal(applyAiAction(w, 1, { type: 'production', field: 'reserve', value: 1e9 }), false, 'the checks of a human action still run');
});
