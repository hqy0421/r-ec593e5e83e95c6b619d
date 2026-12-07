import { deleteJoint, deletePart, directions, finishes, nextId } from '../design/model.mjs';

export function node(tag, text, attrs = {}) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  return el;
}

export function optionList(select, items, value) {
  select.replaceChildren(...items.map(([key, label]) => node('option', label, { value: key })));
  select.value = value;
  return select;
}

function field(label, control) {
  const wrapper = node('label', label);
  wrapper.append(control);
  return wrapper;
}

function selectField(name, label, choices, value) {
  return field(label, optionList(node('select', null, { name, required: '' }), choices, value));
}

function textField(value) {
  const input = node('input', null, { name: 'name', maxlength: 60, required: '' });
  input.value = value;
  return field('名称', input);
}

function coordinates(part) {
  const row = node('div', null, { class: 'form-grid' });
  for (const [axis, max] of [['x', 730], ['y', 470]]) {
    const input = node('input', null, {
      name: axis, type: 'number', min: 30, max, step: 'any', required: '',
    });
    input.value = part[axis];
    row.append(field(axis.toUpperCase() + ' 坐标', input));
  }
  return row;
}

function referenceFields(design, joint) {
  const grid = node('div', null, { class: 'form-grid' });
  for (const [key, label] of [['requires', '先决接合'], ['blocks', '挡路接合']]) {
    const set = node('fieldset');
    set.append(node('legend', label));
    const choices = design.joints.filter(j => j.id !== joint.id);
    if (!choices.length) set.append(node('p', '暂无其他接合', { class: 'muted' }));
    for (const item of choices) {
      const input = node('input', null, { type: 'checkbox', name: key, value: item.id });
      input.checked = joint[key].includes(item.id);
      const wrapper = node('label');
      wrapper.append(input, item.name + ' [' + item.id + ']');
      set.append(wrapper);
    }
    grid.append(set);
  }
  return grid;
}

export function drawFields(root, design, selection, dispatch) {
  root.replaceChildren();
  if (!selection) {
    root.append(node('p', '选择画布上的构件或接合以编辑。', { class: 'muted' }));
    return;
  }
  const { kind, id } = selection;
  const isPart = kind === 'part';
  const group = isPart ? 'parts' : 'joints';
  const existing = design[group].find(item => item.id === id);
  const form = node('form', null, { 'aria-label': isPart ? '构件属性' : '接合属性' });

  if (isPart) {
    const part = existing ?? { id: nextId(design.parts, 'C'), name: '', x: 380, y: 250, finish: 'oak' };
    form.append(textField(part.name), coordinates(part),
      selectField('finish', '标色', Object.entries(finishes), part.finish));
    form.addEventListener('submit', event => {
      event.preventDefault();
      const values = new FormData(form);
      dispatch(() => save(design, group, {
        id: part.id, name: values.get('name').trim(), x: Number(values.get('x')),
        y: Number(values.get('y')), finish: values.get('finish'),
      }), { kind, id: part.id });
    });
  } else {
    const joint = existing ?? {
      id: nextId(design.joints, 'J'), name: '', fixed: design.parts[0].id,
      moving: design.parts[1].id, direction: 'W', requires: [], blocks: [],
    };
    const parts = design.parts.map(p => [p.id, p.name + ' [' + p.id + ']']);
    const dirs = Object.entries(directions).map(([key, value]) => [key, value.label]);
    const endpoints = node('div', null, { class: 'form-grid' });
    endpoints.append(selectField('fixed', '基准端', parts, joint.fixed),
      selectField('moving', '移动端', parts, joint.moving));
    form.append(textField(joint.name), endpoints,
      selectField('direction', '推入方向', dirs, joint.direction), referenceFields(design, joint));
    form.addEventListener('submit', event => {
      event.preventDefault();
      const values = new FormData(form);
      dispatch(() => save(design, group, {
        id: joint.id, name: values.get('name').trim(), fixed: values.get('fixed'),
        moving: values.get('moving'), direction: values.get('direction'),
        requires: values.getAll('requires'), blocks: values.getAll('blocks'),
      }), { kind, id: joint.id });
    });
  }

  const actions = node('div', null, { class: 'tools' });
  actions.append(node('button', existing ? '保存' : '添加到图纸', { type: 'submit' }));
  if (existing) {
    const remove = node('button', '删除', { type: 'button' });
    remove.addEventListener('click', () => dispatch(() => (isPart ? deletePart : deleteJoint)(design, id), null));
    actions.append(remove);
  }
  form.append(actions);
  root.append(form);
}

function save(design, group, item) {
  const exists = design[group].some(({ id }) => id === item.id);
  const next = exists ? design[group].map(old => old.id === item.id ? item : old) : [...design[group], item];
  return { ...design, [group]: next };
}
