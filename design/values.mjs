export function text(value, label, limit, optional = false) {
  if (typeof value !== 'string' || value.length > limit || /[\u0000-\u001f]/.test(value)) {
    throw new Error(label + '必须为至多 ' + limit + ' 字的单行文字。');
  }
  if (!optional && !value.trim()) throw new Error('请填写' + label + '。');
  return value.trim();
}

export function key(value, label) {
  if (typeof value !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,24}$/.test(value)) {
    throw new Error(label + '需用英文字母开头，只含字母、数字、短横线和下划线。');
  }
  return value;
}

export function size(value, label, min = 1, max = 12000) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(label + '需为 ' + min + ' 到 ' + max + ' 的整数。');
  }
  return value;
}

export function records(value, limit, label) {
  if (!Array.isArray(value) || value.length > limit) throw new Error(label + '最多保存 ' + limit + ' 条。');
  if (value.some(entry => !entry || typeof entry !== 'object' || Array.isArray(entry))) {
    throw new Error(label + '包含格式有误的记录。');
  }
  return value;
}

