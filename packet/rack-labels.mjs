import { availableSpans } from '../rules/cuts.mjs';
import { clean, sheetPage } from './shop.mjs';

function checks(details, labels) {
  return labels.map(([field, name]) => '<dt>' + clean(name) + '</dt><dd>' + clean(details[field]) + '</dd>').join('');
}

const sortBatches = (a, b) => a.place.localeCompare(b.place, 'zh-CN') || a.profile.localeCompare(b.profile) || a.id.localeCompare(b.id);

export function materialLabels(design, stock, show = '') {
  const all = [...stock.lots.values()].filter(row => !show || row.profile === show).sort(sortBatches);
  const intro = '<p>用于识别原料批次与挑料位置。整根量测后再签收。</p>';
  const labels = all.map(item => {
    const spec = stock.profiles.get(item.profile);
    const totals = stock.totals.get(item.id);
    const usable = availableSpans(item, stock.data.settings);
    const parts = {
      section: spec.width + ' × ' + spec.thick + ' mm',
      length: item.length + ' mm',
      origin: item.source ? '领料单 ' + item.source.loan + ' / 第 ' + item.source.piece + ' 根' : item.offcut ? '旧余料架' : '原坯',
      ready: totals.available + ' / ' + totals.all + ' ' + spec.unit,
      sounds: usable.map(pair => pair.join('–')).join('、') || '无完好段',
      note: item.note || '—',
    };
    const names = [
      ['origin', '来料'], ['section', '截面'], ['length', '标称长度'], ['ready', '可用 / 登记'],
      ['sounds', '登记完好段 mm'], ['note', '经手备注'],
    ];
    const defects = item.defects.map(row => clean(row.kind) + ' ' + row.from + '–' + row.to).join('、');
    return '<article class="clip"><h2>' + clean(item.id) + ' · ' + clean(spec.name) + '</h2><p>' +
      clean(item.place) + '</p><dl>' + checks(parts, names) + '</dl><p>已注明缺陷 ' + (defects || '无') +
      '</p><p>现场确认 ____________________</p></article>';
  });
  return sheetPage(design.name + ' · 毛坯仓位签', intro +
    '<style>.clips{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}.clip{border:1px dashed;padding:9px;break-inside:avoid}' +
    'dl{display:grid;grid-template-columns:auto 1fr;gap:4px 8px}dd{margin:0}.clip h2{margin:3px 0 7px}' +
    'p{margin-block:7px}@media screen and (max-width:580px){.clips{grid-template-columns:1fr}}</style>' +
    '<div class="clips">' + labels.join('') + '</div>');
}
