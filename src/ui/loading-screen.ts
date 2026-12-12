import type { Balance } from '../game/balance';
import type { RuntimeAssetProgress } from '../view/asset-loader';
import { gameplayTips } from './game-menu';
import { aggregateLoadingProgress, nextLoadingTipIndex } from './loading-screen-state';
import { titleBannerIdentity } from '../view/title-art';

const clampProgress = (value: number) => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));

function formatBytes(bytes: number) {
  if (bytes < 1_000_000) return `${Math.max(1, Math.round(bytes / 1_000))} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

/** Match transition overlay. Asset loading owns four fifths; scene preparation owns the rest. */
export class LoadingScreen {
  readonly root = document.createElement('div');
  private progressBar: HTMLElement;
  private progressFill: HTMLElement;
  private percentLabel: HTMLElement;
  private statusLabel: HTMLElement;
  private tipLabel: HTMLElement;
  private tipIndex = 0;
  private assetProgress = 0;
  private preparationProgress = 0;
  private percent = 0;
  private rotationTimer: number;
  private fadeTimer?: number;
  private destroyed = false;
  private readonly tips: string[];

  constructor(balance: Balance, team = 0) {
    this.tips = gameplayTips(balance);
    const teamColor = titleBannerIdentity(team).color;
    this.root.id = 'loading-screen';
    this.root.className = 'loading-screen';
    this.root.dataset.loadingScreen = 'true';
    this.root.innerHTML = `
      <section class="loading-card theme-frame theme-chamfer" aria-labelledby="loading-title">
        <span class="theme-frame__fitting theme-frame__fitting--tl" aria-hidden="true"></span>
        <span class="theme-frame__fitting theme-frame__fitting--tr" aria-hidden="true"></span>
        <span class="theme-frame__fitting theme-frame__fitting--bl" aria-hidden="true"></span>
        <span class="theme-frame__fitting theme-frame__fitting--br" aria-hidden="true"></span>
        <img class="loading-crest" src="/crest.svg" width="76" height="76" alt="">
        <div class="loading-leather-header theme-leather" aria-hidden="true"><span class="loading-header-jewel" style="background-color: ${teamColor}"></span></div>
        <div class="loading-card-body theme-steel theme-chamfer">
          <p class="loading-brand">Commander Wars</p>
          <h1 id="loading-title">Preparing battlefield</h1>
          <div class="loading-progress-row">
            <div id="loading-progress" class="loading-progress" role="progressbar" aria-label="Match loading progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" data-progress="0">
              <span class="loading-progress__fill"></span>
            </div>
            <strong class="loading-percent">0%</strong>
          </div>
          <p class="loading-status" aria-live="polite">Loading battlefield assets</p>
          <section class="loading-tip theme-divider" aria-label="Gameplay tip">
            <h2>Field guide</h2>
            <p></p>
          </section>
        </div>
      </section>`;
    this.progressBar = this.root.querySelector('#loading-progress')!;
    this.progressFill = this.root.querySelector('.loading-progress__fill')!;
    this.percentLabel = this.root.querySelector('.loading-percent')!;
    this.statusLabel = this.root.querySelector('.loading-status')!;
    this.tipLabel = this.root.querySelector('.loading-tip p')!;
    this.tipLabel.textContent = this.tips[0] ?? '';
    this.rotationTimer = window.setInterval(() => this.rotateTip(), 4500);
  }

  setAssetProgress(progress: RuntimeAssetProgress) {
    this.assetProgress = clampProgress(progress.fraction);
    const count = progress.total ? `${Math.min(progress.done, progress.total)} / ${progress.total} files` : 'Scanning battlefield assets';
    const bytes = progress.loadedBytes > 0 ? ` · ${formatBytes(progress.loadedBytes)} loaded` : '';
    const failures = progress.failed > 0 ? ' · procedural fallbacks ready' : '';
    this.statusLabel.textContent = `Loading models and textures · ${count}${bytes}${failures}`;
    this.updateProgress();
  }

  finishAssetLoad() {
    this.assetProgress = 1;
    this.statusLabel.textContent = 'Preparing battlefield scene';
    this.updateProgress();
  }

  setPreparingProgress(progress: number) {
    this.preparationProgress = clampProgress(progress);
    this.updateProgress();
  }

  complete() {
    this.preparationProgress = 1;
    this.statusLabel.textContent = 'Battlefield ready';
    this.updateProgress();
    this.root.dataset.ready = 'true';
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    window.clearInterval(this.rotationTimer);
    if (this.fadeTimer !== undefined) window.clearTimeout(this.fadeTimer);
    this.root.remove();
  }

  private updateProgress() {
    this.percent = aggregateLoadingProgress([
      { weight: 4, progress: this.assetProgress },
      { weight: 1, progress: this.preparationProgress },
    ], this.percent);
    this.progressBar.setAttribute('aria-valuenow', String(this.percent));
    this.progressBar.dataset.progress = String(this.percent);
    this.progressFill.style.width = `${this.percent}%`;
    this.percentLabel.textContent = `${this.percent}%`;
  }

  private rotateTip() {
    if (this.destroyed || this.tips.length < 2) return;
    this.tipLabel.classList.add('is-fading');
    if (this.fadeTimer !== undefined) window.clearTimeout(this.fadeTimer);
    this.fadeTimer = window.setTimeout(() => {
      this.tipIndex = nextLoadingTipIndex(this.tipIndex, this.tips.length);
      this.tipLabel.textContent = this.tips[this.tipIndex] ?? '';
      this.tipLabel.classList.remove('is-fading');
      this.fadeTimer = undefined;
    }, 220);
  }
}
