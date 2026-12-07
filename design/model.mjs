export const directions = {
  N: { label: '向上', dx: 0, dy: -1, opposite: 'S' },
  E: { label: '向右', dx: 1, dy: 0, opposite: 'W' },
  S: { label: '向下', dx: 0, dy: 1, opposite: 'N' },
  W: { label: '向左', dx: -1, dy: 0, opposite: 'E' },
};
export const board = { width: 760, height: 500, margin: 30 };
export const limits = { parts: 24, joints: 16 };
export const finishes = { oak: '原木', slate: '石墨', sage: '青灰' };

export function emptyDesign() {
  return { version: 1, name: '未命名展架', parts: [], joints: [] };
}

export function nextId(items, prefix) {
  let i = 1;
  while (items.some(({ id }) => id === prefix + i)) i++;
  return prefix + i;
}

export function validateDesign(data) {
  const problems = [];
  if (!data || typeof data !== 'object' || data.version !== 1) return ['图纸版本须为 1'];
  if (!label(data.name)) problems.push('图纸名称须为 1–60 字的单行文字');
  if (!Array.isArray(data.parts) || !Array.isArray(data.joints)) {
    return [...problems, '构件与接合须分别为列表'];
  }
  if (data.parts.length > limits.parts || data.joints.length > limits.joints) {
    problems.push('工作台最多容纳 24 个构件、16 道接合');
  }

  const partIds = indexIds(data.parts, '构件', problems);
  const jointIds = indexIds(data.joints, '接合', problems);
  for (const part of data.parts) {
    if (!part || typeof part !== 'object') continue;
    if (!label(part.name)) problems.push('构件 ' + part.id + ' 的名称无效');
    if (!within(part.x, board.width) || !within(part.y, board.height)) {
      problems.push('构件 ' + part.id + ' 超出画布');
    }
    if (typeof part.finish !== 'string' || !Object.hasOwn(finishes, part.finish)) {
      problems.push('构件 ' + part.id + ' 的标色无效');
    }
  }

  for (const joint of data.joints) {
    if (!joint || typeof joint !== 'object') continue;
    const title = '接合 ' + joint.id;
    if (!label(joint.name)) problems.push(title + ' 的名称无效');
    if (joint.fixed === joint.moving || !partIds.has(joint.fixed) || !partIds.has(joint.moving)) {
      problems.push(title + ' 须连接两个现有构件');
    }
    if (typeof joint.direction !== 'string' || !Object.hasOwn(directions, joint.direction)) {
      problems.push(title + ' 的方向无效');
    }
    for (const [key, name] of [['requires', '先决接合'], ['blocks', '挡路接合']]) {
      const refs = joint[key];
      if (!Array.isArray(refs) || new Set(refs).size !== refs.length ||
          refs.some(id => id === joint.id || !jointIds.has(id))) {
        problems.push(title + ' 的' + name + '包含无效引用');
      }
    }
    if (Array.isArray(joint.requires) && Array.isArray(joint.blocks) &&
        joint.requires.some(id => joint.blocks.includes(id))) {
      problems.push(title + ' 的同一接合同时被要求到位和让开');
    }
  }
  return problems;
}

function label(value) {
  return typeof value === 'string' && value.trim().length > 0 &&
    value.length <= 60 && !/[\r\n\t\u0000-\u001f]/.test(value);
}

function within(value, max) {
  return Number.isFinite(value) && value >= board.margin && value <= max - board.margin;
}

function indexIds(items, label, problems) {
  const ids = new Set();
  for (const item of items) {
    const id = item?.id;
    if (typeof id !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,23}$/.test(id) || ids.has(id)) {
      problems.push(label + '编号缺失、重复或格式有误');
      continue;
    }
    ids.add(id);
  }
  return ids;
}

export function requireDesign(data) {
  const problems = validateDesign(data);
  if (problems.length) throw new Error(problems.join('。'));
  return data;
}

export function deleteJoint(design, id) {
  const references = design.joints.filter(j => j.requires.includes(id) || j.blocks.includes(id));
  if (references.length) {
    throw new Error('先清理这些接合对它的引用：' + references.map(j => j.name).join('、'));
  }
  return { ...design, joints: design.joints.filter(j => j.id !== id) };
}

export function deletePart(design, id) {
  if (design.joints.some(j => j.fixed === id || j.moving === id)) {
    throw new Error('该构件仍有接合，请先处理接合');
  }
  return { ...design, parts: design.parts.filter(p => p.id !== id) };
}
