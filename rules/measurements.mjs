import { key, records, size, text } from '../design/values.mjs';

const readings = [
  ['length', '通长', 12000], ['widthA', '端 A 宽', 600], ['widthB', '端 B 宽', 600],
  ['thickA', '端 A 厚', 180], ['thickB', '端 B 厚', 180],
  ['leftDiag', '对角一', 13000], ['rightDiag', '对角二', 13000],
];

function distance(input, name, max, zero = false) {
  if (typeof input !== 'number' || !Number.isFinite(input) || input < (zero ? 0 : .1) || input > max) {
    throw new Error(name + '需填写有效毫米数。');
  }
  return Math.round(input * 10) / 10;
}

function onDay(value) {
  const stamp = text(value, '量测日期', 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(stamp)) throw new Error('量测日期必须有效。');
  const day = new Date(stamp);
  if (!Number.isFinite(+day) || day.toISOString().slice(0, 10) !== stamp) throw new Error('量测日期必须有效。');
  return stamp;
}

export function acceptanceOptions(raw) {
  if (!raw || typeof raw.squared !== 'boolean') throw new Error('请指定是否量测两条对角线。');
  return {
    length: distance(raw.length, '通长允许误差', 20, true),
    width: distance(raw.width, '宽向允许误差', 12, true),
    thick: distance(raw.thick, '厚向允许误差', 8, true),
    diagonals: distance(raw.diagonals, '对角允许差', 15, true),
    division: distance(raw.division, '量具最小刻度', 5),
    squared: raw.squared,
  };
}

export function inspectionDefaults() {
  return { length: 1, width: .6, thick: .5, diagonals: 2, division: .2, squared: true };
}

export function namedReadings(squared) {
  return squared ? readings : readings.slice(0, 5);
}

export function buildInspection(raw) {
  if (!raw || !raw.target || !raw.values) throw new Error('量测记录缺少尺寸基准或读数。');
  const policy = acceptanceOptions(raw.policy);
  const target = {
    id: key(raw.target.id, '构件'), profile: key(raw.target.profile, '材料规格'),
    length: size(raw.target.length, '当时图纸通长'), width: size(raw.target.width, '当时图纸净宽', 1, 600),
    thick: size(raw.target.thick, '当时图纸净厚', 1, 180),
  };
  const values = {};
  for (const [name, caption, limit] of namedReadings(policy.squared)) {
    values[name] = distance(raw.values[name], caption, limit);
  }
  return {
    part: target.id, copy: size(raw.copy, '构件份次', 1, 20),
    worker: text(raw.worker, '量测人', 45), date: onDay(raw.date), target, policy, values,
    note: text(raw.note, '量测备注', 80, true),
  };
}

export function inspectionRows(source) {
  const rows = records(source ?? [], 180, '量测记录').map(buildInspection);
  const identities = new Set();
  for (const row of rows) {
    const id = row.part + '/' + row.copy;
    if (identities.has(id)) throw new Error('量测档案同一构件份次出现重复记录。');
    identities.add(id);
  }
  return rows;
}

function classified(name, value, target, tolerance, error) {
  const measured = Math.abs(value - target);
  let result = '临界复测';
  const unit = 1e-8;
  if (measured + error <= tolerance + unit) result = '合格';
  if (measured - error > tolerance + unit) result = '尺寸超差';
  return { name, value, target, tolerance, error, delta: Math.round((value-target) * 10) / 10, result };
}

export function judgeInspection(raw) {
  const row = buildInspection(raw);
  const { target, policy, values } = row;
  const gauge = policy.division / 2;
  const measurements = [
    classified('通长', values.length, target.length, policy.length, gauge),
    classified('端 A 宽', values.widthA, target.width, policy.width, gauge),
    classified('端 B 宽', values.widthB, target.width, policy.width, gauge),
    classified('端 A 厚', values.thickA, target.thick, policy.thick, gauge),
    classified('端 B 厚', values.thickB, target.thick, policy.thick, gauge),
  ];
  if (policy.squared) {
    measurements.push(classified('两条对角差', Math.abs(values.leftDiag - values.rightDiag),
      0, policy.diagonals, 2 * gauge));
  }
  const outcomes = measurements.map(item => item.result);
  const result = outcomes.includes('尺寸超差') ? '尺寸超差' : outcomes.includes('临界复测') ? '临界复测' : '合格';
  return { measurements, result };
}

export function currentInspection(row, request) {
  return !!request && row.copy <= request.copies && ['id', 'profile', 'length', 'width', 'thick'].every(
    name => request[name] === row.target[name]);
}

export function inspectionOverview(stock) {
  const prior = new Map(stock.data.inspections.map(row => [row.part + '/' + row.copy, row]));
  const ready = [];
  const retired = [];
  for (const request of stock.active) {
    for (let copy = 1; copy <= request.copies; copy++) {
      const id = request.id + '/' + copy;
      const existing = prior.get(id);
      prior.delete(id);
      const matching = existing && currentInspection(existing, request);
      ready.push({ id, request, copy, existing, stale: !!existing && !matching,
        result: matching ? judgeInspection(existing).result : existing ? '尺寸已变更' : '待测量' });
    }
  }
  for (const old of prior.values()) retired.push({ id: old.part + '/' + old.copy, record: old });
  const summary = new Map();
  for (const row of ready) summary.set(row.result, (summary.get(row.result) ?? 0) + 1);
  return { ready, retired, summary };
}
