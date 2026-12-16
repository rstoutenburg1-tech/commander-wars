// `pnpm test:soak`: the full solid-ground soak (#142, ADR 0008), three seeded 4-seat AI matches of 20 minutes each.
// Sets CW_LONG_SOAK=1 for the test process in a way that works in any shell; plain `pnpm test` runs the short soak.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const cli = createRequire(import.meta.url).resolve('tsx/cli');
const result = spawnSync(process.execPath, [cli, '--test', '--test-concurrency=1', 'tests/solid-ground.test.ts'], { stdio: 'inherit', env: { ...process.env, CW_LONG_SOAK: '1' } });
process.exit(result.status ?? 1);
