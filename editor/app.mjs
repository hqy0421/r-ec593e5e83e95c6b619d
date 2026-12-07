import { example } from '../design/examples.mjs';
import { limits, requireDesign, validateDesign } from '../design/model.mjs';
import { analyze } from '../search/plan.mjs';
import { begin, report, takeStep, undo } from '../run/rehearsal.mjs';
import { createHandover, inspectHandover, restoreHandover } from '../run/handover.mjs';
import { readHandover, writeHandover } from '../packet/handover.mjs';
import { instructionPacket, readDesign, writeDesign } from '../packet/files.mjs';
import { canvasPoint, drawCanvas } from './canvas.mjs';
import { drawFields, optionList } from './forms.mjs';
import { drawHandover } from './handover.mjs';
import { showShop } from './shop.mjs';
import { drawPlan, drawRun } from './review.mjs';

const $ = id => document.getElementById(id);
const storageKey = 'joineryplan.design.v1';
const canvas = $('canvas');
let startupError = '';
let design = materialIdentity(loadDesign(), 'existing');
function materialIdentity(drawing, previous) {
  if (/^[A-Za-z][A-Za-z0-9_-]{0,47}$/.test(drawing.shopId ?? '')) return drawing;
  return { ...drawing, shopId: previous ?? 'drawing-' + crypto.randomUUID() };
}
let selection = null;
let run = begin();
let plan = analyze(design);
let drag = null;
const handoverForm = { shift: '', note: '' };
// 最近一次打开交班记录的第一处冲突；null 表示没有待展示的冲突。
let handoverIssue = null;

function loadDesign() {
  try {
    const stored = localStorage.getItem(storageKey);
    return stored ? readDesign(stored) : example('stand');
  } catch {
    startupError = '浏览器保存的图纸无法读取，已打开示例。';
    return example('stand');
  }
}

function tell(message, error = false) {
  $('notice').textContent = message;
  $('notice').classList.toggle('error', error);
}

function commit(create, selected = null) {
  try {
    const proposal = requireDesign(create());
    const candidate = materialIdentity(proposal, design.shopId);
    plan = analyze(candidate);
    const hadProgress = run.history.length > 0;
    design = candidate;
    selection = selected;
    run = begin();
    try {
      localStorage.setItem(storageKey, writeDesign(design));
      tell(hadProgress ? '图纸已保存，排练已重开。' : '图纸已保存。');
    } catch {
      tell('当前图纸已更新，浏览器无法保存。可下载保留副本。', true);
    }
    render();
  } catch (error) {
    tell(error.message, true);
  }
}

function renderFields() {
  const choices = [
    ['', '在画布上选择或从列表选择'],
    ...design.parts.map(p => ['part:' + p.id, '构件 · ' + p.name + ' [' + p.id + ']']),
    ...design.joints.map(j => ['joint:' + j.id, '接合 · ' + j.name + ' [' + j.id + ']']),
  ];
  optionList($('inspect'), choices, selection?.id ? selection.kind + ':' + selection.id : '');
  drawFields($('fields'), design, selection, commit);
}

function renderHandover() {
  drawHandover($('handover'), {
    design,
    run,
    form: handoverForm,
    issue: handoverIssue,
    onExport: exportHandoverRecord,
    onOpen: () => $('handover-import').click(),
    onUseEmbedded: useEmbeddedHandover,
  });
}

function renderRun() {
  drawCanvas(canvas, design, selection, run.installed);
  const current = report(design, run);
  drawRun($('run'), design, run, current, action => {
    const next = takeStep(design, run, { joint: action.joint, kind: action.kind });
    if (!next.result.ok) return;
    run = next.run;
    renderRun();
    const changed = [...$('run').querySelectorAll('[data-move]')].find(btn => btn.dataset.move === action.joint);
    if (changed && !changed.disabled) changed.focus();
  });
  const boundary = run.baseLength ?? 0;
  $('undo').disabled = run.history.length <= boundary;
  $('reset').disabled = !run.history.length;
  renderHandover();
}

function render() {
  $('title').textContent = design.name;
  $('summary').textContent = design.parts.length + ' 个构件 · ' + design.joints.length + ' 道接合';
  $('rename').elements.name.value = design.name;
  $('download').disabled = !design.joints.length || !plan.solved;
  $('new-part').disabled = design.parts.length >= limits.parts;
  $('new-joint').disabled = design.parts.length < 2 || design.joints.length >= limits.joints;
  renderFields();
  drawPlan($('plan'), $('plan-badge'), design, plan);
  renderRun();
}

function select(value) {
  selection = value;
  renderFields();
  drawCanvas(canvas, design, selection, run.installed);
}

function download(text, filename, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$('load-example').onclick = () => commit(() => materialIdentity(example($('sample').value), 'sample-' + $('sample').value));
$('new-part').onclick = () => {
  select({ kind: 'part' });
  $('fields').querySelector('input').focus();
};
$('new-joint').onclick = () => {
  select({ kind: 'joint' });
  $('fields').querySelector('input').focus();
};
$('inspect').onchange = event => {
  const [kind, id] = event.target.value.split(':');
  select(id ? { kind, id } : null);
};
$('rename').onsubmit = event => {
  event.preventDefault();
  commit(() => ({ ...design, name: $('rename').elements.name.value.trim() }), selection);
};
$('undo').onclick = () => {
  const previousLength = run.history.length;
  run = undo(run);
  if (run.history.length === previousLength) {
    tell('已到交班点：上一班的动作不在本班撤销范围内。', true);
  } else {
    tell('已撤销本班一步，撤到交班点即停。');
  }
  renderRun();
};
$('reset').onclick = () => {
  run = begin();
  tell('已从散件重开排练。');
  renderRun();
};

function exportHandoverRecord() {
  try {
    const record = createHandover({
      design,
      run,
      shift: handoverForm.shift,
      note: handoverForm.note,
      id: 'ho-' + crypto.randomUUID(),
      at: new Date().toISOString(),
    });
    download(writeHandover(record), 'joineryplan-handover.json', 'application/json');
    handoverIssue = null;
    renderHandover();
    tell('交班记录已下载：含 ' + record.actionCount + ' 个真实动作，下一班打开后恢复到已接合 ' +
      record.checkpoint.length + ' / ' + design.joints.length + ' 的实际在装状态。');
  } catch (error) {
    tell(error.message, true);
  }
}

// 对照当前图纸恢复交班记录。冲突时只记录第一处不符并刷新提示，
// 绝不替换 design/run——眼前的排练必须留住。
function applyHandoverRecord(record) {
  const inspection = inspectHandover(design, record);
  if (!inspection.ok) {
    const conflict = inspection.conflict;
    const embeddedProblems = record.design ? validateDesign(record.design) : ['记录未携带图纸'];
    handoverIssue = {
      ...conflict,
      record,
      embeddedDesign: embeddedProblems.length ? null : record.design,
      canUseEmbedded: embeddedProblems.length === 0,
    };
    tell(conflict.message + ' 当前图纸与眼前排练均已保留。', true);
    renderHandover();
    return false;
  }
  const restored = restoreHandover(design, record);
  run = restored.run;
  handoverIssue = null;
  tell('交班记录已恢复：回放 ' + run.history.length + ' 个真实动作，当前已接合 ' +
    run.installed.size + ' / ' + design.joints.length + '；撤销仅限本班新增步骤，到交班点即停。');
  render();
  return true;
}

async function importHandoverFile(file) {
  if (!file) return;
  try {
    const raw = await file.text();
    const record = readHandover(raw);
    applyHandoverRecord(record);
  } catch (error) {
    handoverIssue = {
      index: -1, step: 0, code: 'unreadable-record', message: error.message,
      record: null, embeddedDesign: null, canUseEmbedded: false,
    };
    tell(error.message + ' 眼前的排练保持不变。', true);
    renderHandover();
  }
}

// 冲突时的补救路径：记录自带一张通过校验的图纸，先按打开图纸的同一提交路径
// 载入它（会持久化并重开排练），再在该图纸上回放同一份动作链。
function useEmbeddedHandover() {
  const record = handoverIssue?.record;
  const embedded = handoverIssue?.embeddedDesign;
  if (!record || !embedded) return;
  commit(() => materialIdentity(embedded, design.shopId), null);
  applyHandoverRecord(record);
}

$('handover-import').onchange = event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (file) importHandoverFile(file);
};

// 自动化检查/控制台可调用的交班钩子，行为与按钮完全一致。
window.JoineryHandover = {
  createRecord: () => createHandover({
    design, run, shift: handoverForm.shift, note: handoverForm.note,
    id: 'ho-' + crypto.randomUUID(), at: new Date().toISOString(),
  }),
  importText: async raw => applyHandoverRecord(readHandover(raw)),
  state: () => ({
    installed: [...run.installed],
    historyLength: run.history.length,
    baseLength: run.baseLength ?? 0,
    handover: run.handover ?? null,
  }),
};

$('open').onclick = () => $('import').click();
$('import').onchange = async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    const raw = await file.text();
    commit(() => materialIdentity(readDesign(raw)));
  } catch {
    tell('无法读取该图纸文件。', true);
  }
};
$('shop').onclick = () => showShop($('shop-desk'), design);
$('save').onclick = () => download(writeDesign(design), 'joineryplan.json', 'application/json');
$('download').onclick = () => {
  try {
    download(instructionPacket(design, plan.steps).text, 'joineryplan-steps.txt', 'text/plain;charset=utf-8');
  } catch (error) {
    tell(error.message, true);
  }
};

canvas.onpointerdown = event => {
  if (!event.isPrimary || event.button !== 0) return;
  const part = event.target.closest('[data-part]');
  if (!part) {
    const joint = event.target.closest('[data-joint]');
    if (joint) select({ kind: 'joint', id: joint.dataset.joint });
    return;
  }
  const active = design.parts.find(p => p.id === part.dataset.part);
  drag = { pointer: event.pointerId, active, start: canvasPoint(canvas, event), moved: false };
  canvas.setPointerCapture(event.pointerId);
};
function preview(event) {
  const point = canvasPoint(canvas, event);
  const { active, start } = drag;
  const x = Math.max(30, Math.min(730, active.x + point.x - start.x));
  const y = Math.max(30, Math.min(470, active.y + point.y - start.y));
  return { ...design, parts: design.parts.map(p => p.id === active.id ? { ...p, x, y } : p) };
}
canvas.onpointermove = event => {
  if (!drag || event.pointerId !== drag.pointer) return;
  const point = canvasPoint(canvas, event);
  drag.moved ||= Math.hypot(point.x - drag.start.x, point.y - drag.start.y) >= 3;
  if (drag.moved) drawCanvas(canvas, preview(event), { kind: 'part', id: drag.active.id }, run.installed);
};
canvas.onpointerup = event => {
  if (!drag || event.pointerId !== drag.pointer) return;
  const picked = { kind: 'part', id: drag.active.id };
  const candidate = drag.moved ? preview(event) : null;
  drag = null;
  if (candidate) commit(() => candidate, picked);
  else select(picked);
};
canvas.onpointercancel = event => {
  if (!drag || event.pointerId !== drag.pointer) return;
  drag = null;
  drawCanvas(canvas, design, selection, run.installed);
};

render();
if (startupError) tell(startupError, true);
