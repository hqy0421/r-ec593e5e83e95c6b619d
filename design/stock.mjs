import { key, records, size, text } from './values.mjs';
import { countHistory } from '../run/count-receipt.mjs';
import { acceptanceOptions, inspectionDefaults, inspectionRows } from '../rules/measurements.mjs';

export const finishNames = { oak: '原木', slate: '石墨', sage: '青灰', clear: '未涂饰' };
export const stockUnits = ['根', '片'];
export const defectKinds = ['端裂', '死节', '变形', '刮伤', '保留'];
const maxRows = { profiles: 24, lots: 36, parts: 24, assignments: 32 };

function index(values, label) {
  const result = new Map();
  for (const value of values) {
    if (result.has(value.id)) throw new Error(label + ' ' + value.id + ' 重复。');
    result.set(value.id, value);
  }
  return result;
}

export function blankShop() {
  return { version: 1, profiles: [], lots: [], parts: [], assignments: [], inspections: [], countReceipts: [], measurementPolicy: inspectionDefaults(), settings: defaultSettings() };
}

function defaultSettings() {
  return { kerf: 3, endTrim: 10, minOffcut: 180, fallback: 'prefer-short', bins: true };
}

export function shopSettings(raw) {
  if (!raw || !['prefer-short', 'least-waste'].includes(raw.fallback) || typeof raw.bins !== 'boolean') {
    throw new Error('选一种排料方法，并确定是否优先复用余料。');
  }
  return {
    kerf: size(raw.kerf, '锯缝宽度', 1, 20),
    endTrim: size(raw.endTrim, '每端修齐余量', 0, 80),
    minOffcut: size(raw.minOffcut, '复用余料起算长度', 40, 3000),
    fallback: raw.fallback,
    bins: raw.bins,
  };
}

function profile(raw) {
  const finish = raw.finish;
  if (!Object.hasOwn(finishNames, finish)) throw new Error('请选择材料表面。');
  if (!stockUnits.includes(raw.unit)) throw new Error('请选择材料库存单位。');
  return {
    id: key(raw.id, '材料编号'),
    name: text(raw.name, '材料名称', 60),
    finish, unit: raw.unit,
    width: size(raw.width, '毛坯宽度', 6, 600),
    thick: size(raw.thick, '毛坯厚度', 3, 180),
    rate: size(raw.rate, '工坊内部成本（分/米）', 0, 100000),
    note: text(raw.note, '材料备注', 80, true),
  };
}

function defect(raw, max) {
  const start = size(raw.from, '缺陷起点', 0, max - 1);
  const end = size(raw.to, '缺陷终点', start + 1, max);
  if (!defectKinds.includes(raw.kind)) throw new Error('请选择标注的毛坯缺陷。');
  return { from: start, to: end, kind: raw.kind };
}

function offcutSource(raw, length) {
  if (raw == null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('余料来源记录无效。');
  const start = size(raw.from, '余料实测起点', 0, 12000);
  const end = size(raw.to, '余料实测终点', start + 1, 12000);
  if (end - start !== length) throw new Error('余料实长与来源记录不符。');
  return {
    loan: key(raw.loan, '领料单号'), piece: size(raw.piece, '母料份次', 1, 100), from: start, to: end,
  };
}

function lot(raw, profiles) {
  const id = key(raw.id, '批次编号');
  if (!profiles.has(raw.profile)) throw new Error('批次 ' + id + ' 关联到不存在的材料规格。');
  const length = size(raw.length, '单根标称长度', 80);
  if (typeof raw.offcut !== 'boolean') throw new Error('请明确这个批次是否来自余料架。');
  const defects = records(raw.defects, 12, '单根缺陷').map(row => defect(row, length)).sort((a, b) => a.from - b.from);
  return {
    id, profile: raw.profile, length, offcut: raw.offcut,
    quantity: size(raw.quantity, '批次数量', 1, 100),
    place: text(raw.place, '仓位', 40),
    defects, source: raw.offcut ? offcutSource(raw.source, length) : null,
    note: text(raw.note, '批次备注', 80, true),
  };
}

function part(raw, profiles) {
  const id = key(raw.id, '构件编号');
  if (!profiles.has(raw.profile)) throw new Error('构件 ' + id + ' 关联到不存在的材料规格。');
  const spec = profiles.get(raw.profile);
  const width = size(raw.width, '成品宽度', 1, spec.width);
  const thick = size(raw.thick, '成品厚度', 1, spec.thick);
  const allowance = size(raw.allowance, '单端加工余量', 0, 120);
  const length = size(raw.length, '成品长度', 1, 12000 - 2 * allowance);
  return {
    id, profile: raw.profile, length, width, thick, allowance,
    copies: size(raw.copies, '所需份数', 1, 20),
    priority: size(raw.priority, '备料优先级', 0, 9),
    comment: text(raw.comment, '加工备注', 90, true),
  };
}

function commitment(raw, lots) {
  if (!lots.has(raw.lot)) throw new Error('领料记录里的批次已不存在。');
  const id = key(raw.id, '领用单号');
  const stamp = text(raw.date, '领用日期', 10);
  const calendar = /^\d{4}-\d{2}-\d{2}$/.test(stamp) && new Date(stamp);
  if (!calendar || !Number.isFinite(+calendar) || calendar.toISOString().slice(0, 10) !== stamp) {
    throw new Error('领用日期需为有效的日历日期。');
  }
  return {
    id, lot: raw.lot, date: stamp,
    quantity: size(raw.quantity, '领料数量', 1, 100),
    returned: size(raw.returned, '已返还整根数', 0, raw.quantity),
    person: text(raw.person, '领料人', 45),
    receipt: text(raw.receipt, '使用或返还说明', 80, true),
  };
}

export function stockLedger(raw, design) {
  if (raw?.version !== 1) throw new Error('备料存档版本须为 1。');
  const profiles = index(records(raw.profiles, maxRows.profiles, '材料规格').map(profile), '材料规格');
  const lots = index(records(raw.lots, maxRows.lots, '材料批次').map(row => lot(row, profiles)), '批次');
  const parts = index(records(raw.parts, maxRows.parts, '备料构件').map(row => part(row, profiles)), '备料构件');
  const assigned = index(records(raw.assignments, maxRows.assignments, '领出登记').map(row => commitment(row, lots)), '领出登记');
  const totals = new Map([...lots].map(([id, row]) => [id, { all: row.quantity, available: row.quantity, out: 0 }]));
  for (const issue of assigned.values()) {
    const quantity = issue.quantity - issue.returned;
    const inventory = totals.get(issue.lot);
    inventory.available -= quantity;
    inventory.out += quantity;
    if (inventory.available < 0) throw new Error('批次 ' + issue.lot + ' 的已领数量超过现有登记。');
  }
  const recovered = new Map();
  for (const lot of lots.values()) {
    if (!lot.source) continue;
    const evidence = lot.source;
    const loan = assigned.get(evidence.loan);
    const parent = loan && lots.get(loan.lot);
    if (!parent || parent.id === lot.id || parent.profile !== lot.profile || evidence.to > parent.length ||
        evidence.piece > loan.quantity - loan.returned) {
      throw new Error('余料 ' + lot.id + ' 的母料或领用份次已无效。');
    }
    if (parent.defects.some(row => evidence.from < row.to && row.from < evidence.to)) {
      throw new Error('余料 ' + lot.id + ' 与母料的缺陷段重叠。');
    }
    const tag = loan.id + '/' + evidence.piece;
    const seen = recovered.get(tag) ?? [];
    if (seen.some(row => evidence.from < row.to && row.from < evidence.to)) {
      throw new Error('同一母料上的实测余料已经部分或全部登记。');
    }
    recovered.set(tag, [...seen, evidence]);
  }
  const identities = new Set(design.parts.map(row => row.id));
  const settings = shopSettings(raw.settings);
  const inspections = inspectionRows(raw.inspections);
  const measurementPolicy = acceptanceOptions(raw.measurementPolicy ?? inspectionDefaults());
  return {
    data: { version: 1, profiles: [...profiles.values()], lots: [...lots.values()], parts: [...parts.values()],
      assignments: [...assigned.values()], inspections, countReceipts: countHistory(raw.countReceipts, lots),
      measurementPolicy, settings },
    profiles, lots, parts, assigned, totals,
    active: [...parts.values()].filter(row => identities.has(row.id)),
    orphan: [...parts.values()].filter(row => !identities.has(row.id)),
  };
}

export function dueParts(design, stockBook) {
  return design.parts.map(partRecord => {
    const request = stockBook.parts.get(partRecord.id);
    const material = request && stockBook.profiles.get(request.profile);
    const warnings = [];
    if (!request) warnings.push('未填写成品尺寸');
    else {
      if (material.finish !== 'clear' && material.finish !== partRecord.finish) warnings.push('材料表面与草图标色不同');
      if (material.width - request.width < 2) warnings.push('宽向找方余量小于 2 mm');
      if (material.thick - request.thick < 1) warnings.push('厚向找方余量小于 1 mm');
    }
    return { part: partRecord, request, material, warnings, jointCount: design.joints.filter(
      row => row.fixed === partRecord.id || row.moving === partRecord.id).length };
  });
}

export function shopSample(design) {
  const raw = blankShop();
  if (!design.parts.length) return raw;
  raw.profiles = [
    { id: 'A', name: '原木方坯', unit: '根', finish: 'oak', thick: 36, width: 80, rate: 1450, note: '用于移动和承托构件' },
    { id: 'B', name: '青板方坯', unit: '根', finish: 'clear', thick: 28, width: 115, rate: 1800, note: '待工坊表面处理' },
  ];
  raw.lots = [
    { id: 'A-1500', profile: 'A', length: 1500, offcut: false, quantity: 6, place: '长料架一层',
      defects: [{ from: 610, to: 670, kind: '死节' }], note: '按已标注模板检查每根板坯' },
    { id: 'A-530', profile: 'A', length: 530, offcut: true, quantity: 3, place: '余料周转柜',
      defects: [], note: '来自前一批样件的整段余料' },
    { id: 'B-2100', profile: 'B', length: 2100, offcut: false, quantity: 8, place: '长料架二层', defects: [], note: '' },
  ];
  raw.parts = design.parts.slice(0, 12).map((row, index) => ({
    id: row.id, profile: row.finish === 'oak' ? 'A' : 'B',
    length: 360 + 72 * (index % 7), width: row.finish === 'oak' ? 65 : 100,
    thick: row.finish === 'oak' ? 32 : 24, allowance: 12, copies: 1,
    priority: design.joints.some(item => item.fixed === row.id) ? 5 : 3, comment: '按构件号复核',
  }));
  return raw;
}
