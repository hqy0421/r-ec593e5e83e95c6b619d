export function mergeSpans(spans) {
  const sorted = spans.map(span => [...span]).sort(([from, to], [fromB, toB]) => from - fromB || to - toB);
  const result = [];
  for (const [from, to] of sorted) {
    if (to <= from) continue;
    const tail = result.at(-1);
    if (tail && from <= tail[1]) tail[1] = Math.max(tail[1], to);
    else result.push([from, to]);
  }
  return result;
}

export function availableSpans(lot, settings) {
  const before = settings.endTrim;
  const after = lot.length - settings.endTrim;
  if (after <= before) return [];
  const blocked = mergeSpans(lot.defects.map(row => [
    Math.max(before, row.from - settings.kerf), Math.min(after, row.to + settings.kerf),
  ]));
  const open = [];
  let cursor = before;
  for (const [from, to] of blocked) {
    if (from > cursor) open.push([cursor, from]);
    cursor = to;
  }
  if (cursor < after) open.push([cursor, after]);
  return open;
}

export function blankLength(part) {
  return part.length + 2 * part.allowance;
}

export function fitLength(span, request, kerf) {
  const available = span[1] - span[0];
  if (available < request) return;
  if (available === request) return { body: [span[0], span[1]], saw: null, remnant: null };
  const sawStart = span[0] + request;
  const sawEnd = sawStart + kerf;
  if (sawEnd > span[1]) return;
  return {
    body: [span[0], sawStart], saw: [sawStart, sawEnd],
    remnant: sawEnd < span[1] ? [sawEnd, span[1]] : null,
  };
}

export function sawCheck(lot, settings, operations) {
  const stock = availableSpans(lot, settings);
  const errors = [];
  const seen = new Set();
  for (const row of operations) {
    if (!row || !Array.isArray(row.body) || row.body.length !== 2) {
      errors.push('缺失毛坯切割区间。');
      continue;
    }
    const [from, to] = row.body;
    const index = stock.findIndex(([a, b]) => a === from && b >= to);
    if (!row.request || !row.request.id || !Number.isInteger(row.copy) || row.copy < 1 || row.copy > row.request.copies) {
      errors.push('切割记录缺少有效的构件份数。');
      continue;
    }
    const identity = row.request.id + '/' + row.copy;
    if (seen.has(identity)) errors.push('同一构件份数被切了两次：' + identity);
    seen.add(identity);
    if (row.request.profile !== lot.profile) errors.push('毛坯规格与构件 ' + identity + ' 不符。');
    if (to - from !== blankLength(row.request)) errors.push('毛坯长度与构件 ' + identity + ' 加工余量不符。');
    if (index < 0) {
      errors.push('切割区间不在完好的料段起点，或与前序切割重叠：' + identity);
      continue;
    }
    const next = fitLength(stock[index], to - from, settings.kerf);
    if (!next || next.saw?.join('/') !== row.saw?.join('/')) {
      errors.push('锯缝未被正确扣除：' + identity);
      continue;
    }
    stock.splice(index, 1, ...(next.remnant ? [next.remnant] : []));
  }
  return { errors, stock };
}

export function usage(lot, settings, operations, remainder) {
  const useful = operations.reduce((value, row) => value + row.body[1] - row.body[0], 0);
  const measured = operations.reduce((value, row) => value + row.request.length, 0);
  const kerf = operations.reduce((value, row) => value + (row.saw ? row.saw[1] - row.saw[0] : 0), 0);
  const scrap = remainder.reduce((value, [a,b]) => value + (b-a < settings.minOffcut ? b-a : 0), 0);
  const remnant = remainder.reduce((value, [a,b]) => value + (b-a >= settings.minOffcut ? b-a : 0), 0);
  return {
    useful, measured, kerf, scrap, remnant, waste: lot.length - useful - remnant,
    isolated: lot.length - useful - kerf - scrap - remnant,
  };
}

export function materialLowerBounds(stock, demand) {
  const incoming = new Map();
  for (const lot of stock.lots.values()) {
    const available = stock.totals.get(lot.id).available;
    const segments = availableSpans(lot, stock.data.settings);
    const total = segments.reduce((value, [a,b]) => value + b - a, 0);
    incoming.set(lot.profile, (incoming.get(lot.profile) ?? 0) + total * available);
  }
  const rows = new Map();
  for (const request of demand) {
    const row = rows.get(request.profile) ?? {
      profile: request.profile, name: stock.profiles.get(request.profile).name,
      pieces: 0, demand: 0, available: incoming.get(request.profile) ?? 0,
    };
    row.pieces += request.copies;
    row.demand += blankLength(request) * request.copies;
    rows.set(request.profile, row);
  }
  return [...rows.values()].map(row => ({ ...row, deficit: Math.max(0, row.demand - row.available) }));
}
