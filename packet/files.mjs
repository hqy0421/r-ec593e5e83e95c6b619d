import { requireDesign } from '../design/model.mjs';
import { actionLabel, applyMove } from '../rules/moves.mjs';

export function writeDesign(design) {
  return JSON.stringify(requireDesign(design), null, 2) + '\n';
}

export function readDesign(raw) {
  return requireDesign(JSON.parse(raw));
}

export function replay(design, actions, start = new Set()) {
  let installed = new Set(start);
  const steps = [];
  for (const [index, action] of actions.entries()) {
    const result = applyMove(design, installed, action);
    if (!result.ok) throw new Error('工序第 ' + (index + 1) + ' 步无法执行（' + action.joint + '）');
    installed = result.installed;
    steps.push({
      joint: action.joint, kind: action.kind, direction: result.direction, installed: [...installed].sort(),
    });
  }
  return { installed, steps };
}

export function instructionPacket(design, assembly) {
  requireDesign(design);
  if (!design.joints.length) throw new Error('请先添加一道接合');
  const up = replay(design, assembly.map(joint => ({ joint, kind: 'insert' })));
  if (up.installed.size !== design.joints.length) throw new Error('安装工序未完成全部接合');
  const down = replay(design, assembly.toReversed().map(joint => ({ joint, kind: 'remove' })), up.installed);
  if (down.installed.size) throw new Error('拆离工序未回到散件');

  const list = steps => steps.map((step, i) => (i + 1) + '. [' + step.joint + '] ' +
    actionLabel(design, step) + '。操作后已接合：' + (step.installed.join('、') || '无') + '。');
  return {
    assembly: up.steps,
    teardown: down.steps,
    text: [
      design.name + ' / 榫接工序', '', '构件',
      ...design.parts.map(p => p.id + '  ' + p.name),
      '', '安装（从散件开始）', ...list(up.steps),
      '', '拆离（从全部装好开始）', ...list(down.steps), '',
    ].join('\n'),
  };
}
