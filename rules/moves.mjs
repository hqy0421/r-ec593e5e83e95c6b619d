import { directions } from '../design/model.mjs';

export function jointObstacles(joint, installedBeforeInsert) {
  return [
    ...joint.requires.filter(id => !installedBeforeInsert.has(id)).map(id => ({ kind: 'missing', id })),
    ...joint.blocks.filter(id => installedBeforeInsert.has(id)).map(id => ({ kind: 'blocked', id })),
  ];
}

export function inspectMove(design, installed, operation) {
  const joint = design.joints.find(j => j.id === operation.joint);
  if (!joint || !['insert', 'remove'].includes(operation.kind)) {
    return { ok: false, obstacles: [{ kind: 'unknown', id: operation.joint }] };
  }
  const removing = operation.kind === 'remove';
  const direction = removing ? directions[joint.direction].opposite : joint.direction;
  if (installed.has(joint.id) !== removing) {
    return { ok: false, direction, obstacles: [{ kind: removing ? 'absent' : 'installed', id: joint.id }] };
  }

  // The opening is the same on both sides of a reversible transition.
  // Model the other joints in place with the moving joint excluded.
  const obstacles = jointObstacles(joint, installed);
  return { ok: obstacles.length === 0, direction, obstacles };
}

export function moveChoices(design, installed) {
  return design.joints.map(({ id }) => {
    const operation = { joint: id, kind: installed.has(id) ? 'remove' : 'insert' };
    return { ...operation, ...inspectMove(design, installed, operation) };
  });
}

export function applyMove(design, installed, operation) {
  const check = inspectMove(design, installed, operation);
  if (!check.ok) return { ...check, installed };
  const next = new Set(installed);
  if (operation.kind === 'insert') next.add(operation.joint);
  else next.delete(operation.joint);
  return { ...check, installed: next };
}

export function actionLabel(design, action) {
  const joint = design.joints.find(j => j.id === action.joint);
  const moving = design.parts.find(p => p.id === joint.moving);
  const fixed = design.parts.find(p => p.id === joint.fixed);
  const verb = action.kind === 'insert' ? '推入' : '拔出';
  return verb + ' ' + joint.name + ' · ' + moving.name + ' ' +
    directions[action.direction].label + ' · 基准 ' + fixed.name;
}

export function obstacleLabel(design, obstacle) {
  const label = design.joints.find(j => j.id === obstacle.id)?.name ?? obstacle.id;
  switch (obstacle.kind) {
    case 'missing': return '等待「' + label + '」到位';
    case 'blocked': return '「' + label + '」占道';
    case 'absent': return '「' + label + '」尚未装上';
    case 'installed': return '「' + label + '」已经装上';
    default: return '接合或操作不存在';
  }
}
