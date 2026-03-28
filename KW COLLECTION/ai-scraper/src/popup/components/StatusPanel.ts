/**
 * Status panel component
 */

import { CollectionStatus } from '@/types';

export class StatusPanel {
  private statusEl: HTMLElement;
  private statusDotEl: HTMLElement;
  private progressTextEl: HTMLElement;
  private statusMessageEl: HTMLElement;

  constructor() {
    this.statusEl = document.getElementById('statusText')!;
    this.statusDotEl = document.getElementById('statusDot')!;
    this.progressTextEl = document.getElementById('progressText')!;
    this.statusMessageEl = document.querySelector('.status-message')!;
  }

  setStatus(status: CollectionStatus | string, message?: string): void {
    const displayText = message || this.getStatusText(status);
    this.statusEl.textContent = displayText;

    // Update status dot class for color
    this.statusDotEl.classList.remove('running', 'completed', 'error');
    this.statusMessageEl.classList.remove('status-idle', 'status-running', 'status-error', 'status-completed');

    if (status === 'running') {
      this.statusDotEl.classList.add('running');
      this.statusMessageEl.classList.add('status-running');
    } else if (status === 'completed') {
      this.statusDotEl.classList.add('completed');
      this.statusMessageEl.classList.add('status-completed');
    } else if (status === 'error') {
      this.statusDotEl.classList.add('error');
      this.statusMessageEl.classList.add('status-error');
    } else if (status === 'cooldown') {
      this.statusDotEl.classList.add('running'); // reuse running dot style (pulsing)
      this.statusMessageEl.classList.add('status-running');
    } else {
      this.statusMessageEl.classList.add('status-idle');
    }
  }

  setProgress(current: number, total: number): void {
    this.progressTextEl.textContent = `${current}/${total}`;
  }

  private getStatusText(status: CollectionStatus | string): string {
    const statusMap: Record<string, string> = {
      idle: 'Click Run to start',
      running: 'Processing...',
      paused: 'Paused',
      completed: 'Completed',
      error: 'Error occurred',
      stopped: 'Stopped',
      cooldown: 'Cooldown - waiting for reset',
    };

    return statusMap[status] || status;
  }
}
