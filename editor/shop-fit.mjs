import { blankLength } from '../rules/cuts.mjs';
import { stockFits } from '../search/fit-stock.mjs';
import { area, buildSelect, el, grid, metric, section } from './shop-controls.mjs';

export function fitDesk(root, stock) {
  const panel = section('单构件挑料核对');
  if (!stock.active.length) {
    panel.append(el('p', '有构件录入净尺寸后才能核对可用料段。'));
    root.append(panel);
    return;
  }
  const lookup = new Map(stock.active.map(row => [row.id, row]));
  const selected = buildSelect(stock.active.map(row => [row.id, row.id + ' · ' + stock.profiles.get(row.profile).name]));
  const label = el('label', '挑料构件');
  label.append(selected);
  const results = el('div');
  const pieces = el('div');
  const actual = el('div');
  function render() {
    const request = lookup.get(selected.value);
    const report = stockFits(stock, request);
    results.replaceChildren(area(metric('所需毛坯', blankLength(request) + ' mm'),
      metric('成品及两端加工余量', request.length + ' + ' + request.allowance + ' × 2 mm'),
      metric('需求份数', request.copies)));
    pieces.replaceChildren(grid(['批次', '仓位', '可用整根', '每根可切至多', '满足该构件的份数', '判断'],
      report.map(row => [row.lot.id, row.lot.place, row.available, row.pieces, row.total, row.status])));
    const candidate = report.flatMap(row => row.spans.map(item => [
      row.lot.id, item.span.join('–'), item.span[1] - item.span[0], item.pieces, item.first?.join('–') ?? '放不下',
    ]));
    actual.replaceChildren(grid(['批次', '完好料段 mm', '段长 mm', '本段可取份数', '首件坐标 mm'], candidate));
  }
  selected.addEventListener('change', render);
  panel.append(area(label), el('p', '用于领料前确认一件的候选。多个构件共用库存时，按完整排料单领料。'),
    results, pieces, el('h4', '各完好料段的切口'), actual);
  root.append(panel);
  render();
}
