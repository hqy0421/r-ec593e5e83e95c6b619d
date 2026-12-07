import { stockLedger, blankShop, shopSample } from '../design/stock.mjs';
import { stockSession } from '../run/stock.mjs';
import { buildCutSheet } from '../search/cuts.mjs';
import { action, area, download, el, notice } from './shop-controls.mjs';
import { lotEditor, partsEditor, profileEditor } from './shop-catalog.mjs';
import { cuttingRoom, stockRecords } from './shop-stock.mjs';

import { countRoom } from './shop-counts.mjs';
import { purchasingRoom } from './shop-buying.mjs';
import { fitDesk } from './shop-fit.mjs';
import { qualityRoom } from './shop-quality.mjs';

const panels = {
  spec: ['材料规格', profileEditor],
  parts: ['构件用料', partsEditor],
  lots: ['毛坯批次', lotEditor],
  take: ['库存出入', stockRecords],
  saw: ['排料与余料', cuttingRoom],
  fit: ['单件挑料', fitDesk],
  quality: ['构件验收', qualityRoom],
  buying: ['毛坯询价', purchasingRoom],
  counts: ['现场盘点', countRoom],
};

export function showShop(dialog, design, store = localStorage) {
  const session = stockSession(store, design);
  let current = 'parts';
  let ledger;
  let invalid = false;
  const message = el('p', null, { role: 'status' });
  try {
    ledger = session.load();
  } catch (error) {
    ledger = stockLedger(blankShop(), design);
    invalid = true;
    notice(message, '备料存档无法读取。请导入有效副本。' + error.message, true);
  }

  const stage = el('div', null, { class: 'shop-stage' });
  const header = el('header');
  header.append(el('h2', '工坊备料 · ' + design.name), action('关闭', () => dialog.close()));
  const tabButtons = new Map();
  const nav = el('nav', null, { 'aria-label': '备料工作台' });
  for (const [key, [label]] of Object.entries(panels)) {
    const item = action(label, () => { current = key; render(); });
    item.dataset.shopRoom = key;
    nav.append(item);
    tabButtons.set(key, item);
  }
  const exportFile = action('下载备料存档', () => {
    download(JSON.stringify(ledger.data, null, 2) + '\n', 'joineryplan-stock.json', 'application/json');
  });
  const imported = el('input', null, { type: 'file', accept: '.json,application/json', hidden: '' });
  imported.addEventListener('change', async () => {
    const selected = imported.files[0];
    imported.value = '';
    if (!selected) return;
    if (selected.size > 300000) return notice(message, '备料存档超过 300 KB。', true);
    try {
      const raw = JSON.parse(await selected.text());
      const draft = stockLedger(raw, design);
      if (draft.orphan.length && !confirm('部分构件不在当前图纸，只导入仍能独立登记的备料数据？')) return;
      const data = draft.orphan.length ? { ...draft.data, parts: draft.active } : draft.data;
      ledger = session.publish(data);
      invalid = false;
      notice(message, '备料存档已校验并导入。');
      render();
    } catch (error) { notice(message, '备料导入失败。' + error.message, true); }
  });
  const importFile = action('打开备料存档', () => imported.click());
  const sample = action('试用合成料单', () => {
    if (ledger.profiles.size && !confirm('合成料单会覆盖该图纸的备料数据，是否继续？')) return;
    try {
      ledger = session.publish(shopSample(design));
      invalid = false;
      render();
      notice(message, '合成料单已载入，可校对元件用量与缺陷。');
    } catch (error) { notice(message, error.message, true); }
  });
  function edit(name, payload, caption = '已保存。') {
    if (invalid) return notice(message, '正在查看空白备料，先导入有效存档或载入示例。', true);
    try {
      ledger = session.update(name, payload);
      render();
      notice(message, caption);
    } catch (error) { notice(message, error.message, true); }
  }

  function render() {
    for (const [key, tab] of tabButtons) tab.setAttribute('aria-pressed', String(key === current));
    stage.replaceChildren();
    if (current === 'fit') return fitDesk(stage, ledger);
    if (current === 'counts') return countRoom(stage, design, ledger, edit);
    if (current === 'buying') return purchasingRoom(stage, design, ledger);
    if (current === 'saw') return cuttingRoom(stage, design, ledger, buildCutSheet(ledger), edit);
    if (current === 'quality') return qualityRoom(stage, design, ledger, edit);
    if (current === 'take') return stockRecords(stage, ledger, design, edit);
    if (current === 'parts') return partsEditor(stage, ledger, design, edit);
    panels[current][1](stage, ledger, edit);
  }

  dialog.replaceChildren(header, nav, area(sample, importFile, exportFile, imported), message, stage);
  render();
  if (!dialog.open) dialog.showModal();
}
