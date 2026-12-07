import { availableSpans } from '../rules/cuts.mjs';
import { issueOverview } from '../run/stock.mjs';
import { diagramSvg, exportCutInstructions, exportCutsCsv, exportIssueSchedule } from '../packet/shop.mjs';
import { materialLabels } from '../packet/rack-labels.mjs';
import { groupedOffcuts } from '../search/cuts.mjs';
import { action, area, buildSelect, download, el, field, form, grid, integer, list, localDay, metric,
  optional, section } from './shop-controls.mjs';

export function stockRecords(root, ledger, design, update) {
  const range = section('批次领用与返库');
  if (!ledger.lots.size) {
    range.append(el('p', '先登记可领用的毛坯批次。'));
    root.append(range);
    return;
  }
  const date = field('date', '领料日期', localDay(), { type: 'date' });
  const current = [...ledger.lots.values()];
  function label(row) {
    return row.id + ' · ' + row.place + ' · 可用 ' + ledger.totals.get(row.id).available;
  }
  const listable = current.filter(row => ledger.totals.get(row.id).available > 0);
  const take = listable.length ? form('新领料', [
    list('lot', '领用批次', null, listable.map(row => [row.id, label(row)])),
    field('person', '领用人', '', { limit: 45 }),
    integer('quantity', '领料根数', 1, 1, 100),
    date, optional('receipt', '使用说明', ''),
  ], data => update('issue', data, '领用已登记，排料只考虑剩余库存。'), '登记领用') : null;
  if (take) {
    function limit() { take.input('quantity').max = ledger.totals.get(take.input('lot').value).available; }
    take.input('lot').addEventListener('change', limit);
    limit();
  }
  const active = [...ledger.assigned.values()].filter(row => row.returned < row.quantity);
  const give = active.length ? form('返还整根', [
    list('id', '领用单', null, active.map(row => [row.id, row.id + ' · ' + row.lot + ' · ' + row.person])),
    integer('quantity', '返还整根数', 1, 1, 100),
    optional('receipt', '返库说明', ''),
  ], data => update('return', data, '返还已登记，可用库存已增加。'), '登记返库') : null;
  if (give) {
    function returnLimit() {
      const candidate = ledger.assigned.get(give.input('id').value);
      give.input('quantity').max = candidate.quantity - candidate.returned;
    }
    give.input('id').addEventListener('change', returnLimit);
    returnLimit();
  }
  range.append(take?.panel ?? el('p', '现有批次均已全部领出。'),
    give?.panel ?? el('p', '没有可返还的领用单。'));
  const day = el('input', null, { type: 'date', value: localDay() });
  const labelDay = el('label', '领用日期筛选到');
  labelDay.append(day);
  const detail = el('div');
  function refresh() {
    const rows = issueOverview(ledger, day.value || localDay());
    detail.replaceChildren(grid(['批次', '已经领用', '已经返还', '仍在外', '领用人'], rows.map(row => [
      row.lot, row.total, row.returned, row.held, row.people.join('、'),
    ]), '截至这一天没有领用登记。'));
  }
  day.addEventListener('change', refresh);
  const print = action('下载仓位盘点单', () => {
    const cutoff = day.value || localDay();
    const report = exportIssueSchedule(design, ledger, cutoff, issueOverview(ledger, cutoff));
    download(report, 'joineryplan-inventory.html', 'text/html;charset=utf-8');
  });
  const paperMaterial = buildSelect([['', '全部规格'], ...[...ledger.profiles.values()].map(row => [row.id, row.name])]);
  const paperLabel = el('label', '出仓位签范围');
  paperLabel.append(paperMaterial);
  const printLabels = action('下载毛坯仓位签', () => download(materialLabels(design, ledger, paperMaterial.value),
    'joineryplan-rack-labels.html', 'text/html;charset=utf-8'));
  function paperReady() {
    printLabels.disabled = !current.some(row => !paperMaterial.value || row.profile === paperMaterial.value);
  }
  paperMaterial.addEventListener('change', paperReady);
  paperReady();
  const rows = [...ledger.assigned.values()].sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  range.append(grid(['领用单', '批次', '领取日期', '领用人', '领出根数', '交回根数', '备注'], rows.map(row => [
    row.id, row.lot, row.date, row.person, row.quantity, row.returned, row.receipt,
  ])), area(labelDay, print), detail, area(paperLabel, printLabels));
  root.append(range);
  refresh();
}

function plot(bar) {
  const frame = el('div', null, { class: 'shop-plot' });
  const parser = new DOMParser();
  const svg = parser.parseFromString(diagramSvg(bar), 'text/html').querySelector('svg');
  frame.append(svg);
  return frame;
}

function dropdowns(sheet, changed) {
  const lot = document.createElement('select');
  const label = el('label', '筛选所用批次');
  lot.append(el('option', '全部批次', { value: '' }));
  for (const id of sheet.counts.keys()) lot.append(el('option', id, { value: id }));
  lot.addEventListener('change', () => changed(lot.value));
  label.append(lot);
  return label;
}

function barCard(bar) {
  const items = bar.cuts.map(cut => [
    cut.request.id, cut.copy, cut.request.length, cut.body.join('–'), cut.saw?.join('–') ?? '整段贴端',
  ]);
  const material = el('p', bar.lot.place + ' · 毛坯 ' + bar.lot.length + ' mm · 净构件 ' + bar.totals.measured +
    ' mm · 切割余量与锯缝 ' + (bar.totals.useful - bar.totals.measured + bar.totals.kerf) + ' mm');
  return section(bar.id, material, plot(bar), grid(['构件', '份次', '净长 mm', '毛坯范围 mm', '锯口 mm'], items));
}

function reusedCuts(root, ledger, sheet, update) {
  const grouped = groupedOffcuts(sheet);
  const entry = section('实测余料返存');
  const choices = grouped.flatMap(group => group.pieces.map((row, index) => ({
    ...row, key: group.profile + '/' + index, profile: group.profile,
  })));
  const table = grid(['材料', '原批次', '排料根序', '估计起点 mm', '估计终点 mm', '估计长 mm'], choices.map(row => [
    row.profile, row.lot, row.bar, row.from, row.to, row.length,
  ]), '当前排料没有达到复用长度的余料。');
  entry.append(el('p', '按当前库存估算的毛坯仅作参考。返存时填实际发生的领料单和实测范围。'), table);
  const active = [...ledger.assigned.values()].filter(row => row.returned < row.quantity);
  if (!active.length) entry.append(el('p', '先登记实际领用的母料，再把现场量好的余料加入。'));
  else {
    const descriptions = active.map(row => [row.id, row.id + ' · ' + row.lot + ' · ' + row.person]);
    const measure = form('实测余料记录', [
      list('loan', '已领用母料单', active[0].id, descriptions),
      integer('piece', '领用中的母料份次', 1, 1, active[0].quantity - active[0].returned),
      field('id', '余料编号', '', { limit: 25 }),
      field('place', '入架仓位', '', { limit: 40 }),
      integer('from', '实测起点 mm', 0, 0, 12000), integer('to', '实测终点 mm', 240, 1, 12000),
    ], data => update('restore-offcut', data, '实测余料已登记到仓位。'), '登记余料');
    measure.input('loan').addEventListener('change', event => {
      const parent = ledger.assigned.get(event.target.value);
      const material = ledger.lots.get(parent.lot);
      measure.input('piece').max = parent.quantity - parent.returned;
      measure.input('from').max = material.length - 1;
      measure.input('to').max = material.length;
    });
    entry.append(measure.panel);
  }
  root.append(entry);
}

export function cuttingRoom(root, design, ledger, sheet, update) {
  const edit = ledger.data.settings;
  const choices = [['prefer-short', '优先用掉短段'], ['least-waste', '优先减少不可用尾料']];
  const settings = form('排料条件', [
    integer('kerf', '锯缝 mm', edit.kerf, 1, 20),
    integer('endTrim', '每端修齐 mm', edit.endTrim, 0, 80),
    integer('minOffcut', '余料起收长度 mm', edit.minOffcut, 40, 3000),
    list('fallback', '挑料顺序', edit.fallback, choices),
    field('bins', '优先检查余料架', edit.bins, { type: 'checkbox', required: false }),
  ], data => update('set-settings', data, '条件已更新并重新排料。'), '计算排料');
  const summary = sheet.summary;
  const statuses = area(metric('已排毛坯数', summary.allocated + ' / ' + summary.pieces),
    metric('用料原长', summary.length + ' mm'), metric('可复用长', summary.remnant + ' mm'),
    metric('长料成本', (summary.cost / 100).toFixed(2) + ' 元'));
  const print = action('下载排料和落锯图', () => download(exportCutInstructions(design, ledger, sheet),
    'joineryplan-cut-list.html', 'text/html;charset=utf-8'));
  const csv = action('下载锯口 CSV', () => download(exportCutsCsv(sheet), 'joineryplan-cuts.csv', 'text/csv;charset=utf-8'));
  print.disabled = !summary.pieces;
  csv.disabled = !summary.allocated;
  const shortages = grid(['材料规格', '构件份数', '至少需要 mm', '完好库存 mm', '不足 mm'], sheet.demand.map(row => [
    row.name, row.pieces, row.demand, row.available, row.deficit,
  ]));
  const inspection = [...ledger.lots.values()].map(lot => [lot.id, lot.length, availableSpans(lot, edit)
    .map(span => span.join('–')).join('；') || '无完好段', ledger.totals.get(lot.id).available]);
  const inventory = grid(['现有批次', '根长 mm', '可切段 mm', '可用根数'], inspection);
  const noDimensions = design.parts.filter(part => !ledger.parts.has(part.id));
  const exclude = el('div');
  if (noDimensions.length) {
    const link = el('p', '以下构件没有登记净尺寸，领取前请先补上。');
    const next = action('到构件用料', () => {
      root.closest('dialog').querySelector('[data-shop-room="parts"]').click();
    });
    exclude.append(link, grid(['构件编号', '图纸名称'],
      noDimensions.map(part => [part.id, part.name])), next);
  }
  root.append(section('毛坯排料', settings.panel, statuses, exclude, area(print, csv), shortages, inventory));
  if (sheet.missing.length) {
    const missed = sheet.missing.map(row => [row.request.id, row.request.profile, row.copy, row.reason]);
    root.append(section('缺料与未排完', grid(['构件', '材料', '份次', '原因'], missed)));
  }
  const bars = el('div', null, { class: 'shop-chart-stack' });
  function render(which = '') {
    const chosen = sheet.bars.filter(bar => !which || bar.lot.id === which);
    bars.replaceChildren(...chosen.map(barCard));
  }
  if (sheet.bars.length) root.append(section('落锯位置图', dropdowns(sheet, render), bars));
  else root.append(section('落锯位置图', el('p', '为图纸构件填写尺寸，并登记足量毛坯后可以排料。')));
  render();
  reusedCuts(root, ledger, sheet, update);
}
