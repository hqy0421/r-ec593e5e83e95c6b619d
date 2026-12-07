import { groupedOffcuts } from '../search/cuts.mjs';

export function clean(text) {
  return String(text ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

export function cells(headers, data) {
  const row = (items, tag) => '<tr>' + items.map(value => '<' + tag + '>' + clean(value) + '</' + tag + '>').join('') + '</tr>';
  return '<table><thead>' + row(headers, 'th') + '</thead><tbody>' + data.map(items => row(items, 'td')).join('') + '</tbody></table>';
}

function money(cents) {
  return (cents / 100).toFixed(2);
}

export function sheetPage(title, content) {
  const styles = [
    'body{margin:12mm;color:#242729;font:10.5pt system-ui,sans-serif}h1{font-size:20pt}h2{font-size:14pt;margin-top:21px}',
    'p{line-height:1.4}table{border-collapse:collapse;width:100%;margin:13px 0}th,td{text-align:left;padding:6px;border:1px solid #787b7b}',
    'th{background:#eee}thead{display:table-header-group}tr,figure{break-inside:avoid}figure{margin-inline:0}',
    'svg{display:block;width:100%}svg text{font-size:10px}.notes{border-bottom:1px solid;padding-bottom:6px}@media print{body{margin:0}}',
  ].join('');
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>' + clean(title) + '</title><style>' +
    styles + '</style><body><h1>' + clean(title) + '</h1>' + content + '</body></html>\n';
}

function csvCell(value) {
  let raw = String(value ?? '');
  if (/^\s*[=+@-]/.test(raw)) raw = "'" + raw;
  return '"' + raw.replaceAll('"', '""') + '"';
}

export function exportCutsCsv(sheet) {
  const rows = [['原料号', '第几根', '构件', '份次', '毛坯起点 mm', '毛坯终点 mm', '锯缝起点 mm', '锯缝终点 mm', '仓位']];
  for (const bar of sheet.bars) for (const cut of bar.cuts) {
    rows.push([bar.lot.id, bar.number, cut.request.id, cut.copy, ...cut.body, cut.saw?.[0], cut.saw?.[1], bar.lot.place]);
  }
  return '\ufeff' + rows.map(line => line.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function plotSegments(bar) {
  const source = [{ from: 0, to: bar.lot.length, name: '本根毛坯', type: 'bar' }];
  for (const defect of bar.lot.defects) source.push({ ...defect, name: defect.kind, type: 'defect' });
  for (const cut of bar.cuts) {
    source.push({ from: cut.body[0], to: cut.body[1], name: cut.request.id + '.' + cut.copy, type: 'piece' });
    if (cut.saw) source.push({ from: cut.saw[0], to: cut.saw[1], name: '锯缝', type: 'saw' });
  }
  for (const rest of bar.leftovers) {
    source.push({ from: rest.from, to: rest.to, name: '余 ' + rest.length, type: rest.reuse ? 'good' : 'short' });
  }
  return source;
}

const tones = { bar: '#eee', defect: '#ba9185', piece: '#aacbb8', saw: '#53362c', good: '#d4be82', short: '#ddd4cc' };

export function diagramSvg(bar) {
  const width = 704;
  const map = offset => 18 + width * offset / bar.lot.length;
  const diagram = plotSegments(bar).map(span => {
    const x = map(span.from), end = map(span.to);
    const nearby = end - x;
    const label = nearby > 45 && span.type !== 'bar' ? '<text text-anchor="middle" x="' + ((x + end) / 2) +
      '" y="35">' + clean(span.name) + '</text>' : '';
    const border = span.type === 'defect' ? ' stroke="#684b45" stroke-dasharray="2 2"' : '';
    return '<rect x="' + x + '" width="' + nearby + '" y="20" height="25" fill="' + tones[span.type] + '"' + border +
      '><title>' + clean(span.name) + ' · ' + span.from + '–' + span.to + ' mm</title></rect>' + label;
  });
  return '<svg viewBox="0 0 740 70" role="img" aria-label="毛坯切口尺寸">' + diagram.join('') +
    '<text x="18" y="61">0</text><text x="722" text-anchor="end" y="61">' + bar.lot.length + ' mm</text></svg>';
}

function barDetail(bar) {
  const listed = bar.cuts.map(cut => [cut.request.id, cut.copy, cut.request.length, cut.request.allowance,
    cut.body.join('–'), cut.saw?.join('–') ?? '贴原端，无需另下锯']);
  const left = bar.leftovers.map(row => [row.from, row.to, row.length, row.reuse ? '可入架' : '过短']);
  const title = '<h3>' + clean(bar.id + ' · ' + bar.lot.place) + '</h3>';
  const graph = '<figure>' + diagramSvg(bar) + '<figcaption>虚线框标注既有缺陷。每根从左端计 mm。</figcaption></figure>';
  return '<section>' + title + graph + cells(['构件', '份次', '净长 mm', '每端余量 mm', '毛坯段 mm', '锯缝 mm'], listed) +
    (left.length ? cells(['剩余起点', '剩余终点', '实长 mm', '判定'], left) : '') + '</section>';
}

export function exportCutInstructions(design, stock, sheet) {
  const settings = stock.data.settings;
  const total = sheet.summary;
  const intro = '<p>当前要求 ' + total.pieces + ' 件，排出 ' + total.allocated + ' 件，锯缝 ' + settings.kerf +
    ' mm，每端修齐 ' + settings.endTrim + ' mm。按仓位实际领料后逐根复核缺陷。</p>';
  const issues = sheet.missing.map(({ request, copy, reason }) => [request.id, copy, request.profile, reason]);
  const specs = sheet.demand.map(row => [row.name, row.pieces, row.demand, row.available, row.deficit]);
  const reserve = groupedOffcuts(sheet).map(row => [row.profile, row.pieces.length, row.useful]);
  return sheetPage(design.name + ' · 毛坯开料单', intro + '<h2>材料需求</h2>' +
    cells(['规格', '份数', '最低需要 mm', '库存完好长度 mm', '长度不足 mm'], specs) +
    (issues.length ? '<h2>尚未排到的构件</h2>' + cells(['构件', '份次', '规格', '阻碍'], issues) : '') +
    '<h2>毛坯落锯图</h2>' + sheet.bars.map(barDetail).join('') + '<h2>可复用余料</h2>' +
    cells(['规格', '段数', '总长 mm'], reserve) + '<p>长料估算成本 ' + money(total.cost) +
    ' 元。盘点时请登记真实余料，签收 ____________________</p>');
}

export function exportIssueSchedule(design, stock, cutoff, rows) {
  const available = [...stock.lots].map(([id, lot]) => {
    const total = stock.totals.get(id);
    return [id, stock.profiles.get(lot.profile).name, lot.length, lot.place, total.all, total.available];
  });
  const counted = rows.map(row => [row.lot, row.total, row.returned, row.held, row.people.join('、')]);
  return sheetPage(design.name + ' · 仓位盘点单', '<p>按领用日期筛选至 ' + clean(cutoff) +
    '。归还数与仓位数采用当前登记。</p><h2>仓位</h2>' + cells(['批次', '规格', '单根 mm', '位置', '登记总量', '当前可用'], available) +
    '<h2>截止日各批次登记</h2>' + cells(['批次', '领出数', '交回数', '外借数', '领用人'], counted) +
    '<p class="notes">经手人 ____________________　　库房 ____________________</p>');
}
