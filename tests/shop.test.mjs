import assert from 'node:assert/strict';
import { test } from 'node:test';
import { example } from '../design/examples.mjs';
import { shopSample, stockLedger } from '../design/stock.mjs';
import { availableSpans, blankLength, fitLength, sawCheck } from '../rules/cuts.mjs';
import { inspectionOverview, judgeInspection } from '../rules/measurements.mjs';
import { buildCutSheet } from '../search/cuts.mjs';
import { stockFits } from '../search/fit-stock.mjs';
import { estimateQuotes } from '../search/purchasing.mjs';
import { stockSession } from '../run/stock.mjs';
import { readCounts, stockIdentity } from '../run/counts.mjs';
import { exportCutInstructions, exportCutsCsv } from '../packet/shop.mjs';
import { materialLabels } from '../packet/rack-labels.mjs';

function fixture() {
  const design = { ...example('stand'), shopId: 'test-shop' };
  const data = shopSample(design);
  const map = new Map();
  const store = { getItem: key => map.get(key), setItem: (key, value) => map.set(key, value) };
  const session = stockSession(store, design);
  session.publish(data);
  return { design, data, session, store };
}

test('defect margins and saw cuts are reflected in real allocation and paper reports', () => {
  const { design, session } = fixture();
  const stock = session.load();
  assert.deepEqual(availableSpans(stock.lots.get('A-1500'), stock.data.settings), [[10, 607], [673,1490]]);
  assert.equal(fitLength([0,100], 98, 3), undefined);
  assert.equal(fitLength([0,100], 100, 3).saw, null);
  const report = buildCutSheet(stock);
  assert.equal(report.summary.pieces, design.parts.length);
  assert.equal(report.summary.allocated, report.summary.pieces);
  assert.ok(report.bars.length);
  for (const bar of report.bars) {
    assert.equal(sawCheck(bar.lot, stock.data.settings, bar.cuts).errors.length, 0);
    for (const piece of bar.cuts) assert.equal(piece.body[1] - piece.body[0], blankLength(piece.request));
    assert.equal(bar.totals.useful + bar.totals.waste + bar.totals.remnant, bar.lot.length);
  }
  assert.ok(stockFits(stock, stock.active[0]).some(row => row.total > 0));
  assert.match(exportCutsCsv(report), /毛坯起点/);
  assert.match(exportCutInstructions(design, stock, report), /<svg/);
  assert.match(materialLabels(design, stock, 'A'), /A-1500/);
  assert.doesNotMatch(materialLabels(design, stock, 'A'), /B-2100/);
});

test('partial issue, measured remnants and stock identities are protected', () => {
  const { design, session, store } = fixture();
  session.update('issue', { lot: 'A-1500', quantity: 3, date: '2026-12-04', person: '于老师', receipt: '' });
  assert.equal(session.load().totals.get('A-1500').available, 3);
  assert.throws(() => session.update('restore-offcut', { loan: 'L1', piece: 1, id: 'bad', from: 500, to: 730, place: '乙架' }), /缺陷/);
  session.update('restore-offcut', { loan: 'L1', piece: 1, id: 'R1', from: 700, to: 1000, place: '乙架' });
  assert.throws(() => session.update('restore-offcut', { loan: 'L1', piece: 1, id: 'R2', from: 600, to: 900, place: '乙架' }), /缺陷|已经/);
  assert.throws(() => session.update('restore-offcut', { loan: 'L1', piece: 1, id: 'R2', from: 750, to: 950, place: '乙架' }), /已经/);
  session.update('return', { id: 'L1', quantity: 1, receipt: '只退未切整根' });
  assert.equal(session.load().totals.get('A-1500').available, 4);
  assert.equal(session.load().lots.get('R1').source.loan, 'L1');
  assert.equal(stockSession(store, { ...design, shopId: 'other' }).load().lots.size, 0);
});

test('gauge boundary is reported and a changed design dimension invalidates the result', () => {
  const { session } = fixture();
  const target = session.load().active[0];
  const values = { length: target.length + 1, widthA: target.width, widthB: target.width,
    thickA: target.thick, thickB: target.thick, leftDiag: 370, rightDiag: 370 };
  session.update('record-measurement', { part: target.id, copy: 1, worker: '工坊', date: '2026-12-04', values, note: '' });
  const recorded = session.load().data.inspections[0];
  assert.equal(judgeInspection(recorded).result, '临界复测');
  assert.equal(inspectionOverview(session.load()).summary.get('临界复测'), 1);
  session.update('save-part', { ...target, length: target.length + 12 });
  assert.equal(inspectionOverview(session.load()).summary.get('尺寸已变更'), 1);
});

test('purchase simulations cover gaps without changing local inventory', () => {
  const { design, data } = fixture();
  const stock = stockLedger({ ...data, lots: [] }, design);
  const trial = estimateQuotes(design, stock, [{ profile: 'A', length: 2000, quantity: 16 }]);
  assert.equal(trial.before, 0);
  assert.ok(trial.after > 0);
  assert.ok(trial.total > 0);
  assert.equal(stock.lots.size, 0);
});

test('signing one difference keeps other batches and refuses stale closing balance', () => {
  const { session } = fixture();
  const stock = session.load();
  const rows = readCounts('A-1500\t5\t新仓\t库位移到东侧\nA-530\t3\t余料周转柜\t\n');
  const update = { identity: stockIdentity(stock), operator: '班组长', rows, selected: ['A-1500'] };
  session.update('count-discrepancy', update);
  assert.equal(session.load().totals.get('A-1500').available, 5);
  assert.equal(session.load().lots.get('A-1500').place, '新仓');
  assert.equal(session.load().data.countReceipts[0].rows[0].difference, -1);
  assert.throws(() => session.update('count-discrepancy', update), /已变化/);
  assert.equal(session.load().totals.get('A-530').available, 3);
});
