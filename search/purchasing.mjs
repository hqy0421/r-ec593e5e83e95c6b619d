import { blankLength } from '../rules/cuts.mjs';
import { stockLedger } from '../design/stock.mjs';
import { buildCutSheet } from './cuts.mjs';

function requestId(stock, index) {
  let id = 'proposal-' + (index + 1);
  while (stock.lots.has(id)) id += 'x';
  return id;
}

export function estimateQuotes(design, stock, proposed, previous = buildCutSheet(stock)) {
  const identified = new Set();
  const candidates = proposed.map((row, index) => {
    if (!stock.profiles.has(row.profile)) throw new Error('采购规格在当前料单中不存在。');
    const key = row.profile + '/' + row.length;
    if (identified.has(key)) throw new Error('同规格同长度请合并为一行。');
    identified.add(key);
    return {
      id: requestId(stock, index), profile: row.profile, length: row.length, quantity: row.quantity,
      offcut: false, place: '询价候选', defects: [], note: '',
    };
  });
  const trial = stockLedger({ ...stock.data, lots: [...stock.data.lots, ...candidates] }, design);
  const after = buildCutSheet(trial);
  const delivered = candidates.map(row => {
    const spec = stock.profiles.get(row.profile);
    return {
      lot: row.id, profile: row.profile, name: spec.name,
      length: row.length, count: row.quantity, used: after.counts.get(row.id) ?? 0,
      subtotal: Math.ceil(spec.rate * row.length / 1000) * row.quantity,
    };
  });
  return {
    before: previous.summary.allocated, after: after.summary.allocated, requested: after.summary.pieces,
    total: delivered.reduce((value, row) => value + row.subtotal, 0),
    delivered, missing: after.missing,
  };
}

export function purchaseStartingPoints(stock, cutSheet) {
  const profile = new Map();
  for (const { request } of cutSheet.missing) {
    const entry = profile.get(request.profile) ?? { profile: request.profile, needed: 0, longest: 0, count: 0 };
    const length = blankLength(request);
    entry.needed += length;
    entry.longest = Math.max(entry.longest, length);
    entry.count++;
    profile.set(request.profile, entry);
  }
  const trim = 2 * stock.data.settings.endTrim;
  const kerf = stock.data.settings.kerf;
  return [...profile.values()].map(row => {
    const commodity = Math.ceil((row.longest + trim + kerf) / 100) * 100;
    const length = Math.min(12000, Math.max(900, commodity));
    const estimate = Math.ceil((row.needed + row.count * kerf) / Math.max(1, length - trim));
    return { ...row, name: stock.profiles.get(row.profile).name, length, estimate };
  }).sort((a, b) => b.needed - a.needed || a.profile.localeCompare(b.profile, 'en'));
}
