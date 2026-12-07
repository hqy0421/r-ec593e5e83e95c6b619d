import { jointObstacles } from '../rules/moves.mjs';

export function analyze(design, installed = new Set()) {
  const joints = design.joints;
  const bitById = new Map(joints.map(({ id }, i) => [id, 1 << i]));
  const toMask = ids => [...ids].reduce((mask, id) => mask | bitById.get(id), 0);
  const start = toMask(installed);
  const goal = (1 << joints.length) - 1;
  const entries = joints.map((joint, i) => ({
    id: joint.id, bit: 1 << i, requires: toMask(joint.requires), blocks: toMask(joint.blocks),
  }));
  const memo = new Map();

  // Each step adds exactly one joint. Reaching the same installed set removes
  // any distinction between its legal prefixes under the v1 opening rules.
  function visit(mask) {
    if (mask === goal) return { solved: true, steps: [] };
    if (memo.has(mask)) return memo.get(mask);
    let witness = [];
    for (const entry of entries) {
      if (!eligible(mask, entry)) continue;
      const next = visit(mask | entry.bit);
      if (next.solved) {
        const result = { solved: true, steps: [entry.id, ...next.steps] };
        memo.set(mask, result);
        return result;
      }
      const deadEnd = [entry.id, ...next.steps];
      if (deadEnd.length > witness.length) witness = deadEnd;
    }
    const result = { solved: false, steps: witness };
    memo.set(mask, result);
    return result;
  }

  const result = visit(start);
  const candidates = entries.filter(e => eligible(start, e)).map(e => ({
    joint: e.id, canFinish: visit(start | e.bit).solved,
  }));
  const deadEndIds = new Set([...installed, ...result.steps]);
  return {
    solved: result.solved,
    steps: result.steps,
    candidates,
    blockedAtEnd: result.solved ? [] : joints.filter(j => !deadEndIds.has(j.id))
      .map(j => ({ joint: j.id, obstacles: jointObstacles(j, deadEndIds) })),
  };
}

function eligible(mask, entry) {
  return !(mask & entry.bit) && (mask & entry.requires) === entry.requires && !(mask & entry.blocks);
}
