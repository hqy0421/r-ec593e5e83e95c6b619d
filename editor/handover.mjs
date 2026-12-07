import { handoverSummary } from '../run/handover.mjs';
import { node } from './forms.mjs';

function formatAt(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString('zh-CN', { hour12: false }) : '';
}

function textInput(id, label, value, placeholder, maxLength, onInput) {
  const wrapper = node('label', label);
  const input = node('input', null, { id, name: id, maxlength: String(maxLength), placeholder });
  input.value = value ?? '';
  input.addEventListener('input', () => onInput(input.value));
  wrapper.append(input);
  return wrapper;
}

// 手动排练卡片顶部的交班条：导出记录、打开记录、交班点状态与第一处冲突。
export function drawHandover(root, ctx) {
  const { design, run, form, issue, onExport, onOpen, onUseEmbedded } = ctx;
  root.replaceChildren();

  const box = node('div', null, { class: 'handover-box' });
  box.append(node('p',
    '交班记录携带当前图纸与本班组全部真实动作链；下一班打开后按动作回放，恢复交班时的在装状态，撤销只到交班点。',
    { class: 'handover-hint muted' }));

  const row = node('div', null, { class: 'handover-row' });
  row.append(
    textInput('handover-from', '交班人 / 班次', form.shift, '如：早班 · 老李', 60,
      value => { form.shift = value; }),
    textInput('handover-note', '交接备注', form.note, '如：S 已到位，B 待推入', 200,
      value => { form.note = value; }),
  );
  const actions = node('div', null, { class: 'handover-actions' });
  const exportBtn = node('button', '生成并下载交班记录', {
    type: 'button', id: 'handover-export', class: 'primary',
  });
  exportBtn.addEventListener('click', onExport);
  const openBtn = node('button', '打开交班记录', { type: 'button', id: 'handover-open' });
  openBtn.addEventListener('click', onOpen);
  actions.append(exportBtn, openBtn);
  row.append(actions);
  box.append(row);

  const summary = handoverSummary(run, design);
  const status = node('p', null, { id: 'handover-status', class: 'handover-status', role: 'status' });
  if (summary.boundary > 0) {
    status.textContent = '交班点已锁定前 ' + summary.priorCount + ' 步上一班动作；本班已新增 ' +
      summary.ownCount + ' 步，撤销只能撤回本班操作，到交班点即停。当前已接合 ' +
      summary.installedCount + ' / ' + summary.total + '。';
  } else {
    status.textContent = '当前排练从散件开始（已接合 ' + summary.installedCount + ' / ' + summary.total +
      '）。生成记录会完整保留每一步真实动作，包括“先推入、后拔出”的往返。';
  }
  box.append(status);

  if (run.handover) {
    const meta = run.handover;
    const when = formatAt(meta.at);
    const provenance = node('p', null, { class: 'handover-meta muted' });
    provenance.textContent = '本次恢复的交班点：' + (meta.shift || '未署名班次') +
      (when ? ' · ' + when : '') + ' 移交 ' + meta.actionCount + ' 个动作。' +
      (meta.note ? ' 备注：' + meta.note : '');
    box.append(provenance);
  }

  if (issue) {
    const conflict = node('div', null, { id: 'handover-conflict', class: 'handover-conflict', role: 'alert' });
    conflict.append(node('strong', '记录与当前图纸冲突 · 第一处不符' + (issue.step > 0 ? '（第 ' + issue.step + ' 个动作）' : '')));
    conflict.append(node('p', issue.message));
    conflict.append(node('p', '眼前的排练与当前图纸均未改动；请核对上述接合或动作规则后重新打开记录。', { class: 'muted' }));
    if (issue.canUseEmbedded && typeof onUseEmbedded === 'function') {
      const useEmbedded = node('button', '改用记录内携带的图纸并恢复', {
        type: 'button', id: 'handover-use-embedded',
      });
      useEmbedded.addEventListener('click', onUseEmbedded);
      conflict.append(useEmbedded);
    }
    box.append(conflict);
  }

  root.append(box);
}
