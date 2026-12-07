import { blankShop, stockLedger } from '../design/stock.mjs';
import { key } from '../design/values.mjs';
import { countReceipt } from './count-receipt.mjs';
import { dropInspection, updateInspections } from './inspection.mjs';

function identifier(db, marker) {
  const keys = new Set(db.assignments.map(row => row.id));
  let next = 1;
  while (keys.has(marker + next)) next++;
  return marker + next;
}

function matching(rows, id, value) {
  if (rows.some(row => row.id === id)) return rows.map(row => row.id === id ? value : row);
  return [...rows, value];
}

function erased(rows, id, label) {
  if (!rows.some(row => row.id === id)) throw new Error(label + '不存在。');
  return rows.filter(row => row.id !== id);
}

function readSaved(store, location, design) {
  const found = store.getItem(location);
  if (!found) return blankShop();
  return stockLedger(JSON.parse(found), design).data;
}

export function stockSession(store, design) {
  const location = 'joineryplan.stock.v1.' + (design.shopId ?? 'existing');
  function load() {
    return stockLedger(readSaved(store, location, design), design);
  }
  function publish(data) {
    const candidate = stockLedger(data, design);
    store.setItem(location, JSON.stringify(candidate.data));
    return candidate;
  }
  function update(operation, payload = {}) {
    const next = editStock(load(), operation, payload, design);
    return publish(next);
  }
  return { load, update, publish };
}

export function editStock(stock, operation, fields, design) {
  const prior = stock.data;
  const next = { ...prior };
  switch (operation) {
  case 'count-discrepancy':
    return countReceipt(stock, fields);
  case 'measurement-policy':
    next.measurementPolicy = fields;
    break;
  case 'record-measurement':
    next.inspections = updateInspections(stock, fields, prior.measurementPolicy);
    break;
  case 'remove-measurement':
    next.inspections = dropInspection(stock, fields);
    break;
  case 'set-settings':
    next.settings = fields;
    break;
  case 'save-profile':
    next.profiles = matching(prior.profiles, fields.id, fields);
    break;
  case 'drop-profile':
    if ([...stock.parts.values(), ...stock.lots.values()].some(row => row.profile === fields.id)) {
      throw new Error('仍有备料构件或批次引用该规格。');
    }
    next.profiles = erased(prior.profiles, fields.id, '材料规格');
    break;
  case 'save-lot': {
    const old = stock.lots.get(fields.id);
    if (old?.source && (!fields.offcut || old.profile !== fields.profile || old.length !== fields.length)) {
      throw new Error('已按实测入架的余料应保留原材和实长，可以调整仓位。');
    }
    const candidate = { ...fields, source: old?.source ?? null };
    next.lots = matching(prior.lots, fields.id, candidate);
    break;
  }
  case 'restore-offcut':
    next.lots = [...prior.lots, receiveCutOffcut(stock, fields)];
    break;
  case 'drop-lot':
    if (prior.assignments.some(row => row.lot === fields.id)) {
      throw new Error('该批次已有领用记录，无法移除。');
    }
    next.lots = erased(prior.lots, fields.id, '材料批次');
    break;
  case 'save-part':
    if (!design.parts.some(row => row.id === fields.id)) throw new Error('构件已从当前图纸移除。');
    next.parts = matching(prior.parts, fields.id, fields);
    break;
  case 'drop-part':
    next.parts = erased(prior.parts, fields.id, '备料构件');
    break;
  case 'issue': {
    const id = identifier(prior, 'L');
    next.assignments = [...prior.assignments, { ...fields, id, returned: 0 }];
    break;
  }
  case 'return': {
    const found = stock.assigned.get(fields.id);
    if (!found) throw new Error('找不到这笔领料登记。');
    const remainder = found.quantity - found.returned;
    if (!Number.isSafeInteger(fields.quantity) || fields.quantity <= 0 || fields.quantity > remainder) {
      throw new Error('返还须填写实际交回仓库的整根数。');
    }
    next.assignments = matching(prior.assignments, fields.id,
      { ...found, returned: found.returned + fields.quantity, receipt: fields.receipt || found.receipt });
    break;
  }
  default:
    throw new Error('未知备料操作。');
  }
  return next;
}

export function receiveCutOffcut(stock, row) {
  const id = key(row.id, '余料编号');
  if (stock.lots.has(id)) throw new Error('该余料编号已登记。');
  const loan = stock.assigned.get(row.loan);
  const old = loan && stock.lots.get(loan.lot);
  if (!old) throw new Error('请从已实际领用的母料单登记。');
  if (!Number.isInteger(row.piece) || row.piece < 1 || row.piece > loan.quantity - loan.returned) {
    throw new Error('这份母料已整根返还，或份次不在领出范围。');
  }
  const { from: start, to: end } = row;
  if (![start, end].every(Number.isInteger) || start < 0 || end > old.length ||
      end - start < stock.data.settings.minOffcut) {
    throw new Error('这段余料达不到入架最小长度。');
  }
  if (old.defects.some(defect => start < defect.to && end > defect.from)) {
    throw new Error('这段余料包含已记录的缺陷，请重新测量。');
  }
  return {
    id, profile: old.profile, length: end - start, offcut: true, quantity: 1,
    place: row.place, defects: [], note: '来自 ' + old.id + ' 样件的现场实测余料',
    source: { loan: loan.id, piece: row.piece, from: start, to: end },
  };
}

export function issueOverview(stock, asOfDay) {
  const parts = new Map();
  for (const row of stock.assigned.values()) {
    if (row.date > asOfDay) continue;
    const unread = parts.get(row.lot) ?? { lot: row.lot, total: 0, returned: 0, people: new Set() };
    unread.total += row.quantity;
    unread.returned += row.returned;
    if (row.quantity > row.returned) unread.people.add(row.person);
    parts.set(row.lot, unread);
  }
  return [...parts.values()].map(row => ({ ...row, held: row.total - row.returned, people: [...row.people].sort() }));
}
