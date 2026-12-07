import { actionLabel, obstacleLabel } from '../rules/moves.mjs';
import { node } from './forms.mjs';

function list(tag, rows) {
  const el = node(tag);
  el.append(...rows.map(text => node('li', text)));
  return el;
}

export function drawPlan(root, badge, design, plan) {
  root.replaceChildren();
  const empty = !design.joints.length;
  badge.textContent = empty ? '等待接合' : plan.solved ? '可完成' : '全局锁死';
  badge.classList.toggle('blocked', !empty && !plan.solved);
  if (empty) {
    root.append(node('p', '添加至少一道接合后即可校核。'));
    return;
  }

  const names = new Map(design.joints.map(j => [j.id, j.name]));
  const steps = plan.steps.map(id => {
    const joint = design.joints.find(j => j.id === id);
    return actionLabel(design, { kind: 'insert', direction: joint.direction, joint: id });
  });
  root.append(node('h3', plan.solved ? '从散件出发的安装步骤' : '一条走到锁死的路线'));
  root.append(steps.length ? list('ol', steps) : node('p', '从散件开始便无法推入。'));
  if (plan.blockedAtEnd.length) {
    root.append(node('h3', '锁死位置'));
    root.append(list('ul', plan.blockedAtEnd.map(({ joint, obstacles }) =>
      names.get(joint) + '：' + obstacles.map(o => obstacleLabel(design, o)).join('，'))));
  }
  if (plan.candidates.length) {
    root.append(node('h3', '散件状态的可行起手'));
    root.append(list('ul', plan.candidates.map(choice =>
      names.get(choice.joint) + (choice.canFinish ? '可继续装完' : '会进入死路'))));
  }
}

export function drawRun(root, design, run, report, onStep) {
  const total = design.joints.length;
  const finished = total > 0 && run.installed.size === total;
  const status = !total ? '暂无动作' : finished ? '接合已全数到位' :
    report.continuation.solved ? '从当前位置仍可继续装完' : '从当前位置无法只靠推入装完';
  root.replaceChildren(node('p', '已接合 ' + run.installed.size + ' / ' + total + ' · ' + status));
  const continuation = new Map(report.continuation.candidates.map(c => [c.joint, c.canFinish]));
  for (const action of report.choices) {
    const row = node('div', null, { class: 'move' });
    const btn = node('button', actionLabel(design, action), { type: 'button', 'data-move': action.joint,
      'data-kind': action.kind });
    btn.disabled = !action.ok;
    btn.addEventListener('click', () => onStep(action));
    row.append(btn);
    if (!action.ok) {
      const why = action.obstacles.map(o => obstacleLabel(design, o)).join('，');
      row.append(node('small', why, { class: 'warn' }));
    } else if (action.kind === 'insert' && continuation.get(action.joint) === false) {
      row.append(node('small', '推入后无装完续路', { class: 'warn' }));
    }
    root.append(row);
  }
  if (run.history.length) {
    const boundary = run.baseLength ?? 0;
    const history = node('details');
    history.append(node('summary', '操作记录（' + run.history.length + ' 步' +
      (boundary ? '，交班点前 ' + boundary + ' 步已锁定' : '') + '）'));
    const log = node('ol', null, { class: 'action-log' });
    const separator = atEnd => node('li', atEnd
      ? '—— 交班点：以上为上一班真实动作（仍可查）；本班新操作接在此后，撤销到此为止 ——'
      : '—— 交班点：以上为上一班真实动作（仍可查），以下为本班操作 ——', {
      class: 'handover-separator' + (atEnd ? ' handover-separator-end' : ''),
    });
    run.history.forEach((entry, i) => {
      if (boundary > 0 && i === boundary) log.append(separator(false));
      const attrs = { 'data-log-index': String(i + 1) };
      if (boundary > 0) attrs.class = i < boundary ? 'log-prior' : 'log-own';
      log.append(node('li', actionLabel(design, entry.action), attrs));
    });
    // 交班点上尚无本班动作时，分隔标记落在记录末尾，标明撤销下限。
    if (boundary > 0 && boundary === run.history.length) log.append(separator(true));
    history.append(log);
    root.append(history);
  }
}
