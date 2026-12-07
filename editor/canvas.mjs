import { board, directions } from '../design/model.mjs';

const palette = { oak: '#e5bf86', slate: '#bbc9c6', sage: '#ced7a6' };

function svg(name, attrs = {}, label) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (label != null) node.textContent = label;
  return node;
}

export function drawCanvas(root, design, selection, installed) {
  const defs = svg('defs');
  const grid = svg('pattern', { id: 'grid', width: 22, height: 22, patternUnits: 'userSpaceOnUse' });
  grid.append(svg('circle', { cx: 1, cy: 1, r: 1, fill: '#d3cfbc' }));
  defs.append(grid);
  root.replaceChildren(defs, svg('rect', { width: board.width, height: board.height, fill: 'url(#grid)' }));
  if (!design.parts.length) {
    root.append(svg('text', { x: 380, y: 250, 'text-anchor': 'middle', fill: '#586860' }, '添加构件以开始绘制展架'));
  }
  const parts = new Map(design.parts.map(part => [part.id, part]));
  const pairs = new Map();
  for (const joint of design.joints) {
    const key = [joint.fixed, joint.moving].sort().join('/');
    if (!pairs.has(key)) pairs.set(key, []);
    pairs.get(key).push(joint);
  }

  for (const group of pairs.values()) {
    group.forEach((joint, i) => {
      const a = parts.get(joint.fixed);
      const b = parts.get(joint.moving);
      const n = group[0].fixed === joint.fixed ? 1 : -1;
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      const offset = n * 26 * (i - (group.length - 1) / 2);
      const x = (a.x + b.x) / 2 + (length ? -(b.y - a.y) * offset / length : offset);
      const y = (a.y + b.y) / 2 + (length ? (b.x - a.x) * offset / length : 42);
      const shape = 'M ' + a.x + ' ' + a.y + ' Q ' +
        (2 * x - (a.x + b.x) / 2) + ' ' + (2 * y - (a.y + b.y) / 2) + ' ' + b.x + ' ' + b.y;
      const selected = selection?.kind === 'joint' && selection.id === joint.id;
      const isInstalled = installed.has(joint.id);
      const edge = svg('g', { 'data-joint': joint.id });
      edge.append(
        svg('title', {}, joint.name + ' · ' + directions[joint.direction].label + '推入'),
        svg('path', { d: shape, fill: 'none', class: 'wire' + (isInstalled ? ' installed' : '') }),
        svg('path', { d: shape, fill: 'none', class: 'hit' }),
        svg('circle', { cx: x, cy: y, r: selected ? 17 : 15, fill: isInstalled ? '#d1e6c7' : '#fff6df',
          stroke: '#887449', class: selected ? 'selected' : '' }),
        arrow(x, y, joint.direction),
        svg('text', { x, y: y - 22, 'text-anchor': 'middle', fill: '#584525', 'font-size': 12 }, joint.id),
      );
      root.append(edge);
    });
  }

  for (const part of design.parts) {
    const selected = selection?.kind === 'part' && selection.id === part.id;
    const group = svg('g', { class: 'part', 'data-part': part.id, transform: 'translate(' + part.x + ' ' + part.y + ')' });
    group.append(
      svg('title', {}, part.name),
      svg('rect', { x: -45, y: -21, width: 90, height: 42, rx: 6, fill: palette[part.finish],
        stroke: '#75664d', class: selected ? 'selected' : '' }),
      svg('text', { y: 5, 'text-anchor': 'middle', fill: '#22352d', 'font-size': 13 },
        part.name.length > 6 ? part.name.slice(0, 5) + '…' : part.name),
    );
    root.append(group);
  }
}

function arrow(x, y, direction) {
  const {dx, dy} = directions[direction];
  const start = [x - 8 * dx, y - 8 * dy];
  const tip = [x + 8 * dx, y + 8 * dy];
  const left = [tip[0] - 6 * dx + 4 * dy, tip[1] - 6 * dy - 4 * dx];
  const right = [tip[0] - 6 * dx - 4 * dy, tip[1] - 6 * dy + 4 * dx];
  return svg('path', {
    d: 'M ' + start.join(' ') + ' L ' + tip.join(' ') + ' M ' + left.join(' ') +
      ' L ' + tip.join(' ') + ' L ' + right.join(' '),
    fill: 'none', stroke: '#203a31', 'stroke-width': 1.7, 'pointer-events': 'none',
  });
}

export function canvasPoint(root, event) {
  const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(root.getScreenCTM().inverse());
  const clamp = (value, max) => Math.round(Math.max(board.margin, Math.min(max - board.margin, value)));
  return { x: clamp(p.x, board.width), y: clamp(p.y, board.height) };
}
