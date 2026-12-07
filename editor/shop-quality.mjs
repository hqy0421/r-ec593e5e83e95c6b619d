import { judgeInspection, namedReadings } from '../rules/measurements.mjs';
import { inspectionLog, selectionFor } from '../run/inspection.mjs';
import { qualitySchedule } from '../packet/inspection.mjs';
import { action, area, buildSelect, confirmRemove, download, el, field, form, grid,
  localDay, metric, optional, section } from './shop-controls.mjs';

function decimal(name, caption, value, max, min = 0) {
  return { name, label: caption, value, min, max, step: '.1', type: 'number' };
}

function baseline(row, name) {
  const target = row.request;
  if (name === 'length') return target.length;
  if (name.startsWith('width')) return target.width;
  if (name.startsWith('thick')) return target.thick;
  return Math.round(Math.hypot(target.length, target.width) * 10) / 10;
}

function lastReading(root, item) {
  if (!item.existing) return;
  const old = item.existing;
  const preview = judgeInspection(old);
  const note = '原量具分度 ' + old.policy.division + ' mm · 记录人 ' + old.worker +
    ' · ' + old.date + ' · ' + (old.note || '未写备注');
  const refer = item.stale ? '尺寸或规格已变更，下面的数据属于旧基准。' : note;
  const rows = preview.measurements.map(row => [
    row.name, row.value, row.target, row.delta, row.tolerance, row.result,
  ]);
  root.append(section('当前份次的最近一次量测', el('p', refer), grid(
    ['位置', '读数 mm', '基准 mm', '偏差 mm', '容限 mm', '结论'], rows)));
}

function setPolicy(root, rule, update) {
  const controls = form('尺寸验收条件', [
    decimal('length', '通长允许误差 mm', rule.length, 20),
    decimal('width', '宽向允许误差 mm', rule.width, 12),
    decimal('thick', '厚向允许误差 mm', rule.thick, 8),
    decimal('diagonals', '两条对角允许差 mm', rule.diagonals, 15),
    decimal('division', '量具分度 mm', rule.division, 5, .1),
    field('squared', '量两条对角', rule.squared, { type: 'checkbox', required: false }),
  ], item => update('measurement-policy', item, '测量条件已保存，下次登记将采用新容限。'), '保存量测条件');
  root.append(section('验收口径', controls.panel,
    el('p', '每个尺寸读数按半个最小刻度保留误差行程，两条对角的差值合计两次。改条件会保留旧记录当时的口径。')));
}

export function qualityRoom(root, design, stock, update) {
  const frame = section('开料后构件验收');
  const current = stock.data.measurementPolicy;
  setPolicy(root, current, update);
  root.append(frame);
  const everything = inspectionLog(stock, '');
  if (!everything.ready.length) {
    frame.append(el('p', '先为图纸构件登记成品尺寸，再按份次量测。'));
    return;
  }
  const results = ['全部', '合格', '尺寸超差', '临界复测', '待测量', '尺寸已变更'];
  const filter = buildSelect(results.map(state => [state, state]));
  const filterLabel = el('label', '筛选验收结论');
  filterLabel.append(filter);
  const board = el('div');
  const detail = el('div');
  let selected = selectionFor(everything);
  let view = everything;
  frame.append(area(...results.slice(1).map(state => metric(state, everything.summary.get(state) ?? 0))));
  const exportButton = action('下载复核交接单', () => download(qualitySchedule(design, stock, selected.id),
    'joineryplan-part-inspection.html', 'text/html;charset=utf-8'));
  frame.append(area(filterLabel, exportButton), board, detail);
  function showTable() {
    board.replaceChildren(grid(['构件份次', '规格', '基础尺寸 mm', '最近记录人', '验收结果'], view.ready.map(row => [
      action(row.id, () => { selected = row; showForm(); }),
      row.request.profile, row.request.length + ' × ' + row.request.width + ' × ' + row.request.thick,
      row.existing?.worker, row.result,
    ])));
  }
  function showForm() {
    const row = selected;
    const now = row.existing;
    const old = !row.stale && now?.values;
    const items = namedReadings(current.squared).map(([key, caption, max]) =>
      decimal(key, caption + ' mm', old?.[key] ?? baseline(row, key), max, .1));
    const inputs = [
      field('worker', '测量者', now?.worker ?? '', { limit: 45 }),
      field('date', '测量日期', localDay(), { type: 'date' }),
      ...items,
      optional('note', '检查备注', now?.note ?? ''),
    ];
    const remove = now ? [confirmRemove('该份次量测', () => update('remove-measurement', {
      part: row.request.id, copy: row.copy,
    }))] : [];
    const editor = form('量测 ' + row.id, inputs, fields => {
      const { worker, date, note, ...values } = fields;
      update('record-measurement', { part: row.request.id, copy: row.copy, worker, date, note, values },
        '实际读数已记录，以当前图样尺寸判定。');
    }, '登记量测', remove);
    detail.replaceChildren(section('量测 ' + row.id,
      el('p', '按现场量具填写 ' + items.length + ' 处读数。'), editor.panel));
    lastReading(detail, row);
  }
  filter.addEventListener('change', () => { view = inspectionLog(stock, filter.value); showTable(); });
  if (everything.retired.length) {
    const prior = everything.retired.map(({ id, record }) => [id, record.date, record.worker,
      confirmRemove(id + ' 旧量测', () => update('remove-measurement', { part: record.part, copy: record.copy })),
    ]);
    root.append(section('不在当前备料范围的记录', grid(['构件份次', '记录日', '测量者', '操作'], prior)));
  }
  showTable();
  showForm();
}
