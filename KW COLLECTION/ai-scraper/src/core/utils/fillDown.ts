/**
 * Fill-down utility for propagating values to empty cells
 */

import { ColumnFillConfig } from '@/types';

export function applyFillDown(
  fullRowData: Record<string, string>[],
  headers: string[],
  fillConfigs: ColumnFillConfig[]
): Record<string, string>[] {
  if (!fillConfigs.length) return fullRowData;

  const result = fullRowData.map(row => ({ ...row }));

  for (const config of fillConfigs) {
    if (config.fillMode === 'none') continue;

    const header = headers[config.columnIndex];
    if (!header) continue;

    if (config.fillMode === 'fill-down') {
      let lastValue = '';
      for (const row of result) {
        const current = (row[header] || '').trim();
        if (current) {
          lastValue = current;
        } else if (lastValue) {
          row[header] = lastValue;
        }
      }
    } else if (config.fillMode === 'fill-by-group') {
      const groupHeader = headers[config.groupByColumnIndex!];
      if (!groupHeader) continue;

      const lastValueByGroup: Record<string, string> = {};
      for (const row of result) {
        const groupKey = (row[groupHeader] || '').trim();
        const current = (row[header] || '').trim();
        if (current) {
          lastValueByGroup[groupKey] = current;
        } else if (groupKey && lastValueByGroup[groupKey]) {
          row[header] = lastValueByGroup[groupKey];
        }
      }
    }
  }

  return result;
}
