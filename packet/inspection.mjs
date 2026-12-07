import { inspectionOverview, judgeInspection } from '../rules/measurements.mjs';
import { clean, cells, sheetPage } from './shop.mjs';

export function qualitySchedule(design, stock, selected) {
  const state = inspectionOverview(stock);
  const rows = state.ready.map(row => [row.request.id, row.copy, row.request.profile,
    row.request.length + ' × ' + row.request.width + ' × ' + row.request.thick,
    row.existing?.worker, row.existing?.date, row.result]);
  const rest = state.retired.map(item => [item.id, item.record.worker, item.record.date]);
  const policy = stock.data.measurementPolicy;
  let content = '<p>当前量具分度 ' + policy.division + ' mm。初测误差带碰到容许边界时先复测。</p>';
  content += '<h2>当前图纸的构件</h2>' +
    cells(['构件', '份次', '材料', '目标尺寸 mm', '测量者', '记录日', '结论'], rows);
  const item = state.ready.find(row => row.id === selected && row.existing);
  if (item) {
    const entry = item.existing;
    const values = judgeInspection(entry).measurements.map(result =>
      [result.name, result.value, result.target, result.delta, result.tolerance, result.result]);
    content += '<h2>' + clean(item.id) + ' 最近一次量测</h2><p>' +
      clean(entry.note) + (item.stale ? ' · 记录来自改版前，请按当前尺寸复测。' : '') + '</p>' +
      cells(['位置', '实测 mm', '基准 mm', '偏差 mm', '容限 mm', '单项结论'], values);
  }
  if (rest.length) content += '<h2>离开当前备料范围的旧记录</h2>' + cells(['构件份次', '量测人', '记录日'], rest);
  content += '<p class="notes">接班验收人 ____________________　　复核日期 ____________________</p>';
  return sheetPage(design.name + ' · 构件复核', content);
}
