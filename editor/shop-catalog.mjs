import { defectKinds, dueParts, finishNames, stockUnits } from '../design/stock.mjs';
import { action, area, confirmRemove, el, field, form, grid, integer, list, notice, optional, section } from './shop-controls.mjs';

function profiles(ledger) {
  return [...ledger.profiles.values()].map(row => [row.id, row.name + ' · ' + row.width + '×' + row.thick + ' mm']);
}

function reset(actionToRun) {
  return action('登记新项', actionToRun);
}

const specFields = [
  ['id', '规格编号', ''], ['name', '规格名称', ''],
  ['width', '宽度 mm', 80, 6, 600], ['thick', '厚度 mm', 35, 3, 180], ['rate', '元分/米', 1400, 0, 100000],
];

export function profileEditor(root, ledger, update) {
  let chosen;
  const box = section('材料规格');
  const sheet = el('div');
  const values = el('div');
  function repaint() {
    const rows = [...ledger.profiles.values()].map(row => [
      row.id, row.name, finishNames[row.finish], row.width + ' × ' + row.thick, row.unit, (row.rate / 100).toFixed(2),
      area(action('编辑', () => { chosen = row; repaint(); }), confirmRemove(row.name, () => update('drop-profile', { id: row.id }))),
    ]);
    sheet.replaceChildren(grid(['编号', '规格', '表面', '截面 mm', '单位', '元/米', '操作'], rows));
    const definitions = specFields.map(([key, label, value, min, max]) =>
      min == null ? field(key, label, chosen?.[key] ?? value, { readOnly: key === 'id' && !!chosen }) :
        integer(key, label, chosen?.[key] ?? value, min, max));
    definitions.push(list('finish', '可用表面', chosen?.finish ?? 'clear', Object.entries(finishNames)),
      list('unit', '毛坯单位', chosen?.unit ?? '根', stockUnits.map(unit => [unit, unit])),
      optional('note', '材料备注', chosen?.note));
    const fields = form('材料规格', definitions, data => update('save-profile', data, chosen ? '规格已更新。' : '规格已保存。'),
      '保存材料规格', [reset(() => { chosen = null; repaint(); })]);
    values.replaceChildren(fields.panel);
  }
  box.append(sheet, values);
  root.append(box);
  repaint();
}

export function partsEditor(root, ledger, design, update) {
  let picked = design.parts[0]?.id;
  const box = section('按图纸构件准备毛坯');
  if (!design.parts.length || !ledger.profiles.size) {
    box.append(el('p', !design.parts.length ? '先在图纸中配置构件。' : '先登记可关联的材料规格。'));
    root.append(box);
    return;
  }
  const sheet = el('div');
  const input = el('div');
  const all = dueParts(design, ledger);
  function repaint() {
    const entry = all.find(item => item.part.id === picked);
    const raw = entry.request;
    const first = [...ledger.profiles.values()][0];
    const parent = raw ? ledger.profiles.get(raw.profile) : first;
    const fields = [
      list('id', '图纸构件', picked, all.map(item => [item.part.id, item.part.id + ' · ' + item.part.name])),
      list('profile', '取料规格', parent.id, profiles(ledger)),
      integer('length', '净长度 mm', raw?.length ?? 350, 1, 12000),
      integer('width', '净宽 mm', raw?.width ?? parent.width - 2, 1, parent.width),
      integer('thick', '净厚 mm', raw?.thick ?? parent.thick - 1, 1, parent.thick),
      integer('allowance', '每端余量 mm', raw?.allowance ?? 10, 0, 120),
      integer('copies', '构件份数', raw?.copies ?? 1, 1, 20),
      integer('priority', '排料优先级', raw?.priority ?? 0, 0, 9),
      optional('comment', '加工备注', raw?.comment),
    ];
    const options = raw ? [confirmRemove('该构件的备料单', () => update('drop-part', { id: picked }))] : [];
    const entryForm = form('成品尺寸', fields, data => update('save-part', data, '备料尺寸已保存。'), '保存构件备料', options);
    entryForm.input('id').addEventListener('change', event => {
      picked = event.target.value;
      repaint();
    });
    entryForm.input('profile').addEventListener('change', event => {
      const next = ledger.profiles.get(event.target.value);
      entryForm.input('width').max = next.width;
      entryForm.input('thick').max = next.thick;
    });
    input.replaceChildren(entryForm.panel);
  }
  sheet.append(grid(['构件', '材料规格', '净尺寸 mm', '接合数', '复核事项'], all.map(({part, request, material, warnings, jointCount}) => [
    action(part.id + ' · ' + part.name, () => { picked = part.id; repaint(); }),
    material?.name, request && (request.length + ' × ' + request.width + ' × ' + request.thick), jointCount,
    warnings.length ? warnings.join('；') : '尺寸已核对',
  ])));
  if (ledger.orphan.length) {
    const orphan = ledger.orphan.map(row => [row.id, ledger.profiles.get(row.profile).name,
      confirmRemove(row.id, () => update('drop-part', { id: row.id }))]);
    box.append(el('p', '这些备料记录引用了当前图纸上已不存在的构件，排料时不计入。'), grid(['旧构件', '原规格', '操作'], orphan));
  }
  box.append(sheet, input);
  root.append(box);
  repaint();
}

export function lotEditor(root, ledger, update) {
  let chosen;
  let defects = [];
  const box = section('毛坯批次与缺陷');
  const listBox = el('div');
  const report = el('div');
  const defectsBox = el('div');
  const readout = el('p', null, { role: 'status' });
  const editor = el('div');
  if (!ledger.profiles.size) {
    box.append(el('p', '登记材料规格后，可以为每个批次输入长度与缺陷。'));
    root.append(box);
    return;
  }
  function showDefects() {
    const rows = defects.map((row, index) => [
      row.kind, row.from, row.to, action('删除该处', () => {
        defects.splice(index, 1);
        showDefects();
      }),
    ]);
    report.replaceChildren(grid(['缺陷类型', '起点 mm', '终点 mm', '操作'], rows, '该批次没有登记缺陷。'));
  }
  function open(row = null) {
    chosen = row;
    defects = row?.defects.map(item => ({ ...item })) ?? [];
    notice(readout, '');
    repaint();
  }
  function editDefects(maximum) {
    const data = [list('kind', '缺陷', '死节', defectKinds.map(kind => [kind, kind])),
      integer('from', '缺陷起点 mm', 20, 0, maximum - 1), integer('to', '缺陷终点 mm', 40, 1, maximum)];
    const view = form('新增缺陷', data, cut => {
      if (cut.to <= cut.from) return notice(readout, '缺陷终点需大于起点。', true);
      if (defects.length >= 12) return notice(readout, '当前批次最多登记 12 处缺陷。', true);
      defects = [...defects, cut].sort((a, b) => a.from - b.from);
      showDefects();
      notice(readout, '缺陷已加入草稿，请保存批次。');
    }, '添加缺陷段');
    defectsBox.replaceChildren(view.panel);
  }
  function repaint() {
    const rows = [...ledger.lots.values()].map(row => [
      row.id, ledger.profiles.get(row.profile).name, row.place, row.length, row.defects.length,
      ledger.totals.get(row.id).available + ' / ' + row.quantity, row.offcut ? '余料' : '原坯',
      area(action('编辑', () => open(row)), confirmRemove(row.id, () => update('drop-lot', { id: row.id }))),
    ]);
    listBox.replaceChildren(grid(['批次', '规格', '仓位', '长度 mm', '缺陷数', '可用/登记', '来料', '操作'], rows));
    const entry = form('批次信息', [
      field('id', '批次编号', chosen?.id ?? '', { readOnly: !!chosen }),
      list('profile', '毛坯规格', chosen?.profile, profiles(ledger)),
      integer('length', '单根长 mm', chosen?.length ?? 1200, 80, 12000),
      integer('quantity', '登记总数', chosen?.quantity ?? 1, 1, 100),
      field('place', '仓位', chosen?.place ?? ''),
      field('offcut', '来自余料', chosen?.offcut ?? false, { type: 'checkbox', required: false }),
      optional('note', '批次备注', chosen?.note),
    ], data => update('save-lot', { ...data, defects, source: chosen?.source }, '毛坯批次已保存。'), '保存批次', [reset(() => open())]);
    entry.input('length').addEventListener('change', event => {
      const length = event.target.valueAsNumber;
      if (length >= 80 && length <= 12000) editDefects(length);
    });
    editor.replaceChildren(entry.panel);
    editDefects(chosen?.length ?? 1200);
    showDefects();
  }
  box.append(listBox, editor, defectsBox, readout, report);
  root.append(box);
  repaint();
}
