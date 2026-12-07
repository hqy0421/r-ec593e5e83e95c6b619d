import { availableSpans, blankLength, fitLength, materialLowerBounds, sawCheck, usage } from '../rules/cuts.mjs';

function score(option, settings) {
  const newOffcut = option.newBar && option.bar.lot.offcut;
  const reuse = settings.bins && option.newBar && !newOffcut ? 1 : 0;
  const short = option.space[1] - option.space[0] - option.amount;
  const usable = option.fit.remnant ? option.fit.remnant[1] - option.fit.remnant[0] : 0;
  const loss = usable >= settings.minOffcut ? 0 : usable;
  const cost = option.newBar && !newOffcut ? option.bar.cost : 0;
  return settings.fallback === 'prefer-short' ?
    [option.newBar ? 1 : 0, reuse, short, cost] :
    [option.newBar ? 1 : 0, reuse, loss + (option.fit.saw ? settings.kerf : 0), cost, short];
}

function compare(a, b, settings) {
  const left = score(a, settings);
  const right = score(b, settings);
  for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return left[i] - right[i];
  return a.bar.lot.id.localeCompare(b.bar.lot.id, 'en') || a.bar.number - b.bar.number || a.space[0] - b.space[0];
}

function target(stock, demand, bars, usedCounts) {
  const settings = stock.data.settings;
  const choices = [];
  const amount = blankLength(demand);
  function inspect(bar, newBar) {
    if (bar.lot.profile !== demand.profile) return;
    bar.spans.forEach((space, index) => {
      const fit = fitLength(space, amount, settings.kerf);
      if (fit) choices.push({ bar, space, amount, index, newBar, fit });
    });
  }
  for (const bar of bars) inspect(bar, false);
  for (const lot of stock.lots.values()) {
    const used = usedCounts.get(lot.id) ?? 0;
    if (used >= stock.totals.get(lot.id).available) continue;
    const profile = stock.profiles.get(lot.profile);
    inspect({ lot, number: used + 1, cost: Math.ceil(profile.rate * lot.length / 1000),
      spans: availableSpans(lot, settings), cuts: [] }, true);
  }
  return choices.sort((a,b) => compare(a,b,settings))[0];
}

function workQueue(demand) {
  const queue = [];
  for (const request of demand) for (let copy = 1; copy <= request.copies; copy++) queue.push({request, copy});
  return queue.sort((a,b) => {
    const first = b.request.priority - a.request.priority;
    const length = blankLength(b.request) - blankLength(a.request);
    return first || length || a.request.id.localeCompare(b.request.id, 'en') || a.copy - b.copy;
  });
}

function explainMiss(stock, request) {
  const lots = [...stock.lots.values()].filter(lot => lot.profile === request.profile);
  if (!lots.length) return '没有登记相符材料批次';
  const fresh = lots.filter(lot => stock.totals.get(lot.id).available);
  if (!fresh.length) return '相符批次已经全部领出';
  const need = blankLength(request);
  if (!fresh.some(lot => availableSpans(lot, stock.data.settings).some(span => fitLength(span, need, stock.data.settings.kerf)))) {
    return '批次中没有足够长且可下锯的完好料段';
  }
  return '按当前优先级排料后没有剩余的合规料段';
}

function reportBars(bars, settings) {
  return bars.map(bar => {
    const verified = sawCheck(bar.lot, settings, bar.cuts);
    if (verified.errors.length) throw new Error(verified.errors.join('；'));
    const leftovers = verified.stock.map(([from, to]) => ({
      from, to, length: to - from, reuse: to - from >= settings.minOffcut,
    }));
    return {
      id: bar.lot.id + '/' + bar.number, lot: bar.lot, number: bar.number,
      cost: bar.lot.offcut ? 0 : bar.cost, cuts: bar.cuts,
      leftovers, totals: usage(bar.lot, settings, bar.cuts, verified.stock),
    };
  });
}

export function buildCutSheet(stock) {
  const usedCounts = new Map();
  const bars = [];
  const missing = [];
  const order = workQueue(stock.active);
  for (const {request, copy} of order) {
    const slot = target(stock, request, bars, usedCounts);
    if (!slot) {
      missing.push({ request, copy, reason: explainMiss(stock, request) });
      continue;
    }
    const {bar, newBar, index, fit} = slot;
    if (newBar) {
      bars.push(bar);
      usedCounts.set(bar.lot.id, bar.number);
    }
    const { body, saw, remnant } = fit;
    bar.spans.splice(index, 1, ...(remnant ? [remnant] : []));
    bar.cuts.push({ request, copy, body, saw });
  }
  const ready = reportBars(bars, stock.data.settings);
  const length = ready.reduce((result, bar) => result + bar.lot.length, 0);
  const cost = ready.reduce((result, bar) => result + bar.cost, 0);
  const taken = ready.reduce((result, bar) => result + bar.totals.useful, 0);
  const remnant = ready.reduce((result, bar) => result + bar.totals.remnant, 0);
  const waste = ready.reduce((result, bar) => result + bar.totals.waste, 0);
  return {
    bars: ready, missing, demand: materialLowerBounds(stock, stock.active), counts: usedCounts,
    summary: { length, cost, taken, remnant, waste, pieces: order.length, allocated: order.length - missing.length },
  };
}

export function groupedOffcuts(sheet) {
  const rows = new Map();
  for (const bar of sheet.bars) {
    const group = rows.get(bar.lot.profile) ?? { profile: bar.lot.profile, pieces: [], useful: 0 };
    for (const tail of bar.leftovers) {
      if (!tail.reuse) continue;
      group.pieces.push({ ...tail, lot: bar.lot.id, bar: bar.number });
      group.useful += tail.length;
    }
    rows.set(bar.lot.profile, group);
  }
  return [...rows.values()].filter(row => row.pieces.length).sort((a, b) =>
    b.useful - a.useful || a.profile.localeCompare(b.profile, 'en'));
}
