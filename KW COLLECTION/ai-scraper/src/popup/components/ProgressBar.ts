/**
 * Progress bar component
 */

import { ProgressInfo } from '@/types';

export class ProgressBar {
  private barEl: HTMLElement;
  private percentEl: HTMLElement | null;

  constructor() {
    this.barEl = document.getElementById('progressBar')!;
    this.percentEl = document.getElementById('progressPercent');
  }

  update(progress: ProgressInfo): void {
    this.setPercentage(progress.percentage);
  }

  setPercentage(percentage: number): void {
    const clamped = Math.max(0, Math.min(100, percentage));
    this.barEl.style.width = `${clamped}%`;
    if (this.percentEl) {
      this.percentEl.textContent = `${Math.round(clamped)}%`;
    }
  }

  reset(): void {
    this.setPercentage(0);
  }

  complete(): void {
    this.setPercentage(100);
  }
}
