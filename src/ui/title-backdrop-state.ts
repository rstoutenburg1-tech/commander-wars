/** The camera eases around a small arc and returns to its opening view each period. */
export function titleBackdropOrbitAngle(elapsedSeconds: number, periodSeconds = 64, amplitudeRadians = 0.06): number {
  if (!Number.isFinite(elapsedSeconds) || !Number.isFinite(periodSeconds) || periodSeconds <= 0 || !Number.isFinite(amplitudeRadians)) return 0;
  return Math.sin(elapsedSeconds / periodSeconds * Math.PI * 2) * amplitudeRadians;
}

export type TitleBackdropLifecycle = 'idle' | 'running' | 'paused' | 'disposed';
export type TitleBackdropLifecycleEvent = 'start' | 'pause' | 'resume' | 'dispose';

export function chooseTitleBackdrop(webglAvailable: boolean, assetsLoaded: boolean): 'live' | 'image' {
  return webglAvailable && assetsLoaded ? 'live' : 'image';
}

/** Idempotent transitions let visibility changes and teardown race safely. */
export function transitionBackdropLifecycle(state: TitleBackdropLifecycle, event: TitleBackdropLifecycleEvent): TitleBackdropLifecycle {
  if (state === 'disposed' || event === 'dispose') return 'disposed';
  if (event === 'start' && state === 'idle') return 'running';
  if (event === 'pause' && state === 'running') return 'paused';
  if (event === 'resume' && state === 'paused') return 'running';
  return state;
}
