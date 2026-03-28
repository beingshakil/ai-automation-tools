/**
 * Floating progress overlay component
 * Displays collection progress on the AI platform page
 */

import { ProgressInfo, CollectionStatus, ClaudeUsageData } from '@/types';
import { formatDuration } from '@/core/utils';

interface FloatingProgressState {
  isMinimized: boolean;
  position: { x: number; y: number };
}

const STORAGE_KEY = 'floatingProgressState';
const DEFAULT_STATE: FloatingProgressState = {
  isMinimized: false,
  position: { x: 20, y: 20 },
};

export class FloatingProgress {
  private host: HTMLElement | null = null;
  private shadow: ShadowRoot | null = null;
  private container: HTMLElement | null = null;
  private isVisible: boolean = false;
  private isMinimized: boolean = false;
  private isDragging: boolean = false;
  private position: { x: number; y: number } = { ...DEFAULT_STATE.position };
  private dragOffset: { x: number; y: number } = { x: 0, y: 0 };
  private boundMouseMove: (e: MouseEvent) => void;
  private boundMouseUp: () => void;
  private timeTickInterval: ReturnType<typeof setInterval> | null = null;
  private lastStartedAt: number | null = null;
  private lastTotalPausedMs: number = 0;
  private lastProcessedCount: number = 0;

  constructor() {
    this.boundMouseMove = this.onMouseMove.bind(this);
    this.boundMouseUp = this.onMouseUp.bind(this);
    this.loadSavedState();
  }

  public show(): void {
    if (this.isVisible) return;

    this.createHostElement();
    this.isVisible = true;
  }

  public hide(): void {
    if (!this.isVisible || !this.host) return;

    this.host.remove();
    this.host = null;
    this.shadow = null;
    this.container = null;
    this.isVisible = false;
  }

  public updateProgress(progress: ProgressInfo): void {
    if (!this.shadow) return;

    // Update percentage text
    const percentEl = this.shadow.querySelector('.fp-percentage');
    const miniPercentEl = this.shadow.querySelector('.fp-mini-percent');
    if (percentEl) percentEl.textContent = `${progress.percentage}%`;
    if (miniPercentEl) miniPercentEl.textContent = `${progress.percentage}%`;

    // Update progress ring
    const circumference = 2 * Math.PI * 16;
    const offset = circumference - (progress.percentage / 100) * circumference;
    const ringProgress = this.shadow.querySelector('.fp-ring-progress') as SVGCircleElement;
    const miniRingProgress = this.shadow.querySelector('.fp-mini-ring-progress') as SVGCircleElement;
    if (ringProgress) ringProgress.style.strokeDashoffset = String(offset);
    if (miniRingProgress) {
      const miniCircumference = 2 * Math.PI * 10;
      const miniOffset = miniCircumference - (progress.percentage / 100) * miniCircumference;
      miniRingProgress.style.strokeDashoffset = String(miniOffset);
    }

    // Update counts
    const currentEl = this.shadow.querySelector('.fp-current');
    const totalEl = this.shadow.querySelector('.fp-total');
    const successEl = this.shadow.querySelector('.fp-success');
    const failedEl = this.shadow.querySelector('.fp-failed');

    if (currentEl) currentEl.textContent = String(progress.current);
    if (totalEl) totalEl.textContent = String(progress.total);
    if (successEl) successEl.textContent = `${progress.successCount} done`;
    if (failedEl) failedEl.textContent = `${progress.failureCount} failed`;

    // Update time stats and store for live timer
    if (progress.startedAt) {
      this.lastStartedAt = progress.startedAt;
      this.lastTotalPausedMs = progress.totalPausedMs || 0;
      this.lastProcessedCount = progress.successCount + progress.failureCount;
    }
    const totalTimeEl = this.shadow.querySelector('.fp-total-time');
    const avgTimeEl = this.shadow.querySelector('.fp-avg-time');
    if (totalTimeEl && progress.totalElapsedMs !== undefined) {
      totalTimeEl.textContent = formatDuration(Math.max(0, progress.totalElapsedMs));
    }
    if (avgTimeEl && progress.avgTimePerKeywordMs !== undefined) {
      avgTimeEl.textContent = formatDuration(progress.avgTimePerKeywordMs);
    }
  }

  public setStatus(status: CollectionStatus): void {
    if (!this.shadow) return;

    const statusDot = this.shadow.querySelector('.fp-status-dot');
    const statusText = this.shadow.querySelector('.fp-status-text');

    if (statusDot) {
      statusDot.className = 'fp-status-dot';
      statusDot.classList.add(status);
    }

    if (statusText) {
      const statusLabels: Record<CollectionStatus, string> = {
        idle: 'Idle',
        running: 'Running',
        paused: 'Paused',
        completed: 'Completed',
        error: 'Error',
        stopped: 'Stopped',
        cooldown: 'Cooldown',
      };
      statusText.textContent = statusLabels[status] || status;
    }

    // Control live timer based on status
    if (status === 'running') {
      this.startLiveTimer();
    } else {
      this.stopLiveTimer();
    }
  }

  public updateUsage(data: ClaudeUsageData): void {
    if (!this.shadow) return;

    const updateBar = (selector: string, percentSelector: string, percent: number) => {
      const fill = this.shadow!.querySelector(selector) as HTMLElement;
      if (fill) {
        fill.style.width = `${Math.max(1, percent)}%`;
        fill.className = 'fp-usage-fill';
        if (percent >= 80) fill.classList.add('red');
        else if (percent >= 50) fill.classList.add('yellow');
        else fill.classList.add('green');
      }
      const text = this.shadow!.querySelector(percentSelector);
      if (text) text.textContent = `${percent}%`;
    };

    updateBar('.fp-usage-session-fill', '.fp-usage-session-text', data.sessionUsage.percentUsed);

    const weeklyData = data.weeklyLimits.find(
      (l) => l.label.toLowerCase().includes('all model')
    ) || data.weeklyLimits[0];
    if (weeklyData) {
      updateBar('.fp-usage-weekly-fill', '.fp-usage-weekly-text', weeklyData.percentUsed);
    }
  }

  public updateCooldownText(text: string): void {
    if (!this.shadow) return;
    const el = this.shadow.querySelector('.fp-cooldown-text') as HTMLElement;
    if (el) {
      el.textContent = text;
      el.style.display = text ? 'block' : 'none';
    }
  }

  public clearCooldown(): void {
    if (!this.shadow) return;
    const el = this.shadow.querySelector('.fp-cooldown-text') as HTMLElement;
    if (el) {
      el.textContent = '';
      el.style.display = 'none';
    }
  }

  public destroy(): void {
    this.stopLiveTimer();
    this.hide();
    document.removeEventListener('mousemove', this.boundMouseMove);
    document.removeEventListener('mouseup', this.boundMouseUp);
  }

  private startLiveTimer(): void {
    this.stopLiveTimer();
    this.timeTickInterval = setInterval(() => {
      if (!this.shadow || !this.lastStartedAt) return;
      const elapsed = (Date.now() - this.lastStartedAt) - this.lastTotalPausedMs;
      const totalTimeEl = this.shadow.querySelector('.fp-total-time');
      const avgTimeEl = this.shadow.querySelector('.fp-avg-time');
      if (totalTimeEl) totalTimeEl.textContent = formatDuration(Math.max(0, elapsed));
      if (avgTimeEl && this.lastProcessedCount > 0) {
        avgTimeEl.textContent = formatDuration(Math.round(elapsed / this.lastProcessedCount));
      }
    }, 1000);
  }

  private stopLiveTimer(): void {
    if (this.timeTickInterval) {
      clearInterval(this.timeTickInterval);
      this.timeTickInterval = null;
    }
  }

  private createHostElement(): void {
    this.host = document.createElement('div');
    this.host.id = 'ai-scraper-floating-progress';
    this.host.style.cssText = `
      position: fixed;
      z-index: 2147483647;
      pointer-events: none;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
    `;
    document.body.appendChild(this.host);
    this.attachShadowDOM();
  }

  private attachShadowDOM(): void {
    if (!this.host) return;

    this.shadow = this.host.attachShadow({ mode: 'closed' });
    this.shadow.innerHTML = `
      <style>${this.getStyles()}</style>
      ${this.render()}
    `;

    this.container = this.shadow.querySelector('.floating-progress');
    if (this.container) {
      this.container.style.pointerEvents = 'auto';
      this.updatePosition();
      if (this.isMinimized) {
        this.container.classList.add('minimized');
      }
    }

    this.bindEvents();
  }

  private render(): string {
    return `
      <div class="floating-progress" role="status" aria-live="polite">
        <div class="fp-header" data-drag-handle>
          <div class="fp-title-row">
            <svg class="fp-logo" viewBox="0 0 20 20" fill="none">
              <rect x="2" y="2" width="16" height="16" rx="4" stroke="currentColor" stroke-width="1.5"/>
              <path d="M7 10h6M10 7v6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
            </svg>
            <span class="fp-title">AI Scraper</span>
          </div>
          <div class="fp-controls">
            <button class="fp-btn fp-minimize" aria-label="Minimize" title="Minimize">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                <line x1="5" y1="12" x2="19" y2="12"/>
              </svg>
            </button>
          </div>
        </div>
        <div class="fp-body">
          <div class="fp-top-section">
            <div class="fp-progress-ring">
              <svg class="fp-ring" viewBox="0 0 36 36">
                <circle class="fp-ring-bg" cx="18" cy="18" r="16"/>
                <circle class="fp-ring-progress" cx="18" cy="18" r="16"/>
              </svg>
              <span class="fp-percentage">0%</span>
            </div>
            <div class="fp-info">
              <div class="fp-stat-main"><span class="fp-current">0</span><span class="fp-stat-divider">/</span><span class="fp-total">0</span></div>
              <div class="fp-status-row"><span class="fp-status-dot idle"></span><span class="fp-status-text">Idle</span></div>
            </div>
          </div>
          <div class="fp-counts">
            <span class="fp-count-badge success"><span class="fp-count-icon">&#10003;</span> <span class="fp-success">0 done</span></span>
            <span class="fp-count-badge failed"><span class="fp-count-icon">&#10007;</span> <span class="fp-failed">0 failed</span></span>
          </div>
          <div class="fp-time-stats">
            <div class="fp-time-item">
              <span class="fp-time-label">Total</span>
              <span class="fp-time-value fp-total-time">--</span>
            </div>
            <div class="fp-time-item">
              <span class="fp-time-label">Avg/Prompt</span>
              <span class="fp-time-value fp-avg-time">--</span>
            </div>
          </div>
          <div class="fp-divider"></div>
          <div class="fp-usage">
            <div class="fp-usage-item">
              <div class="fp-usage-top"><span class="fp-usage-label">Session</span><span class="fp-usage-percent fp-usage-session-text">--%</span></div>
              <div class="fp-usage-track"><div class="fp-usage-fill fp-usage-session-fill green" style="width:1%"></div></div>
            </div>
            <div class="fp-usage-item">
              <div class="fp-usage-top"><span class="fp-usage-label">Weekly</span><span class="fp-usage-percent fp-usage-weekly-text">--%</span></div>
              <div class="fp-usage-track"><div class="fp-usage-fill fp-usage-weekly-fill green" style="width:1%"></div></div>
            </div>
          </div>
        </div>
        <div class="fp-cooldown-text" style="display:none"></div>
        <div class="fp-minimized-view">
          <svg class="fp-mini-ring" viewBox="0 0 24 24">
            <circle class="fp-mini-ring-bg" cx="12" cy="12" r="10"/>
            <circle class="fp-mini-ring-progress" cx="12" cy="12" r="10"/>
          </svg>
          <span class="fp-mini-percent">0%</span>
        </div>
      </div>
    `;
  }

  private getStyles(): string {
    return `
      :host {
        all: initial !important;
        color-scheme: light !important;
      }

      *, *::before, *::after {
        box-sizing: border-box;
        margin: 0;
        padding: 0;
      }

      .floating-progress {
        position: fixed;
        color-scheme: light;
        font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        line-height: 1.5;
        font-size: 13px;
        background: #ffffff;
        border-radius: 12px;
        border: 1px solid #e2e8f0;
        box-shadow: 0 4px 12px -2px rgba(0, 0, 0, 0.08), 0 1px 3px rgba(0, 0, 0, 0.04);
        overflow: hidden;
        transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
        width: 220px;
        user-select: none;
        color: #0f172a;
      }

      .floating-progress.minimized {
        width: 44px;
        height: 44px;
        border-radius: 50%;
        box-shadow: 0 2px 12px rgba(99, 102, 241, 0.25);
        border: 1px solid rgba(99, 102, 241, 0.2);
      }

      .floating-progress.minimized .fp-body,
      .floating-progress.minimized .fp-header,
      .floating-progress.minimized .fp-cooldown-text {
        display: none;
      }

      .floating-progress.minimized .fp-minimized-view {
        display: flex;
      }

      .floating-progress.dragging {
        cursor: grabbing !important;
        opacity: 0.95;
        transition: none;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
      }

      /* Header */
      .fp-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 8px 12px;
        background: linear-gradient(135deg, #6366f1 0%, #4f46e5 100%);
        cursor: grab;
        color: white;
      }

      .fp-header:active { cursor: grabbing; }

      .fp-title-row {
        display: flex;
        align-items: center;
        gap: 6px;
      }

      .fp-logo {
        width: 14px;
        height: 14px;
        color: rgba(255, 255, 255, 0.85);
      }

      .fp-title {
        font-weight: 600;
        font-size: 11px;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        color: white;
      }

      .fp-controls { display: flex; gap: 4px; }

      .fp-btn {
        width: 20px;
        height: 20px;
        border: none;
        background: rgba(255, 255, 255, 0.2);
        border-radius: 4px;
        color: white;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0;
        transition: background 0.15s ease;
      }

      .fp-btn:hover {
        background: rgba(255, 255, 255, 0.35);
      }
      .fp-btn svg { width: 10px; height: 10px; }

      /* Body */
      .fp-body {
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 10px;
        background: #f8fafc;
      }

      .fp-top-section {
        display: flex;
        align-items: center;
        gap: 12px;
      }

      .fp-progress-ring {
        position: relative;
        width: 50px;
        height: 50px;
        flex-shrink: 0;
      }

      .fp-ring {
        transform: rotate(-90deg);
        width: 50px;
        height: 50px;
      }

      .fp-ring-bg {
        fill: none;
        stroke: #e2e8f0;
        stroke-width: 2.5;
      }

      .fp-ring-progress {
        fill: none;
        stroke: #6366f1;
        stroke-width: 2.5;
        stroke-linecap: round;
        stroke-dasharray: 100.53;
        stroke-dashoffset: 100.53;
        transition: stroke-dashoffset 0.4s ease;
      }

      .fp-percentage {
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        font-size: 13px;
        font-weight: 700;
        color: #0f172a;
      }

      .fp-info {
        display: flex;
        flex-direction: column;
        gap: 4px;
        flex: 1;
        min-width: 0;
      }

      .fp-stat-main {
        font-size: 18px;
        font-weight: 700;
        color: #0f172a;
        letter-spacing: -0.5px;
      }

      .fp-stat-divider {
        color: #94a3b8;
        margin: 0 1px;
        font-weight: 400;
      }

      .fp-status-row {
        display: flex;
        align-items: center;
        gap: 6px;
      }

      .fp-status-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: #64748b;
        flex-shrink: 0;
      }

      .fp-status-dot.running { background: #22c55e; box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.2); animation: fpPulse 2s infinite; }
      .fp-status-dot.paused { background: #f59e0b; box-shadow: 0 0 0 3px rgba(245, 158, 11, 0.2); }
      .fp-status-dot.completed { background: #10b981; box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.2); }
      .fp-status-dot.error { background: #ef4444; box-shadow: 0 0 0 3px rgba(239, 68, 68, 0.2); }
      .fp-status-dot.stopped { background: #64748b; }
      .fp-status-dot.cooldown { background: #3b82f6; box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.2); animation: fpPulse 1.5s infinite; }

      .fp-status-text {
        font-size: 11px;
        font-weight: 500;
        color: #475569;
      }

      .fp-counts {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 6px;
      }

      .fp-count-badge {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 4px;
        font-size: 11px;
        font-weight: 600;
        padding: 6px 8px;
        border-radius: 8px;
      }

      .fp-count-badge.success {
        background: #ecfdf5;
        color: #16a34a;
        border: 1px solid #bbf7d0;
      }

      .fp-count-badge.failed {
        background: #fef2f2;
        color: #dc2626;
        border: 1px solid #fecaca;
      }

      .fp-count-icon {
        font-size: 10px;
        line-height: 1;
      }

      /* Time Stats */
      .fp-time-stats {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 6px;
      }

      .fp-time-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 4px 8px;
        background: #f0f9ff;
        border: 1px solid #bae6fd;
        border-radius: 6px;
      }

      .fp-time-label {
        font-size: 10px;
        font-weight: 600;
        color: #64748b;
        text-transform: uppercase;
      }

      .fp-time-value {
        font-size: 11px;
        font-weight: 700;
        color: #0369a1;
      }

      /* Divider */
      .fp-divider {
        height: 1px;
        background: #e2e8f0;
      }

      /* Usage */
      .fp-usage {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .fp-usage-item {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .fp-usage-top {
        display: flex;
        justify-content: space-between;
        align-items: center;
      }

      .fp-usage-label {
        font-size: 10px;
        font-weight: 600;
        color: #94a3b8;
        text-transform: uppercase;
        letter-spacing: 0.3px;
      }

      .fp-usage-track {
        height: 4px;
        background: #e2e8f0;
        border-radius: 2px;
        overflow: hidden;
      }

      .fp-usage-fill {
        height: 100%;
        border-radius: 2px;
        transition: width 0.4s ease;
        min-width: 1%;
      }

      .fp-usage-fill.green { background: linear-gradient(90deg, #22c55e, #16a34a); }
      .fp-usage-fill.yellow { background: linear-gradient(90deg, #f59e0b, #d97706); }
      .fp-usage-fill.red { background: linear-gradient(90deg, #f43f5e, #dc2626); }

      .fp-usage-percent {
        font-size: 11px;
        font-weight: 700;
        color: #0f172a;
      }

      /* Cooldown */
      .fp-cooldown-text {
        text-align: center;
        font-size: 11px;
        font-weight: 600;
        color: #3b82f6;
        padding: 6px 12px 8px;
        background: #eff6ff;
        border-top: 1px solid #dbeafe;
      }

      /* Minimized */
      .fp-minimized-view {
        display: none;
        width: 44px;
        height: 44px;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        position: relative;
        background: linear-gradient(135deg, #6366f1 0%, #4f46e5 100%);
      }

      .fp-mini-ring {
        width: 36px;
        height: 36px;
        transform: rotate(-90deg);
      }

      .fp-mini-ring-bg {
        fill: none;
        stroke: rgba(255, 255, 255, 0.25);
        stroke-width: 2.5;
      }

      .fp-mini-ring-progress {
        fill: none;
        stroke: white;
        stroke-width: 2.5;
        stroke-linecap: round;
        stroke-dasharray: 62.83;
        stroke-dashoffset: 62.83;
        transition: stroke-dashoffset 0.3s ease;
      }

      .fp-mini-percent {
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        font-size: 10px;
        font-weight: 700;
        color: white;
      }

      @keyframes fpPulse {
        0%, 100% { opacity: 1; }
        50% { opacity: 0.6; }
      }
    `;
  }

  private bindEvents(): void {
    if (!this.shadow) return;

    // Drag handlers
    const header = this.shadow.querySelector('.fp-header');
    header?.addEventListener('mousedown', (e: Event) => {
      const mouseEvent = e as MouseEvent;
      if ((mouseEvent.target as HTMLElement).closest('.fp-controls')) return;

      this.isDragging = true;
      this.dragOffset = {
        x: mouseEvent.clientX - this.position.x,
        y: mouseEvent.clientY - this.position.y,
      };
      this.container?.classList.add('dragging');

      document.addEventListener('mousemove', this.boundMouseMove);
      document.addEventListener('mouseup', this.boundMouseUp);
    });

    // Minimize button
    const minimizeBtn = this.shadow.querySelector('.fp-minimize');
    minimizeBtn?.addEventListener('click', (e: Event) => {
      e.stopPropagation();
      this.toggleMinimize();
    });

    // Click on minimized view to expand
    const minimizedView = this.shadow.querySelector('.fp-minimized-view');
    minimizedView?.addEventListener('click', () => {
      if (this.isMinimized) {
        this.toggleMinimize();
      }
    });

    // Make minimized view draggable too
    minimizedView?.addEventListener('mousedown', (e: Event) => {
      const mouseEvent = e as MouseEvent;
      this.isDragging = true;
      this.dragOffset = {
        x: mouseEvent.clientX - this.position.x,
        y: mouseEvent.clientY - this.position.y,
      };
      this.container?.classList.add('dragging');

      document.addEventListener('mousemove', this.boundMouseMove);
      document.addEventListener('mouseup', this.boundMouseUp);
    });

    // Window resize handler
    window.addEventListener('resize', () => {
      if (this.isVisible) {
        this.constrainPosition();
        this.updatePosition();
      }
    });
  }

  private onMouseMove(e: MouseEvent): void {
    if (!this.isDragging) return;

    this.position = {
      x: e.clientX - this.dragOffset.x,
      y: e.clientY - this.dragOffset.y,
    };
    this.constrainPosition();
    this.updatePosition();
  }

  private onMouseUp(): void {
    if (this.isDragging) {
      this.isDragging = false;
      this.container?.classList.remove('dragging');
      this.saveState();

      document.removeEventListener('mousemove', this.boundMouseMove);
      document.removeEventListener('mouseup', this.boundMouseUp);
    }
  }

  private toggleMinimize(): void {
    this.isMinimized = !this.isMinimized;

    if (this.isMinimized) {
      this.container?.classList.add('minimized');
    } else {
      this.container?.classList.remove('minimized');
    }

    // Re-constrain position after size change
    setTimeout(() => {
      this.constrainPosition();
      this.updatePosition();
      this.saveState();
    }, 250);
  }

  private constrainPosition(): void {
    if (!this.container) return;

    const rect = this.container.getBoundingClientRect();
    const maxX = window.innerWidth - rect.width - 10;
    const maxY = window.innerHeight - rect.height - 10;

    this.position.x = Math.max(10, Math.min(this.position.x, maxX));
    this.position.y = Math.max(10, Math.min(this.position.y, maxY));
  }

  private updatePosition(): void {
    if (!this.container) return;
    this.container.style.left = `${this.position.x}px`;
    this.container.style.top = `${this.position.y}px`;
  }

  private async loadSavedState(): Promise<void> {
    try {
      const result = await chrome.storage.local.get(STORAGE_KEY);
      const state = result[STORAGE_KEY] as FloatingProgressState | undefined;

      if (state) {
        this.position = state.position;
        this.isMinimized = state.isMinimized;
      }
    } catch (error) {
      console.warn('Failed to load floating progress state:', error);
    }
  }

  private async saveState(): Promise<void> {
    try {
      const state: FloatingProgressState = {
        isMinimized: this.isMinimized,
        position: this.position,
      };
      await chrome.storage.local.set({ [STORAGE_KEY]: state });
    } catch (error) {
      console.warn('Failed to save floating progress state:', error);
    }
  }
}
