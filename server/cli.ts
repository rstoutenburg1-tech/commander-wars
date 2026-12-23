/**
 * Command-line options of the standalone server (`server/index.ts`, or the bundle from `pnpm server:bundle`).
 * With no options the behaviour is the hosted server's: `PORT` (default 8787) and `HOST` (default 0.0.0.0).
 * The extra options exist for the installed game's local server (docs/local-server.md).
 */
export interface ServerCliOptions {
  port: number; host: string;
  /** Print `CW_SERVER_LISTENING port=N` once the port is open. */
  reportPort: boolean;
  /** Shut down when stdin reaches end-of-file (the parent closed the pipe or died). */
  exitOnStdinClose: boolean;
  /** Shut down when this process id no longer exists. */
  parentPid?: number;
  /** Directory of `<map>.obstacles.json` files (`--obstacles-dir`, or env `CW_OBSTACLES_DIR`); the option wins over the env, both win over the repo's `maps/`. */
  obstaclesDir?: string;
  /** Directory of authored Map files `<name>.map.json` (`--maps-dir`, or env `CW_MAPS_DIR`; the option wins). Read once at start (ADR 0012). */
  mapsDir?: string;
}

export function listeningLine(port: number) { return `CW_SERVER_LISTENING port=${port}`; }

export function parseServerArgs(args: readonly string[], env: Record<string, string | undefined> = {}): ServerCliOptions {
  const result: ServerCliOptions = { port: Number(env.PORT ?? 8787), host: env.HOST ?? '0.0.0.0', reportPort: false, exitOnStdinClose: false };
  if (env.CW_OBSTACLES_DIR) result.obstaclesDir = env.CW_OBSTACLES_DIR;
  if (env.CW_MAPS_DIR) result.mapsDir = env.CW_MAPS_DIR;
  const value = (index: number, name: string) => { const next = args[index + 1]; if (next === undefined) throw new Error(`${name} needs a value`); return next; };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--local') { result.host = '127.0.0.1'; result.reportPort = true; }
    else if (arg === '--host') result.host = value(i++, arg);
    else if (arg === '--port') result.port = Number(value(i++, arg));
    else if (arg === '--report-port') result.reportPort = true;
    else if (arg === '--obstacles-dir') result.obstaclesDir = value(i++, arg);
    else if (arg === '--maps-dir') result.mapsDir = value(i++, arg);
    else if (arg === '--exit-on-stdin-close') result.exitOnStdinClose = true;
    else if (arg === '--parent-pid') { const pid = Number(value(i++, arg)); if (!Number.isInteger(pid) || pid <= 0) throw new Error('--parent-pid must be a positive process id'); result.parentPid = pid; }
    else throw new Error(`Unknown option ${arg}`);
  }
  if (!Number.isInteger(result.port) || result.port < 0 || result.port > 65535) throw new Error('PORT must be between 0 and 65535');
  return result;
}

export function processExists(pid: number): boolean {
  try { process.kill(pid, 0); return true; }
  catch (error) { return (error as NodeJS.ErrnoException).code === 'EPERM'; }
}

/** Calls `onGone` once, when `pid` stops existing. Returns the stop function. */
export function watchParent(pid: number, onGone: () => void, intervalMs = 1000, exists: (pid: number) => boolean = processExists) {
  const timer = setInterval(() => { if (!exists(pid)) { clearInterval(timer); onGone(); } }, intervalMs);
  return () => clearInterval(timer);
}

export function watchStdin(onClosed: () => void, stream: NodeJS.ReadableStream = process.stdin) {
  stream.on('end', onClosed); stream.on('close', onClosed); stream.on('error', onClosed);
  stream.resume();
}
