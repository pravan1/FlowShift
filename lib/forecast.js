'use strict';

// Deterministic baseline; callers must supply verified balances and confirmed events.
// This is not an uncertainty model and does not establish that inputs are complete.
function forecast({ openingCents, reserveCents, startDate, events, inputsComplete }) {
  if (inputsComplete !== true) return { status: 'unavailable', reason: 'Critical inputs are incomplete.' };
  if (!Number.isSafeInteger(openingCents) || !Number.isSafeInteger(reserveCents) || reserveCents < 0) throw new TypeError('Balances and reserve must be integer cents; reserve cannot be negative.');
  if (typeof startDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) throw new TypeError('startDate must be an ISO calendar date.');
  const start = new Date(`${startDate}T00:00:00Z`);
  if (Number.isNaN(start.valueOf()) || start.toISOString().slice(0, 10) !== startDate) throw new TypeError('Invalid start date.');
  if (!Array.isArray(events)) throw new TypeError('Events must be an array.');
  const dates = Array.from({ length: 14 }, (_, i) => new Date(start.valueOf() + i * 86400000).toISOString().slice(0, 10));
  const byDate = new Map(dates.map(date => [date, []]));
  const ids = new Set();
  for (const event of events) {
    if (!event || typeof event.id !== 'string' || !event.id || ids.has(event.id)) throw new TypeError('Every event needs a unique ID.');
    ids.add(event.id);
    if (!Number.isSafeInteger(event.amountCents) || typeof event.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(event.date)) throw new TypeError('Event amount and date are invalid.');
    const eventDate = new Date(`${event.date}T00:00:00Z`);
    if (Number.isNaN(eventDate.valueOf()) || eventDate.toISOString().slice(0, 10) !== event.date) throw new TypeError('Event date is invalid.');
    if (event.confirmed !== true) throw new TypeError('Only confirmed cash events are allowed.');
    if (byDate.has(event.date)) byDate.get(event.date).push(event);
  }
  let balance = openingCents, minimum = openingCents;
  const days = dates.map(date => {
    let dayMinimum = balance;
    // Conservative within-day ordering: outflows before inflows.
    const ordered = byDate.get(date).sort((a, b) => a.amountCents - b.amountCents || a.id.localeCompare(b.id));
    for (const event of ordered) {
      balance += event.amountCents;
      if (!Number.isSafeInteger(balance)) throw new RangeError('Balance exceeds safe integer range.');
      minimum = Math.min(minimum, balance);
      dayMinimum = Math.min(dayMinimum, balance);
    }
    return { date, closingCents: balance, minimumCents: dayMinimum };
  });
  const headroom = minimum - reserveCents;
  if (!Number.isSafeInteger(headroom)) throw new RangeError('Headroom exceeds safe integer range.');
  return { status: 'available', days, minimumCents: minimum, safeToSpendCents: Math.max(0, headroom), reserveGapCents: Math.max(0, -headroom) };
}
module.exports = { forecast };
