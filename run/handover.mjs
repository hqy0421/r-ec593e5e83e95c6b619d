import { validateDesign } from '../design/model.mjs';
import { applyMove, inspectMove, obstacleLabel } from '../rules/moves.mjs';

// 交班记录是“一张冻结图纸 + 这班真实做过的动作链”的可交换文件。
// 恢复时按当前图纸逐步回放动作链：终态即交班点的实际在装状态，
// 动作链完整保留（含先推入后拔出的往返），并在 history 上划出交班边界。

export const HANDOVER_KIND = 'joineryplan-handover';
export const HANDOVER_VERSION = 1;
export const MAX_SHIFT_LENGTH = 60;
export const MAX_NOTE_LENGTH = 200;

const ACTION_KINDS = new Set(['insert', 'remove']);

function clipText(value, max) {
  return String(value ?? '').trim().slice(0, max);
}

function newRecordId() {
  return 'ho-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

// 由当前排练生成交班记录。run.history 中每一步都是当时通过规则校验的真实动作，
// 被撤销掉的时间线步骤不在其中；先装后拆的两步都会作为独立动作保留。
export function createHandover(input = {}) {
  const design = input.design;
  const run = input.run ?? { installed: new Set(), history: [] };
  const problems = validateDesign(design);
  if (problems.length) {
    throw new Error('图纸未通过校验，不能生成交班记录：' + problems.join('。'));
  }

  // 线格式只保留动作词汇 { joint, kind }；推入方向由图纸接合定义推导，
  // 与 run/takeStep 接受的操作形状保持一致。
  const actions = (run.history ?? []).map(entry => ({
    joint: entry.action.joint,
    kind: entry.action.kind,
  }));

  const replay = replayActions(design, actions);
  if (!replay.ok) {
    throw new Error('当前排练的动作链无法按图纸复现，不能交班：' + replay.conflict.message);
  }

  const actual = run.installed instanceof Set ? [...run.installed] : [...(run.installed ?? [])];
  const checkpoint = [...replay.installed].sort();
  if ([...actual].sort().join('|') !== checkpoint.join('|')) {
    throw new Error('排练当前在装状态与动作链回放终态不一致，不能交班。');
  }

  return {
    kind: HANDOVER_KIND,
    version: HANDOVER_VERSION,
    id: typeof input.id === 'string' && input.id.trim() ? input.id.trim() : newRecordId(),
    at: input.at ?? new Date().toISOString(),
    shift: clipText(input.shift, MAX_SHIFT_LENGTH),
    note: clipText(input.note, MAX_NOTE_LENGTH),
    design: structuredClone(design),
    actions,
    actionCount: actions.length,
    checkpoint,
  };
}

// 仅做位置参数的便捷构造：createHandover({ design, run, shift, note })。
export const makeHandover = createHandover;
export function handoverRecord(design, run, meta = {}) {
  return createHandover({ design, run, ...meta });
}

function envelopeProblems(record) {
  const problems = [];
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return ['交班记录不是 JSON 对象'];
  }
  if (record.kind !== HANDOVER_KIND) {
    problems.push('记录类型标记应为 ' + HANDOVER_KIND);
  }
  if (record.version !== HANDOVER_VERSION) {
    problems.push('记录版本应为 ' + HANDOVER_VERSION + '，收到 ' + String(record.version));
  }
  if (!Array.isArray(record.actions)) {
    problems.push('动作列表缺失或不是数组');
  }
  return problems;
}

function conflictAt(index, code, message, extra = {}) {
  return { index, step: index < 0 ? 0 : index + 1, code, message, ...extra };
}

function describeConflict(design, action, check, index) {
  const step = index + 1;
  const joint = design.joints.find(j => j.id === action.joint);
  const who = joint ? '接合「' + joint.name + '」[' + joint.id + ']' : '接合编号 ' + action.joint;
  const verb = action.kind === 'remove' ? '拔出' : '推入';
  const first = check.obstacles?.[0];

  if (!joint || first?.kind === 'unknown') {
    return conflictAt(index, 'unknown-joint',
      '第 ' + step + ' 步（' + verb + ' ' + who + '）与当前图纸的接合冲突：当前图纸不存在该接合。',
      { action: { ...action }, obstacles: check.obstacles ?? [] });
  }
  if (first?.kind === 'installed') {
    return conflictAt(index, 'already-installed',
      '第 ' + step + ' 步（' + verb + ' ' + who + '）与当前图纸的动作规则冲突：该接合已经装上，不能重复推入。',
      { action: { ...action }, obstacles: check.obstacles });
  }
  if (first?.kind === 'absent') {
    return conflictAt(index, 'not-installed',
      '第 ' + step + ' 步（' + verb + ' ' + who + '）与当前图纸的动作规则冲突：该接合尚未装上，不能拔出。',
      { action: { ...action }, obstacles: check.obstacles });
  }
  const reasons = (check.obstacles ?? []).map(o => obstacleLabel(design, o)).join('；');
  const code = first?.kind === 'missing' ? 'missing-prerequisite'
    : first?.kind === 'blocked' ? 'blocked-by-joint' : 'action-rule';
  return conflictAt(index, code,
    '第 ' + step + ' 步（' + verb + ' ' + who + '）与当前图纸的动作规则冲突：' + reasons + '。',
    { action: { ...action }, obstacles: check.obstacles ?? [] });
}

// 按顺序回放动作链，遇到第一处不符即返回。成功时给出与 rehearsal.history 同形的条目
// （action 带解析后的 direction，before 为该步之前的在装集合）。
export function replayActions(design, actions) {
  let installed = new Set();
  const entries = [];
  for (let index = 0; index < actions.length; index++) {
    const action = actions[index];
    if (!action || typeof action !== 'object' || Array.isArray(action)) {
      return {
        ok: false, installed, entries,
        conflict: conflictAt(index, 'bad-action', '第 ' + (index + 1) + ' 个动作不是有效操作（应为含 joint 与 kind 的对象）。'),
      };
    }
    if (typeof action.joint !== 'string' || action.joint.trim() === '') {
      return {
        ok: false, installed, entries,
        conflict: conflictAt(index, 'missing-joint', '第 ' + (index + 1) + ' 个动作缺少接合编号。'),
      };
    }
    if (!ACTION_KINDS.has(action.kind)) {
      return {
        ok: false, installed, entries,
        conflict: conflictAt(index, 'bad-kind',
          '第 ' + (index + 1) + ' 步的操作类型无效（kind 须为 insert 推入或 remove 拔出）：' + JSON.stringify(action.kind)),
      };
    }

    const operation = { joint: action.joint, kind: action.kind };
    const check = inspectMove(design, installed, operation);
    if (!check.ok) {
      return { ok: false, installed, entries, conflict: describeConflict(design, operation, check, index) };
    }

    const before = installed; // 集合在本流程中只通过复制变更，不会被原地修改
    const applied = applyMove(design, installed, operation);
    installed = applied.installed;
    entries.push({
      action: { joint: operation.joint, kind: operation.kind, direction: applied.direction },
      before,
    });
  }
  return { ok: true, installed, entries };
}

// 对照“当前图纸”检查整张交班记录，返回第一处不符（或完整回放结果）。
export function inspectHandover(design, record) {
  const problems = envelopeProblems(record);
  if (problems.length) {
    return {
      ok: false,
      conflict: conflictAt(-1, 'malformed-record', '交班记录与当前应用不兼容：' + problems.join('；') + '。', { problems }),
    };
  }
  return replayActions(design, record.actions);
}
export const checkHandover = inspectHandover;

// 只取第一处不符；全部相符时返回 null。
export function firstConflict(design, record) {
  const result = inspectHandover(design, record);
  return result.ok ? null : result.conflict;
}

// 把交班记录恢复成一个带交班边界的排练 run。
// 成功：run.baseLength = 动作数，撤销最多回到该边界；
// 失败：返回 { ok:false, conflict }，调用方必须保留眼前现有排练。
export function restoreHandover(design, record) {
  const inspected = inspectHandover(design, record);
  if (!inspected.ok) return inspected;
  const meta = record && typeof record === 'object' ? record : {};
  const run = {
    installed: inspected.installed,
    history: inspected.entries,
    baseLength: inspected.entries.length,
    handover: {
      id: typeof meta.id === 'string' ? meta.id : null,
      at: typeof meta.at === 'string' ? meta.at : null,
      shift: typeof meta.shift === 'string' ? meta.shift : '',
      note: typeof meta.note === 'string' ? meta.note : '',
      actionCount: inspected.entries.length,
    },
  };
  return { ok: true, run, checkpoint: [...inspected.installed].sort() };
}
export const openHandover = restoreHandover;

// 严格恢复：冲突时抛出带 conflict 的 Error，供命令行/脚本式调用使用。
export function loadHandover(design, record) {
  const restored = restoreHandover(design, record);
  if (!restored.ok) {
    const error = new Error(restored.conflict.message);
    error.conflict = restored.conflict;
    throw error;
  }
  return restored.run;
}

// 交班边界工具：边界之前是上一班锁定动作，之后才是本班可撤销操作。
export function handoverBoundary(run) {
  return Number.isInteger(run?.baseLength) && run.baseLength >= 0 ? run.baseLength : 0;
}

export function ownSteps(run) {
  return (run?.history ?? []).slice(handoverBoundary(run));
}

export function handoverSummary(run, design) {
  const boundary = handoverBoundary(run);
  const total = design?.joints?.length ?? run?.history?.length ?? 0;
  return {
    boundary,
    priorCount: boundary,
    ownCount: (run?.history?.length ?? 0) - boundary,
    installedCount: run?.installed?.size ?? 0,
    total,
    handover: run?.handover ?? null,
  };
}

// 命名别名：同一能力的不同调用习惯，行为完全一致。
export const handoverFromRun = createHandover;
export const buildHandover = createHandover;
export const validateHandover = inspectHandover;
export const checkHandoverRecord = inspectHandover;
export const findFirstConflict = firstConflict;
export const resumeHandover = restoreHandover;
export const restoreFromHandover = restoreHandover;
export const restoreHandoverRecord = restoreHandover;
export const importHandoverRecord = restoreHandover;
