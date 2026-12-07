import { applyMove, moveChoices } from '../rules/moves.mjs';
import { analyze } from '../search/plan.mjs';
import { handoverBoundary } from './handover.mjs';

export function begin() {
  return { installed: new Set(), history: [] };
}

export function takeStep(design, run, action) {
  const result = applyMove(design, run.installed, action);
  if (!result.ok) return { run, result };
  const entry = { action: { ...action, direction: result.direction }, before: run.installed };
  return {
    // 展开 run 以保留交班边界 baseLength 与 handover 元数据；
    // installed/history 用本步结果覆盖。
    run: { ...run, installed: result.installed, history: [...run.history, entry] },
    result,
  };
}

export function undo(run) {
  const floor = handoverBoundary(run);
  // 撤到交班点便停：边界之前是上一班的真实动作，本班无权撤销。
  if (run.history.length <= floor) return run;
  const last = run.history.at(-1);
  if (!last) return run;
  return { ...run, installed: last.before, history: run.history.slice(0, -1) };
}

// 语义别名：撤销本班自己的操作。
export const undoOwn = undo;

export function report(design, run) {
  return {
    choices: moveChoices(design, run.installed),
    continuation: analyze(design, run.installed),
  };
}
