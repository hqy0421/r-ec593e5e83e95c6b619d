import assert from 'node:assert/strict';
import { test } from 'node:test';
import { example } from '../design/examples.mjs';
import { begin, takeStep, undo } from '../run/rehearsal.mjs';
import {
  createHandover, inspectHandover, restoreHandover, loadHandover,
  firstConflict, ownSteps, handoverBoundary,
} from '../run/handover.mjs';
import { readHandover, writeHandover } from '../packet/handover.mjs';

// 任务中的经典半搭场景：这班先推入挡条 B（挡住 S），随后拔出 B，
// 再推入层板 S。交班时实际在装状态只有 S，但 B 的装/拆往返必须仍可查。
function canonicalShift() {
  const design = example('stand');
  let run = begin();
  for (const action of [
    { joint: 'B', kind: 'insert' },
    { joint: 'B', kind: 'remove' },
    { joint: 'S', kind: 'insert' },
  ]) {
    const next = takeStep(design, run, action);
    assert.equal(next.result.ok, true, 'canonical action should be legal: ' + JSON.stringify(action));
    run = next.run;
  }
  return { design, run };
}

test('handover record captures the real action chain including install-then-remove cycles', () => {
  const { design, run } = canonicalShift();
  const record = createHandover({ design, run, shift: '早班 · 老李', note: 'S 已到位' });

  assert.equal(record.kind, 'joineryplan-handover');
  assert.equal(record.version, 1);
  assert.equal(record.actionCount, 3);
  assert.deepEqual(record.actions, [
    { joint: 'B', kind: 'insert' },
    { joint: 'B', kind: 'remove' },
    { joint: 'S', kind: 'insert' },
  ]);
  assert.deepEqual(record.checkpoint, ['S']);
  assert.equal(record.shift, '早班 · 老李');
  assert.equal(record.note, 'S 已到位');
  // 记录自带一张冻结图纸快照。
  assert.deepEqual(record.design.joints.map(j => j.id), ['B', 'S', 'P']);

  const roundTrip = readHandover(writeHandover(record));
  assert.deepEqual(roundTrip.actions, record.actions);
  assert.deepEqual(roundTrip.design, record.design);
});

test('restoring a handover replays to the actual in-assembly state, never the loose parts', () => {
  const { design, run } = canonicalShift();
  const record = createHandover({ design, run });
  const restored = restoreHandover(design, record);

  assert.equal(restored.ok, true);
  assert.deepEqual([...restored.run.installed].sort(), ['S']);
  assert.equal(restored.run.history.length, 3);
  // 交班边界划在全部记录动作之后。
  assert.equal(restored.run.baseLength, 3);
  assert.equal(handoverBoundary(restored.run), 3);
  assert.deepEqual(ownSteps(restored.run), []);
  assert.equal(restored.run.handover.shift, '');
  assert.equal(restored.run.handover.actionCount, 3);

  // 历史条目与实时排练同形，方向按当前图纸解析：B 推入 N、B 拔出 S、S 推入 W。
  assert.deepEqual(
    restored.run.history.map(e => [e.action.joint, e.action.kind, e.action.direction]),
    [['B', 'insert', 'N'], ['B', 'remove', 'S'], ['S', 'insert', 'W']],
  );
  // 每一步的 before 链可用于撤销还原。
  assert.deepEqual([...restored.run.history[0].before], []);
  assert.deepEqual([...restored.run.history[1].before], ['B']);
  assert.deepEqual([...restored.run.history[2].before], []);

  // 与 loadHandover 严格入口一致。
  assert.deepEqual([...loadHandover(design, record).installed], ['S']);
});

test('the next shift can only undo its own steps and stops at the handover point', () => {
  const design = example('stand');
  const { run: handed } = canonicalShift();
  const record = createHandover({ design, run: handed });
  let run = restoreHandover(design, record).run;

  // 交班点上没有本班操作：撤销是空操作，且返回同一 run。
  assert.equal(undo(run), run);
  assert.deepEqual([...run.installed], ['S']);
  assert.equal(run.history.length, 3);

  // 本班推入 B（此时 S 已在，B 无先决/挡路，合法）。
  const ownInsert = takeStep(design, run, { joint: 'B', kind: 'insert' });
  assert.equal(ownInsert.result.ok, true);
  run = ownInsert.run;
  assert.equal(run.baseLength, 3, 'boundary metadata survives new steps');
  assert.equal(run.history.length, 4);
  assert.equal(ownSteps(run).length, 1);
  assert.deepEqual([...run.installed].sort(), ['B', 'S']);

  // 撤销本班这一步，回到交班点状态。
  run = undo(run);
  assert.equal(run.history.length, 3);
  assert.deepEqual([...run.installed].sort(), ['S']);
  assert.equal(undo(run), run, 'undo must stop exactly at the handover point');

  // 上一班“先装 B 再拆 B”的记录仍在日志里可查。
  const log = run.history.map(e => e.action);
  assert.deepEqual(log.map(a => [a.joint, a.kind]), [
    ['B', 'insert'], ['B', 'remove'], ['S', 'insert'],
  ]);
});

test('the next shift may perform new remove actions on prior-shift joints and undo them', () => {
  const design = example('stand');
  const { run: handed } = canonicalShift();
  const record = createHandover({ design, run: handed });
  let run = restoreHandover(design, record).run;

  // 接班后拔出上一班装好的 S 是本班自己的操作，不是改写交班记录。
  const removeS = takeStep(design, run, { joint: 'S', kind: 'remove' });
  assert.equal(removeS.result.ok, true);
  run = removeS.run;
  assert.deepEqual([...run.installed], []);
  assert.equal(run.baseLength, 3);
  assert.equal(run.history.at(-1).action.kind, 'remove');

  run = undo(run);
  assert.deepEqual([...run.installed], ['S'], 'undo of own remove returns to handover state');
  assert.equal(run.history.length, 3);
});

test('a second handover chains the full action history and moves the boundary forward', () => {
  const design = example('stand');
  const { run: handed } = canonicalShift();
  const first = createHandover({ design, run: handed, shift: '早班' });
  let run = restoreHandover(design, first).run;

  for (const action of [{ joint: 'B', kind: 'insert' }, { joint: 'P', kind: 'insert' }]) {
    const next = takeStep(design, run, action);
    assert.equal(next.result.ok, true, JSON.stringify(next.result));
    run = next.run;
  }
  assert.deepEqual([...run.installed].sort(), ['B', 'P', 'S']);

  const second = createHandover({ design, run, shift: '中班' });
  assert.equal(second.actionCount, 5, 'the chained record keeps every real action');
  assert.deepEqual(second.checkpoint, ['B', 'P', 'S']);

  const restored = restoreHandover(design, second).run;
  assert.equal(restored.baseLength, 5);
  assert.equal(undo(restored), restored, 'the new handover point is the new undo floor');
});

test('conflict: unknown joint is the first discrepancy and reports its step', () => {
  const design = example('stand');
  const record = {
    kind: 'joineryplan-handover', version: 1, id: 'x', at: '2026-12-07T00:00:00Z',
    shift: '', note: '', design,
    actions: [{ joint: 'GONE', kind: 'insert' }],
  };
  const report = inspectHandover(design, record);
  assert.equal(report.ok, false);
  assert.equal(report.conflict.index, 0);
  assert.equal(report.conflict.step, 1);
  assert.equal(report.conflict.code, 'unknown-joint');
  assert.match(report.conflict.message, /第 1 步/);
  assert.match(report.conflict.message, /GONE/);
  assert.equal(firstConflict(design, record).code, 'unknown-joint');
  assert.equal(restoreHandover(design, record).ok, false);
  assert.throws(() => loadHandover(design, record), /第 1 步/);
});

test('conflict: the first illegal rule step is reported even when earlier steps replay', () => {
  const design = example('stand');
  // B 先推入合法；紧接着推 S 时，S.blocks 含 B → 第一处不符在第 2 步。
  const record = {
    kind: 'joineryplan-handover', version: 1,
    actions: [
      { joint: 'B', kind: 'insert' },
      { joint: 'S', kind: 'insert' },
    ],
  };
  const result = inspectHandover(design, record);
  assert.equal(result.ok, false);
  assert.equal(result.conflict.step, 2);
  assert.equal(result.conflict.code, 'blocked-by-joint');
  assert.deepEqual(result.conflict.obstacles, [{ kind: 'blocked', id: 'B' }]);
  assert.match(result.conflict.message, /第 2 步/);
  assert.match(result.conflict.message, /挡条入柱/);
  assert.match(result.conflict.message, /占道/);
  // 失败回放停在冲突前状态，且没有产出 run。
  assert.deepEqual([...result.installed], ['B']);
  assert.equal(result.entries.length, 1);
});

test('conflict: state mismatches and changed prerequisite rules are named at the first step', () => {
  const stand = example('stand');
  const duplicate = {
    kind: 'joineryplan-handover', version: 1,
    actions: [{ joint: 'S', kind: 'insert' }, { joint: 'S', kind: 'insert' }],
  };
  const dup = inspectHandover(stand, duplicate);
  assert.equal(dup.conflict.step, 2);
  assert.equal(dup.conflict.code, 'already-installed');
  assert.match(dup.conflict.message, /已经装上/);

  const removeEmpty = {
    kind: 'joineryplan-handover', version: 1,
    actions: [{ joint: 'S', kind: 'remove' }],
  };
  assert.equal(inspectHandover(stand, removeEmpty).conflict.code, 'not-installed');

  // 当前图纸把 S 的先决改成 B：经典往返链 [B+, B-, S+] 的最后一步现在缺先决。
  const changed = example('stand');
  changed.joints.find(j => j.id === 'S').requires = ['B'];
  const cycle = {
    kind: 'joineryplan-handover', version: 1,
    actions: [
      { joint: 'B', kind: 'insert' },
      { joint: 'B', kind: 'remove' },
      { joint: 'S', kind: 'insert' },
    ],
  };
  const conflict = firstConflict(changed, cycle);
  assert.equal(conflict.step, 3);
  assert.equal(conflict.code, 'missing-prerequisite');
  assert.deepEqual(conflict.obstacles, [{ kind: 'missing', id: 'B' }]);
  assert.match(conflict.message, /等待「挡条入柱」到位/);
});

test('malformed envelopes and unreadable files are rejected with a concrete first problem', () => {
  const design = example('stand');
  assert.throws(() => readHandover('{"kind":"other"}'), /不是榫序交班记录/);
  assert.throws(() => readHandover('not json'), /有效的 JSON/);
  assert.throws(() => readHandover(JSON.stringify({ kind: 'joineryplan-handover', version: 9 })), /版本不受支持/);

  const badEnvelope = inspectHandover(design, { kind: 'joineryplan-handover', version: 1 });
  assert.equal(badEnvelope.ok, false);
  assert.equal(badEnvelope.conflict.code, 'malformed-record');
  assert.match(badEnvelope.conflict.message, /动作列表缺失/);

  const badAction = inspectHandover(design, {
    kind: 'joineryplan-handover', version: 1,
    actions: [{ joint: 'S' }],
  });
  assert.equal(badAction.conflict.code, 'bad-kind');
  assert.equal(badAction.conflict.step, 1);
});

test('a failed inspection never mutates the live rehearsal or the record', () => {
  const design = example('stand');
  // 眼前已有一班排练：推入 S 后的在装状态。
  let current = begin();
  current = takeStep(design, current, { joint: 'S', kind: 'insert' }).run;
  const snapshot = [...current.installed];
  const historyLen = current.history.length;

  const record = {
    kind: 'joineryplan-handover', version: 1,
    actions: [{ joint: 'B', kind: 'insert' }, { joint: 'S', kind: 'insert' }],
  };
  const recordCopy = JSON.parse(JSON.stringify(record));
  const result = inspectHandover(design, record);
  assert.equal(result.ok, false);

  // 模拟应用导入失败后的保留策略：current 原样可用。
  assert.deepEqual([...current.installed], snapshot);
  assert.equal(current.history.length, historyLen);
  assert.deepEqual(JSON.parse(JSON.stringify(record)), recordCopy);
  // 现有撤销仍只作用于眼前排练。
  const rolledBack = undo(current);
  assert.deepEqual([...rolledBack.installed], []);
});

test('createHandover refuses an invalid drawing or an inconsistent run', () => {
  const badDesign = example('stand');
  badDesign.joints[0].direction = 'X';
  assert.throws(() => createHandover({ design: badDesign, run: begin() }), /方向无效/);

  const design = example('stand');
  const rogueRun = { installed: new Set(['S']), history: [] };
  assert.throws(() => createHandover({ design, run: rogueRun }), /动作链回放终态不一致/);
});

test('handover logic is reachable from the packet entry point with the same API', async () => {
  const packet = await import('../packet/handover.mjs');
  assert.equal(typeof packet.createHandover, 'function');
  assert.equal(typeof packet.restoreHandover, 'function');
  assert.equal(packet.HANDOVER_KIND, 'joineryplan-handover');
  const { design, run } = canonicalShift();
  const record = packet.createHandover({ design, run });
  const restored = packet.restoreHandover(design, packet.readHandover(packet.writeHandover(record)));
  assert.equal(restored.ok, true);
  assert.deepEqual([...restored.run.installed], ['S']);
});
