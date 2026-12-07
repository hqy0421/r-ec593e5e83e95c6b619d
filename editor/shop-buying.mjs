import { buildCutSheet } from '../search/cuts.mjs';
import { estimateQuotes, purchaseStartingPoints } from '../search/purchasing.mjs';
import { cells, sheetPage } from '../packet/shop.mjs';
import { action, area, download, el, form, grid, integer, list, metric, notice, section } from './shop-controls.mjs';

function quoteDocument(design, answer) {
  const intro = '<p>原排料可完成 ' + answer.before + ' 件。加入询价料后可排 ' + answer.after + ' / ' + answer.requested +
    ' 件，参考金额 ' + (answer.total / 100).toFixed(2) + ' 元。</p>';
  const rows = answer.delivered.map(row => [row.name, row.length, row.count, row.used, (row.subtotal / 100).toFixed(2)]);
  const unfilled = answer.missing.map(row => [row.request.id, row.copy, row.reason]);
  return sheetPage(design.name + ' · 毛坯询价草稿', intro + '<h2>询价规格</h2>' +
    cells(['材料', '标称长 mm', '询价根数', '模拟用根数', '参考金额 元'], rows) +
    '<h2>仍未覆盖的构件</h2>' + cells(['构件', '份次', '原因'], unfilled) +
    '<p class="notes">到货后按现物重新登记批次、数量和缺陷。</p>');
}

export function purchasingRoom(root, design, stock) {
  const current = buildCutSheet(stock);
  const first = purchaseStartingPoints(stock, current);
  const headline = section('缺料与询价');
  root.append(headline);
  if (!stock.profiles.size) {
    headline.append(el('p', '先为图纸构件选择材料规格。'));
    return;
  }
  if (first.length) {
    const terms = first.map(row => [row.name, row.count, row.longest, row.needed, row.length, row.estimate]);
    headline.append(grid(['材料', '缺件份数', '最长毛坯 mm', '缺件毛坯合计 mm', '候选单根 mm', '起估根数'], terms));
  } else headline.append(el('p', '已登记尺寸的构件当前都能排料，可核对其他备货规格。'));
  const consoleBox = section('比较到货以前的备选数量');
  const message = el('p', null, { role: 'status' });
  const proposed = el('div');
  const report = el('div');
  let answer = null;
  let lines = [];
  const choice = [...stock.profiles.values()].map(row => [row.id, row.name]);
  const guess = first[0];
  const edit = form('询价规格', [
    list('profile', '询价规格', guess?.profile, choice),
    integer('length', '标称长度 mm', guess?.length ?? 1200, 80, 12000),
    integer('quantity', '拟订货根数', guess?.estimate ?? 1, 1, 100),
  ], newLine => {
    const others = lines.filter(row => row.profile !== newLine.profile || row.length !== newLine.length);
    if (others.length >= Math.min(8, 36 - stock.lots.size)) return notice(message, '候选批次已达到可试算数量。', true);
    lines = [...others, newLine];
    recalculate();
  }, '加入询价试算');
  edit.input('profile').addEventListener('change', event => {
    const suggested = first.find(row => row.profile === event.target.value);
    if (!suggested) return;
    edit.input('length').value = suggested.length;
    edit.input('quantity').value = suggested.estimate;
  });
  const file = action('下载询价草稿', () => {
    if (answer) download(quoteDocument(design, answer), 'joineryplan-quote.html', 'text/html;charset=utf-8');
  });
  function recalculate() {
    proposed.replaceChildren(grid(['询价规格', '标称长 mm', '拟订货根数', '操作'], lines.map((row, index) =>
      [stock.profiles.get(row.profile).name, row.length, row.quantity, action('撤去', () => {
        lines = lines.filter((_, seen) => seen !== index);
        recalculate();
      })]), '输入拟采购的规格、长度与数量。'));
    report.replaceChildren();
    try {
      answer = lines.length ? estimateQuotes(design, stock, lines, current) : null;
      if (answer) {
        const metrics = area(metric('原来能排', answer.before), metric('加入后', answer.after + ' / ' + answer.requested),
          metric('估算总价', (answer.total / 100).toFixed(2) + ' 元'));
        const rows = answer.delivered.map(row => [row.name, row.length, row.count, row.used, (row.subtotal / 100).toFixed(2)]);
        report.append(metrics, grid(['规格', '长度 mm', '拟订货', '模拟使用', '金额 元'], rows));
        if (answer.missing.length) report.append(grid(['仍缺构件', '份次', '原因'],
          answer.missing.map(row => [row.request.id, row.copy, row.reason])));
      }
      notice(message, answer ? '模拟以到货全长无缺陷估算。' : '');
    } catch (error) { answer = null; notice(message, error.message, true); }
    file.disabled = !answer;
  }
  consoleBox.append(edit.panel, proposed, message, report, file);
  root.append(consoleBox);
  recalculate();
}
