import assert from 'node:assert/strict';
import test from 'node:test';
import { healthBarColor } from '../src/view/hud-palette';

test('health bars switch to the art-bible amber and red thresholds', () => {
  assert.equal(healthBarColor(1), '#7BC24F');
  assert.equal(healthBarColor(0.5), '#E0A030');
  assert.equal(healthBarColor(0.25), '#C8402E');
  assert.equal(healthBarColor(0.1), '#C8402E');
});
