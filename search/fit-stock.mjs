import { availableSpans, blankLength, fitLength } from '../rules/cuts.mjs';

export function stockFits(stock, request) {
  const length = blankLength(request);
  const settings = stock.data.settings;
  return [...stock.lots.values()].filter(lot => lot.profile === request.profile).map(lot => {
    const available = stock.totals.get(lot.id).available;
    const spans = availableSpans(lot, settings).map(span => {
      let segment = span;
      let pieces = 0;
      let first = null;
      while (segment && pieces < request.copies) {
        const match = fitLength(segment, length, settings.kerf);
        if (!match) break;
        first ??= match.body;
        pieces++;
        segment = match.remnant;
      }
      return { span, pieces, first };
    });
    const pieces = spans.reduce((total, item) => total + item.pieces, 0);
    const status = !available ? '均已领出' : pieces ? '可切' : '没有合用完好段';
    return { lot, available, spans, pieces: Math.min(request.copies, pieces),
      total: Math.min(request.copies, pieces * available), status };
  }).sort((a, b) => b.total - a.total || a.lot.length - b.lot.length || a.lot.id.localeCompare(b.lot.id, 'en'));
}
