import { acceptedCounts, compareStock, stockIdentity } from './counts.mjs';
import { text } from '../design/values.mjs';

export function countReceipt(stock, options) {
  if (stockIdentity(stock) !== options.identity) throw new Error('盘点期间批次记录已变化，请重新对照当前仓位。');
  const signer = text(options.operator, '盘点负责人', 45);
  if (!Array.isArray(options.selected) || !options.selected.length) throw new Error('请勾选确认改账的差异。');
  const result = acceptedCounts(stock, options.rows, options.selected);
  const old = stock.data.countReceipts;
  const comparison = compareStock(stock, options.rows);
  const rows = comparison.differences.filter(row => options.selected.includes(row.lot));
  const receipt = { at: new Date().toISOString(), signer, rows };
  return { ...result, countReceipts: [...old.slice(-19), receipt] };
}

export function countHistory(source, lots) {
  const rows = source ?? [];
  if (!Array.isArray(rows) || rows.length > 20 || rows.some(row => !row || typeof row !== 'object')) {
    throw new Error('盘点回执至多保存 20 份。');
  }
  return rows.map(entry => {
    const signer = text(entry.signer, '盘点经手人', 45);
    const stamp = text(entry.at, '盘点时间', 28);
    if (!Number.isFinite(Date.parse(stamp))) throw new Error('盘点签收时间无效。');
    if (!Array.isArray(entry.rows) || entry.rows.length > 36 || !entry.rows.length) throw new Error('盘点回执无有效差异。');
    const lines = entry.rows.map(row => {
      const lot = text(row.lot, '历史批次', 25);
      const observed = row.observed, wanted = row.wanted;
      if (![observed, wanted].every(value => Number.isSafeInteger(value) && value >= 0 && value <= 100)) {
        throw new Error('盘点回执包含无效的根数。');
      }
      const expected = text(row.wantedPlace, '账面仓位', 40);
      const place = text(row.place, '实测仓位', 40);
      return { lot, observed, wanted, wantedPlace: expected, place,
        difference: observed - wanted, moved: expected !== place,
        note: text(row.note, '差异原因', 80), present: lots.has(lot) };
    });
    return { at: stamp, signer, rows: lines };
  });
}
