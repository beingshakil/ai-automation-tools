/**
 * Usage stats component for popup
 * Displays Claude usage bars (session, weekly limits)
 */

import { MessageAction, ClaudeUsageData, UsageLimitItem } from '@/types';

export class UsageStats {
  private sectionEl: HTMLElement;
  private contentEl: HTMLElement;
  private loadingEl: HTMLElement;
  private errorEl: HTMLElement;
  private footerEl: HTMLElement;
  private refreshBtn: HTMLElement;

  constructor() {
    this.sectionEl = document.getElementById('usageSection')!;
    this.contentEl = document.getElementById('usageContent')!;
    this.loadingEl = document.getElementById('usageLoading')!;
    this.errorEl = document.getElementById('usageError')!;
    this.footerEl = document.getElementById('usageLastUpdated')!;
    this.refreshBtn = document.getElementById('refreshUsageBtn')!;

    this.refreshBtn.addEventListener('click', () => this.refresh());
  }

  show(): void {
    this.sectionEl.classList.remove('hidden');
  }

  hide(): void {
    this.sectionEl.classList.add('hidden');
  }

  async refresh(): Promise<void> {
    this.showLoading();

    try {
      const response = await chrome.runtime.sendMessage({
        action: MessageAction.FETCH_USAGE,
      });

      if (response?.error) {
        this.showError(response.error);
        return;
      }

      if (response?.data) {
        this.renderUsageData(response.data as ClaudeUsageData);
      } else {
        this.showError('No usage data received');
      }
    } catch (error) {
      this.showError('Failed to fetch usage data');
    }
  }

  private renderUsageData(data: ClaudeUsageData): void {
    this.loadingEl.classList.add('hidden');
    this.errorEl.classList.add('hidden');
    this.contentEl.innerHTML = '';

    // Only show session + first weekly limit ("All models"), side by side
    const allModels = data.weeklyLimits.find(
      (l) => l.label.toLowerCase().includes('all model')
    ) || data.weeklyLimits[0];

    this.contentEl.appendChild(this.createUsageCard(data.sessionUsage, 'Session'));
    if (allModels) {
      this.contentEl.appendChild(this.createUsageCard(allModels, 'Weekly'));
    }

    // Footer
    this.footerEl.classList.remove('hidden');
    this.footerEl.textContent = `Updated ${this.formatTimeAgo(data.fetchedAt)}`;
    this.refreshBtn.classList.remove('spinning');
  }

  private createUsageCard(item: UsageLimitItem, shortLabel: string): HTMLElement {
    const card = document.createElement('div');
    card.className = 'usage-card';

    const colorClass = this.getColorClass(item.percentUsed);

    card.innerHTML = `
      <div class="usage-card-top">
        <span class="usage-card-label">${shortLabel}</span>
        <span class="usage-card-percent ${colorClass}">${item.percentUsed}%</span>
      </div>
      <div class="usage-bar-track">
        <div class="usage-bar-fill ${colorClass}" style="width:${Math.max(1, item.percentUsed)}%"></div>
      </div>
      ${item.resetInfo ? `<span class="usage-card-reset">${item.resetInfo}</span>` : ''}
    `;

    return card;
  }

  private getColorClass(percent: number): string {
    if (percent >= 80) return 'usage-red';
    if (percent >= 50) return 'usage-yellow';
    return 'usage-green';
  }

  private showLoading(): void {
    this.loadingEl.classList.remove('hidden');
    this.errorEl.classList.add('hidden');
    this.contentEl.innerHTML = '';
    this.footerEl.classList.add('hidden');
    this.refreshBtn.classList.add('spinning');
  }

  private showError(message: string): void {
    this.loadingEl.classList.add('hidden');
    this.errorEl.classList.remove('hidden');
    this.errorEl.textContent = message;
    this.refreshBtn.classList.remove('spinning');
  }

  private formatTimeAgo(timestamp: number): string {
    const seconds = Math.floor((Date.now() - timestamp) / 1000);
    if (seconds < 10) return 'just now';
    if (seconds < 60) return `${seconds}s ago`;
    const minutes = Math.floor(seconds / 60);
    return `${minutes}m ago`;
  }
}
