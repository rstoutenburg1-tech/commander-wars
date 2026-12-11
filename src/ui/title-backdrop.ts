import type { World } from '../game/core';
import { Battlefield, type Quality } from '../view/cartoon-battlefield';
import type { RuntimeAssets } from '../view/asset-loader';
import { chooseTitleBackdrop, titleBackdropOrbitAngle, transitionBackdropLifecycle, type TitleBackdropLifecycle } from './title-backdrop-state';

interface TitleBackdropOptions {
  canvasHost: HTMLElement;
  createWorld: () => World;
  loadAssets: () => Promise<RuntimeAssets | undefined>;
  quality: Quality;
}

function webglAvailable() {
  return typeof WebGLRenderingContext !== 'undefined' || typeof WebGL2RenderingContext !== 'undefined';
}

/** Owns the title-only Battlefield, its orbit loop, visibility pause and teardown. */
export class TitleBackdrop {
  private state: TitleBackdropLifecycle = 'idle';
  private view?: Battlefield;
  private world?: World;
  private frame?: number;
  private elapsed = 0;
  private lastFrame = 0;
  private frameCount = 0;
  private backdrop: HTMLElement;
  private readonly selection = new Set<number>();
  private onVisibilityChange = () => this.syncVisibility();

  constructor(private options: TitleBackdropOptions) {
    this.backdrop = options.canvasHost.closest<HTMLElement>('.setup-backdrop')!;
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    void this.initialize();
  }

  get lifecycleState() { return this.state; }
  get renderedFrames() { return this.frameCount; }

  dispose() {
    this.state = transitionBackdropLifecycle(this.state, 'dispose');
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.frame = undefined;
    this.stopListening();
    this.backdrop.classList.remove('has-live-backdrop');
    this.view?.dispose();
    this.view = undefined;
    this.world = undefined;
  }

  private async initialize() {
    const hasWebgl = webglAvailable();
    if (!hasWebgl) { this.stopListening(); return; }
    let assets;
    try { assets = await this.options.loadAssets(); }
    catch { this.stopListening(); return; }
    if (this.state === 'disposed' || chooseTitleBackdrop(hasWebgl, !!assets) !== 'live') return;
    let view: Battlefield | undefined;
    try {
      const world = this.options.createWorld();
      view = new Battlefield(this.options.canvasHost, assets, world.map);
      view.canvas.dataset.titleBackdropCanvas = 'true';
      view.setQuality(this.options.quality);
      view.setShowcase(true);
      view.setZoom(82);
      view.center({ x: 0, z: 0 });
      view.render(world, this.selection);
      this.view = view;
      this.world = world;
      this.backdrop.classList.add('has-live-backdrop');
      this.state = transitionBackdropLifecycle(this.state, 'start');
      this.lastFrame = performance.now();
      this.syncVisibility();
      this.schedule();
    } catch {
      view?.dispose();
      this.view = undefined;
      this.world = undefined;
      this.backdrop.classList.remove('has-live-backdrop');
      this.stopListening();
    }
  }

  private stopListening() { document.removeEventListener('visibilitychange', this.onVisibilityChange); }

  private syncVisibility() {
    if (this.state === 'idle' || this.state === 'disposed') return;
    if (document.hidden) {
      this.state = transitionBackdropLifecycle(this.state, 'pause');
      if (this.frame !== undefined) cancelAnimationFrame(this.frame);
      this.frame = undefined;
    } else if (this.state === 'paused') {
      this.state = transitionBackdropLifecycle(this.state, 'resume');
      this.lastFrame = performance.now();
      this.schedule();
    }
  }

  private schedule() {
    if (this.state !== 'running' || this.frame !== undefined) return;
    this.frame = requestAnimationFrame(this.renderFrame);
  }

  private renderFrame = (now: number) => {
    this.frame = undefined;
    if (this.state !== 'running' || !this.view || !this.world) return;
    try {
      this.elapsed += Math.max(0, Math.min(0.1, (now - this.lastFrame) / 1000));
      this.lastFrame = now;
      this.view.setOrbit(titleBackdropOrbitAngle(this.elapsed));
      this.view.render(this.world, this.selection);
      this.frameCount++;
      this.schedule();
    } catch {
      this.dispose();
    }
  };
}
