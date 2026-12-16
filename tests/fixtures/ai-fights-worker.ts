import { parentPort, workerData } from 'node:worker_threads';
import { watchAiFights } from './ai-fights';

// One all-AI match, run in a worker so the three alliance layouts share the wall clock (tests/regiment-engagement.test.ts, #140).
if (parentPort) parentPort.postMessage({ alliance: workerData.alliance, fights: watchAiFights(workerData.alliance, 3, workerData.limitSeconds) });
