import { applyMove, moveChoices } from '../rules/moves.mjs';
import { analyze } from '../search/plan.mjs';

export function begin() {
  return { installed: new Set(), history: [] };
}

export function takeStep(design, run, action) {
  const result = applyMove(design, run.installed, action);
  if (!result.ok) return { run, result };
  const entry = { action: { ...action, direction: result.direction }, before: run.installed };
  return {
    run: { installed: result.installed, history: [...run.history, entry] },
    result,
  };
}

export function undo(run) {
  const last = run.history.at(-1);
  if (!last) return run;
  return { installed: last.before, history: run.history.slice(0, -1) };
}

export function report(design, run) {
  return {
    choices: moveChoices(design, run.installed),
    continuation: analyze(design, run.installed),
  };
}
