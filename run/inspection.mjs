import { acceptanceOptions, buildInspection, inspectionOverview } from '../rules/measurements.mjs';

export function updateInspections(stock, data, options) {
  const row = stock.parts.get(data.part);
  if (!row || !stock.active.some(item => item.id === row.id)) throw new Error('这份构件用料已不在当前图纸。');
  if (!Number.isInteger(data.copy) || data.copy < 1 || data.copy > row.copies) {
    throw new Error('该构件没有对应份次。');
  }
  const current = stock.data.inspections.filter(item => item.part !== data.part || item.copy !== data.copy);
  return [...current, buildInspection({
    ...data, target: row, policy: acceptanceOptions(options),
  })];
}

export function dropInspection(stock, what) {
  const existing = stock.data.inspections;
  const filtered = existing.filter(row => row.part !== what.part || row.copy !== what.copy);
  if (filtered.length === existing.length) throw new Error('找不到这条量测记录。');
  return filtered;
}

export function inspectionLog(stock, kind) {
  const { ready, retired, summary } = inspectionOverview(stock);
  if (!kind || kind === '全部') return { ready, retired, summary };
  return { ready: ready.filter(row => row.result === kind), retired, summary };
}

export function selectionFor(overview, id) {
  for (const item of overview.ready) {
    if (item.id === id) return item;
  }
  return overview.ready.find(item => item.stale || !item.existing) ?? overview.ready[0];
}
