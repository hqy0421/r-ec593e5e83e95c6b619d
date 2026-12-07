export function el(tag, text, attrs = {}) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  for (const [key, value] of Object.entries(attrs)) {
    if (value != null) node.setAttribute(key, value);
  }
  return node;
}

export function action(caption, invoke, kind = '') {
  const trigger = el('button', caption, { type: 'button', class: kind });
  trigger.addEventListener('click', invoke);
  return trigger;
}

export function area(...items) {
  const box = el('div', null, { class: 'shop-tools' });
  box.append(...items);
  return box;
}

export function section(title, ...children) {
  const root = el('section', null, { class: 'shop-section' });
  root.append(el('h3', title), ...children);
  return root;
}

export function notice(box, message, error = false) {
  box.textContent = message;
  box.classList.toggle('error', error);
}

export function form(title, fields, run, caption = '保存', extra = []) {
  const panel = el('form', null, { class: 'shop-form', 'aria-label': title });
  const controls = area();
  const cache = new Map();
  for (const field of fields) {
    const label = el('label', field.label);
    const input = field.options ? buildSelect(field.options, field.value) : el('input', null, {
      type: field.type ?? 'text', min: field.min, max: field.max, step: field.step,
      maxlength: field.limit ?? (field.type === 'number' ? null : 90), placeholder: field.placeholder,
    });
    input.name = field.name;
    input.required = field.required ?? true;
    input.readOnly = field.readOnly ?? false;
    if (field.type === 'checkbox') input.checked = field.value;
    else if (field.value != null) input.value = field.value;
    label.append(input);
    controls.append(label);
    cache.set(field.name, { input, field });
  }
  const submit = el('button', caption, { type: 'submit', class: 'primary' });
  controls.append(submit, ...extra);
  panel.append(controls);
  panel.addEventListener('submit', event => {
    event.preventDefault();
    const data = {};
    for (const [key, { input, field }] of cache) {
      if (field.type === 'checkbox') data[key] = input.checked;
      else if (field.type === 'number') data[key] = input.valueAsNumber;
      else data[key] = input.value;
    }
    run(data);
  });
  return { panel, input(name) { return cache.get(name).input; } };
}

export function buildSelect(choices, current) {
  const field = el('select');
  for (const [value, caption] of choices) {
    const node = el('option', caption, { value });
    field.append(node);
  }
  if (current != null && [...field.options].some(option => option.value === current)) field.value = current;
  return field;
}

export function field(name, label, value, rest = {}) {
  return { name, label, value, ...rest };
}

export function integer(name, label, value, min, max) {
  return field(name, label, value, { type: 'number', min, max, step: 1 });
}

export function list(name, label, value, options) {
  return field(name, label, value, { options });
}

export function optional(name, label, value) {
  return field(name, label, value, { required: false });
}

export function grid(names, rows, empty = '没有记录。') {
  if (!rows.length) return el('p', empty, { class: 'shop-empty' });
  const frame = el('div', null, { class: 'shop-scroll' });
  const table = el('table');
  const header = el('thead');
  const namesRow = el('tr');
  namesRow.append(...names.map(name => el('th', name, { scope: 'col' })));
  header.append(namesRow);
  const body = el('tbody');
  for (const cells of rows) {
    const row = el('tr');
    for (const value of cells) {
      const cell = el('td');
      if (value instanceof Node) cell.append(value);
      else cell.textContent = value ?? '—';
      row.append(cell);
    }
    body.append(row);
  }
  table.append(header, body);
  frame.append(table);
  return frame;
}

export function metric(name, value) {
  const item = el('div', null, { class: 'shop-metric' });
  item.append(el('small', name), el('strong', value));
  return item;
}

export function confirmRemove(label, run) {
  return action('移除', () => {
    if (confirm('确定移除 ' + label + '？')) run();
  });
}

export function localDay() {
  const now = new Date();
  const shifted = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return shifted.toISOString().slice(0, 10);
}

export function download(data, filename, type) {
  const object = URL.createObjectURL(new Blob([data], { type }));
  const anchor = el('a', null, { download: filename, href: object });
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(object), 1500);
}
