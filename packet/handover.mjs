import { HANDOVER_KIND, HANDOVER_VERSION } from '../run/handover.mjs';

// 交班记录文件的读写。纯逻辑（回放、第一处冲突、边界恢复）在 ../run/handover.mjs，
// 这里只负责 JSON 信封的序列化与入口解析；解析失败同样不触碰当前排练。
export * from '../run/handover.mjs';

export function writeHandover(record) {
  return JSON.stringify(record, null, 2) + '\n';
}

export function readHandover(raw) {
  let data;
  try {
    data = JSON.parse(typeof raw === 'string' ? raw : String(raw));
  } catch {
    throw new Error('交班记录不是有效的 JSON 文件。');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('交班记录内容不是有效的记录对象。');
  }
  if (data.kind !== HANDOVER_KIND) {
    throw new Error('这不是榫序交班记录（缺少 ' + HANDOVER_KIND + ' 类型标记），请用「打开交班记录」选择交班 JSON。');
  }
  if (data.version !== HANDOVER_VERSION) {
    throw new Error('交班记录版本不受支持：' + String(data.version) + '（本工作台支持 v' + HANDOVER_VERSION + '）。');
  }
  if (!Array.isArray(data.actions)) {
    throw new Error('交班记录缺少动作列表，无法恢复现场。');
  }
  return data;
}

export const parseHandover = readHandover;
export const stringifyHandover = writeHandover;
