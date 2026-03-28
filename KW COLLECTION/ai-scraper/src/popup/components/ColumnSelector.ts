/**
 * Column selector component for configuring which columns to use
 * Supports multi-select via checkboxes and per-column fill mode
 */

import { ColumnFillConfig, FillMode } from '@/types';

export interface ColumnConfig {
  headers: string[];
  selectedColumns: number[];
  fillConfigs?: ColumnFillConfig[];
}

export class ColumnSelector {
  private containerEl: HTMLElement;
  private checkboxListEl: HTMLElement;
  private previewEl: HTMLElement;
  private headers: string[] = [];
  private fillConfigs: ColumnFillConfig[] = [];
  private onChangeCallback?: (columnIndices: number[]) => void;
  private onFillChangeCallback?: (fillConfigs: ColumnFillConfig[]) => void;

  constructor() {
    this.containerEl = document.getElementById('columnConfig')!;
    this.checkboxListEl = document.getElementById('columnCheckboxList')!;
    this.previewEl = document.getElementById('columnPreview')!;
  }

  show(headers: string[], selectedColumns: number[] = [0], fillConfigs: ColumnFillConfig[] = []): void {
    this.headers = headers;
    this.fillConfigs = fillConfigs;
    this.renderCheckboxes(headers, selectedColumns, fillConfigs);
    this.containerEl.classList.remove('hidden');
  }

  hide(): void {
    this.containerEl.classList.add('hidden');
  }

  reset(): void {
    this.checkboxListEl.innerHTML = '';
    this.previewEl.textContent = '';
    this.headers = [];
    this.fillConfigs = [];
    this.hide();
  }

  getSelectedColumns(): number[] {
    const checkboxes = this.checkboxListEl.querySelectorAll<HTMLInputElement>('input[type="checkbox"]:checked');
    return Array.from(checkboxes).map(cb => parseInt(cb.value));
  }

  getFillConfigs(): ColumnFillConfig[] {
    return this.fillConfigs;
  }

  onChange(callback: (columnIndices: number[]) => void): void {
    this.onChangeCallback = callback;
  }

  onFillChange(callback: (fillConfigs: ColumnFillConfig[]) => void): void {
    this.onFillChangeCallback = callback;
  }

  private renderCheckboxes(headers: string[], selectedColumns: number[], fillConfigs: ColumnFillConfig[] = []): void {
    const rows = headers
      .map((header, index) => {
        const displayName = header || `Column ${index + 1}`;
        const checked = selectedColumns.includes(index) ? 'checked' : '';
        const isSelected = selectedColumns.includes(index);
        const config = fillConfigs.find(c => c.columnIndex === index);
        const fillMode = config?.fillMode || 'none';
        const groupByIdx = config?.groupByColumnIndex ?? '';

        const groupByOptions = headers
          .map((h, i) => {
            if (i === index) return '';
            const name = h || `Column ${i + 1}`;
            const selected = groupByIdx === i ? 'selected' : '';
            return `<option value="${i}" ${selected}>${name}</option>`;
          })
          .filter(Boolean)
          .join('');

        return `
          <tr class="col-table-row ${isSelected ? 'selected' : ''}" data-col="${index}">
            <td class="col-table-check">
              <input type="checkbox" value="${index}" ${checked}>
            </td>
            <td class="col-table-name" title="${displayName}">${displayName}</td>
            <td class="col-table-fill">
              <select class="fill-mode-select" data-col="${index}" style="visibility: ${isSelected ? 'visible' : 'hidden'}">
                <option value="none" ${fillMode === 'none' ? 'selected' : ''}>No Fill</option>
                <option value="fill-down" ${fillMode === 'fill-down' ? 'selected' : ''}>Fill Down</option>
                <option value="fill-by-group" ${fillMode === 'fill-by-group' ? 'selected' : ''}>Fill by Group</option>
              </select>
            </td>
          </tr>
          <tr class="col-table-group-row" data-col="${index}" style="display: ${isSelected && fillMode === 'fill-by-group' ? 'table-row' : 'none'}">
            <td></td>
            <td colspan="2">
              <div class="group-by-row">
                <span class="group-by-label">Group by:</span>
                <select class="group-by-select" data-col="${index}">
                  ${groupByOptions}
                </select>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    this.checkboxListEl.innerHTML = `
      <table class="col-table">
        <thead>
          <tr>
            <th></th>
            <th>Column</th>
            <th>Empty Cells</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;

    // Add event listeners to checkboxes
    this.checkboxListEl.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach(checkbox => {
      checkbox.addEventListener('change', () => {
        const colIndex = parseInt(checkbox.value);
        const tableRow = this.checkboxListEl.querySelector<HTMLElement>(`.col-table-row[data-col="${colIndex}"]`);
        const fillSelect = this.checkboxListEl.querySelector<HTMLSelectElement>(`.fill-mode-select[data-col="${colIndex}"]`);
        const groupRow = this.checkboxListEl.querySelector<HTMLElement>(`.col-table-group-row[data-col="${colIndex}"]`);

        if (tableRow) {
          tableRow.classList.toggle('selected', checkbox.checked);
        }
        if (fillSelect) {
          fillSelect.style.visibility = checkbox.checked ? 'visible' : 'hidden';
        }
        if (groupRow && !checkbox.checked) {
          groupRow.style.display = 'none';
        }

        // Remove fill config for unchecked columns
        if (!checkbox.checked) {
          this.fillConfigs = this.fillConfigs.filter(c => c.columnIndex !== colIndex);
          if (fillSelect) fillSelect.value = 'none';
        }

        this.handleChange();
      });
    });

    // Add event listeners to fill mode selects
    this.checkboxListEl.querySelectorAll<HTMLSelectElement>('.fill-mode-select').forEach(select => {
      select.addEventListener('change', () => {
        const colIndex = parseInt(select.dataset.col!);
        const fillMode = select.value as FillMode;
        const groupRow = this.checkboxListEl.querySelector<HTMLElement>(`.col-table-group-row[data-col="${colIndex}"]`);
        const groupSelect = this.checkboxListEl.querySelector<HTMLSelectElement>(`.group-by-select[data-col="${colIndex}"]`);

        if (groupRow) {
          groupRow.style.display = fillMode === 'fill-by-group' ? 'table-row' : 'none';
        }

        this.updateFillConfig(colIndex, fillMode, groupSelect ? parseInt(groupSelect.value) : undefined);
      });
    });

    // Add event listeners to group-by selects
    this.checkboxListEl.querySelectorAll<HTMLSelectElement>('.group-by-select').forEach(select => {
      select.addEventListener('change', () => {
        const colIndex = parseInt(select.dataset.col!);
        this.updateFillConfig(colIndex, 'fill-by-group', parseInt(select.value));
      });
    });

    this.updatePreview(selectedColumns);
  }

  private updateFillConfig(columnIndex: number, fillMode: FillMode, groupByColumnIndex?: number): void {
    const existing = this.fillConfigs.findIndex(c => c.columnIndex === columnIndex);
    const config: ColumnFillConfig = { columnIndex, fillMode };
    if (fillMode === 'fill-by-group' && groupByColumnIndex !== undefined) {
      config.groupByColumnIndex = groupByColumnIndex;
    }

    if (fillMode === 'none') {
      if (existing >= 0) this.fillConfigs.splice(existing, 1);
    } else if (existing >= 0) {
      this.fillConfigs[existing] = config;
    } else {
      this.fillConfigs.push(config);
    }

    this.onFillChangeCallback?.(this.fillConfigs);
  }

  private updatePreview(columnIndices: number[]): void {
    if (columnIndices.length === 0) {
      this.previewEl.textContent = 'No columns selected';
      return;
    }

    const names = columnIndices.map(idx => this.headers[idx] || `Column ${idx + 1}`);
    if (names.length <= 3) {
      this.previewEl.textContent = `Using: ${names.join(', ')}`;
    } else {
      this.previewEl.textContent = `Using: ${names.slice(0, 2).join(', ')} +${names.length - 2} more`;
    }
  }

  private handleChange(): void {
    const selectedColumns = this.getSelectedColumns();
    this.updatePreview(selectedColumns);
    this.onChangeCallback?.(selectedColumns);
  }
}
