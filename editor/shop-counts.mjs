import { compareStock, readCounts, stockIdentity } from '../run/counts.mjs';
import { cells, clean, sheetPage } from '../packet/shop.mjs';
import { action, area, download, el, field, form, grid, integer, metric, notice,
  optional, section } from './shop-controls.mjs';

function viewRows(rows, selected, changed) {
  return rows.map(row => {
    const check = el('input', null, { type: 'checkbox', 'aria-label': '确认改账 ' + row.lot });
    const difference = row.difference !== 0 || row.moved;
    check.checked = selected.has(row.lot);
    check.disabled = !difference || !row.note;
    check.addEventListener('change', () => changed(row.lot, check.checked));
    return [row.lot, row.wanted, row.observed, row.wantedPlace, row.place, row.checked, row.note, check];
  });
}

function receiptPage(design, record) {
  const summary = '<p>登记日期 ' + clean(record.at) + ' · 经手 ' + clean(record.signer) + '</p>';
  const rows = record.rows.map(row => [row.lot, row.wanted, row.observed, row.wantedPlace,
    row.place, row.difference, row.note]);
  return sheetPage(design.name + ' · 批次差异回执', summary +
    cells(['批次', '账面整根', '实存整根', '原仓位', '现场仓位', '根数差', '原因'], rows));
}

export function countRoom(root, design, stock, publish) {
  if (!stock.lots.size) {
    root.append(section('库房清点', el('p', '至少登记一个批次后可清点仓位。')));
    return;
  }
  const options = [...stock.lots.values()].map(row => [row.id, row.id + ' · ' + row.place]);
  const box = section('库房清点');
  const feedback = el('p', null, { role: 'status' });
  const board = el('div');
  const counts = el('div');
  const picked = new Set();
  let data = [];
  const start = stock.lots.get(options[0][0]);
  const editor = form('单批盘点', [
    { name: 'lot', label: '盘点批次', options },
    integer('observed', '实存整根', stock.totals.get(start.id).available, 0, 100),
    field('place', '实际仓位', start.place),
    optional('note', '差异原因', ''),
  ], row => verify([...data.filter(item => item.lot !== row.lot), row]), '记录本批实存');
  editor.input('lot').addEventListener('change', () => {
    const id = editor.input('lot').value;
    const prior = data.find(row => row.lot === id);
    editor.input('observed').value = prior?.observed ?? stock.totals.get(id).available;
    editor.input('place').value = prior?.place ?? stock.lots.get(id).place;
    editor.input('note').value = prior?.note ?? '';
  });
  const paste = el('textarea', null, { rows: 4, 'aria-label': '盘点批次文本', maxlength: 10000 });
  const pasted = action('核对粘贴内容', () => {
    try { verify(readCounts(paste.value)); }
    catch (error) { notice(feedback, error.message, true); }
  });
  const downloadTemplate = action('下载当前仓位实存底表', () => {
    const rows = [...stock.lots.values()].map(row => [
      row.id, stock.totals.get(row.id).available, row.place, '',
    ].join('\t'));
    download(rows.join('\r\n') + '\r\n', 'joineryplan-stock-count.txt', 'text/plain;charset=utf-8');
  });
  const signer = form('确认盘点差异', [field('operator', '盘点负责人', '', { limit: 45 })], info => {
    const payload = { ...info, rows: data, selected: [...picked], identity: stockIdentity(stock) };
    publish('count-discrepancy', payload, '选中的差异已经改账并写入回执。');
  }, '确认勾选并更新库存');
  function changed(id, on) {
    if (on) picked.add(id);
    else picked.delete(id);
    signer.panel.querySelector('button').disabled = !picked.size;
  }
  function verify(rows) {
    try {
      const report = compareStock(stock, rows);
      data = rows;
      picked.clear();
      scorer(report);
      notice(feedback, '共核了 ' + report.counted.length + ' 个批次，勾选已核实的差异再入账。');
    } catch (error) { notice(feedback, error.message, true); }
  }
  function scorer(report) {
    counts.replaceChildren(area(metric('已核批次', report.counted.length), metric('存在差异', report.differences.length),
      metric('还未盘点', report.uncounted.length)));
    const rows = viewRows(report.counted, picked, changed);
    const pending = report.uncounted.map(row => [row.id, row.place, row.expected]);
    board.replaceChildren(grid(['批次', '账面整根', '实存整根', '账面仓位', '实际仓位', '判定', '差异原因', '确认'], rows),
      grid(['待盘点', '账面仓位', '应存整根'], pending));
    signer.panel.querySelector('button').disabled = !picked.size;
  }
  box.append(editor.panel, area(downloadTemplate), el('p', '可按批次逐行粘贴四列，列之间用制表符分开。'),
    paste, area(pasted), feedback, counts, board, signer.panel);
  scorer(compareStock(stock, data));
  root.append(box);
  const recorded = stock.data.countReceipts.toReversed().map(row => [
    row.at, row.signer, row.rows.map(note => note.lot).join('、'),
    action('下载回执', () => download(receiptPage(design, row), 'joineryplan-stock-count-receipt.html', 'text/html;charset=utf-8')),
  ]);
  root.append(section('近期盘点回执', grid(['日期', '盘点员', '已更新批次', '操作'], recorded)));
}
