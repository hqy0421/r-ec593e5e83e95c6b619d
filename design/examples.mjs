import { emptyDesign } from './model.mjs';

const upright = { id: 'upright', name: '左立柱', x: 160, y: 249, finish: 'slate' };
const shelf = { id: 'shelf', name: '展示层板', x: 394, y: 157, finish: 'oak' };
const stop = { id: 'stop', name: '侧挡条', x: 404, y: 347, finish: 'sage' };
const plate = { id: 'plate', name: '铭牌', x: 594, y: 320, finish: 'oak' };

const joins = {
  rail: { id: 'B', name: '挡条入柱', fixed: 'upright', moving: 'stop', direction: 'N', requires: [], blocks: [] },
  shelf: { id: 'S', name: '层板入柱', fixed: 'upright', moving: 'shelf', direction: 'W', requires: [], blocks: ['B'] },
  plate: { id: 'P', name: '铭牌入挡条', fixed: 'stop', moving: 'plate', direction: 'W', requires: ['B'], blocks: [] },
};

const examples = {
  stand: {
    version: 1, name: '三层展架', parts: [upright, shelf, stop, plate],
    joints: [joins.rail, joins.shelf, joins.plate],
  },
  mutual: {
    version: 1, name: '双侧互挡', parts: [upright, shelf, stop],
    joints: [{ ...joins.rail, blocks: ['S'] }, joins.shelf],
  },
};

export function example(key) {
  return key === 'empty' ? emptyDesign() : structuredClone(examples[key]);
}
