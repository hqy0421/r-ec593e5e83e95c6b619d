import { key, records, size, text } from '../design/values.mjs';

function counted(raw) {
  return {
    lot: key(raw.lot, '批次'),
    observed: size(raw.observed, '现场整根数', 0, 100),
    place: text(raw.place, '实际仓位', 40),
    note: text(raw.note, '差异原因', 80, true),
  };
}

export function compareStock(stock, raw) {
  const data = records(raw, 36, '盘点记录').map(counted);
  const rows = new Map();
  const identities = new Map([...stock.lots].map(([id, lot]) => [id, { lot, expected: stock.totals.get(id).available }]));
  for (const count of data) {
    if (rows.has(count.lot)) throw new Error('批次 ' + count.lot + ' 已有实际盘点。');
    const prior = identities.get(count.lot);
    if (!prior) throw new Error('盘点时发现未登记批次 ' + count.lot + '，请先核对标签。');
    const difference = count.observed - prior.expected;
    const moved = count.place !== prior.lot.place;
    rows.set(count.lot, { ...count, wanted: prior.expected, wantedPlace: prior.lot.place, difference, moved,
      checked: difference === 0 && !moved ? '实存一致' : count.note ? '差异已记录' : '差异待说明' });
    identities.delete(count.lot);
  }
  return {
    counted: [...rows.values()],
    uncounted: [...identities].map(([id, { lot, expected }]) => ({ id, place: lot.place, expected })),
    differences: [...rows.values()].filter(row => row.difference !== 0 || row.moved),
  };
}

export function acceptedCounts(stock, rows, selected) {
  const report = compareStock(stock, rows);
  const changes = new Map();
  for (const id of selected) {
    const row = report.differences.find(item => item.lot === id);
    if (!row) throw new Error('确认项必须对应已有差异。');
    if (!row.note) throw new Error('请填写 ' + row.lot + ' 改账原因。');
    const current = stock.lots.get(row.lot);
    const checked = stock.totals.get(row.lot);
    const quantity = row.observed + checked.out;
    if (!quantity) throw new Error(row.lot + ' 已无整根可用。请逐项核实或保留记录后在批次页移除。');
    if (quantity > 100) throw new Error(row.lot + ' 层架盘点上限为 100，超出的根数须核对或单独编号。');
    changes.set(row.lot, { ...current, quantity, place: row.place });
  }
  return { ...stock.data, lots: stock.data.lots.map(lot => changes.get(lot.id) ?? lot) };
}

export function stockIdentity(stock) {
  return JSON.stringify([...stock.lots].map(([id, lot]) => [
    id, lot.place, lot.length, lot.profile, lot.quantity,
    stock.totals.get(id).out, stock.totals.get(id).available,
  ]));
}

export function readCounts(text) {
  return text.split(/\r?\n/).filter(row => row.trim()).map((row, index) => {
    const fields = row.split('\t');
    if (fields.length !== 4 || !/^\d+$/.test(fields[1])) {
      throw new Error('盘点第 ' + (index + 1) + ' 行需要 4 格，依次为批次、实存整数、仓位、差异原因。');
    }
    return { lot: fields[0].trim(), observed: Number(fields[1]), place: fields[2].trim(), note: fields[3].trim() };
  });
}
