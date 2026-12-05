'use strict';
// Draft-only indicator. Other obligations are conservatively assumed to clear
// before payroll on the same date; the caller must disclose incomplete inputs.
function payrollPreview(days, events, reserveCents) {
  if (!Array.isArray(days) || !Array.isArray(events) || !Number.isSafeInteger(reserveCents) || reserveCents < 0) throw new TypeError('Invalid payroll preview inputs.');
  const grouped = new Map();
  for (const event of events) if (event.category === 'payroll') {
    const group = grouped.get(event.date) || { date: event.date, amountCents: 0, count: 0 };
    group.amountCents += -event.amountCents; group.count++;
    if (!Number.isSafeInteger(group.amountCents)) throw new RangeError('Payroll amount overflow.');
    grouped.set(event.date, group);
  }
  return [...grouped.values()].map(group => {
    const day = days.find(item => item.date === group.date);
    if (!day || !Number.isSafeInteger(day.minimumCents)) throw new TypeError('Missing payroll checkpoint.');
    return { ...group, projectedCents: day.minimumCents, shortfallCents: Math.max(0, -day.minimumCents), reserveGapCents: Math.max(0, reserveCents - day.minimumCents) };
  });
}
module.exports = { payrollPreview };
