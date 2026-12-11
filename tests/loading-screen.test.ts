import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { aggregateLoadingProgress, nextLoadingTipIndex } from '../src/ui/loading-screen-state';

describe('loading screen progress', () => {
  test('starts at zero and reaches 100 when every weighted task is complete', () => {
    const tasks = [{ weight: 4, progress: 0 }, { weight: 1, progress: 0 }];
    assert.equal(aggregateLoadingProgress(tasks), 0);
    assert.equal(aggregateLoadingProgress([{ weight: 4, progress: 1 }, { weight: 1, progress: 1 }]), 100);
  });

  test('weights larger tasks more heavily', () => {
    assert.equal(aggregateLoadingProgress([{ weight: 9, progress: 1 }, { weight: 1, progress: 0 }]), 90);
  });

  test('never moves backward when totals change during loading', () => {
    const current = aggregateLoadingProgress([{ weight: 1, progress: 0.6 }]);
    assert.equal(aggregateLoadingProgress([{ weight: 1, progress: 0.4 }], current), 60);
  });

  test('counts failed tasks as complete so loading can finish', () => {
    assert.equal(aggregateLoadingProgress([{ weight: 1, progress: 0, failed: true }]), 100);
  });
});

describe('loading tip rotation', () => {
  test('advances and wraps through the available tips', () => {
    assert.equal(nextLoadingTipIndex(0, 3), 1);
    assert.equal(nextLoadingTipIndex(2, 3), 0);
  });

  test('keeps the index at zero when no rotation is possible', () => {
    assert.equal(nextLoadingTipIndex(0, 0), 0);
    assert.equal(nextLoadingTipIndex(0, 1), 0);
  });
});
