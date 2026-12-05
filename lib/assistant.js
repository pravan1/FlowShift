'use strict';
const { forecast } = require('./forecast');
const { payrollPreview } = require('./payroll');

// Search only dates the user has explicitly permitted. This is a draft model,
// not proof of a payment's due date, fee, eligibility, or settlement timing.
function evaluateDraft({ inputs, obligations, reserveCents }) {
  const base = forecast({ ...inputs, reserveCents, inputsComplete: true });
  const payroll = payrollPreview(base.days, inputs.events, reserveCents);
  const risk = payroll.find(item => item.shortfallCents > 0 || item.reserveGapCents > 0);
  const needsAttention = Boolean(risk || base.reserveGapCents > 0);
  let proposal = null;
  if (needsAttention) {
    const end = base.days[base.days.length - 1].date;
    for (const item of obligations) {
      if (item.cadence !== 'once' || item.category === 'payroll' || item.managedExternally || !item.latestMoveDate) continue;
      const original = inputs.events.find(event => event.id === `${item.id}:${item.date}`);
      if (!original || original.date < inputs.startDate || original.date > end || item.latestMoveDate <= original.date) continue;
      const last = Math.min(Date.parse(`${item.latestMoveDate}T00:00:00Z`), Date.parse(`${end}T00:00:00Z`));
      if (!Number.isFinite(last)) continue;
      for (let time = Date.parse(`${original.date}T00:00:00Z`) + 86400000; time <= last; time += 86400000) {
        const date = new Date(time).toISOString().slice(0, 10);
        const events = inputs.events.map(event => event.id === original.id ? { ...event, date } : event);
        const changed = forecast({ ...inputs, events, reserveCents, inputsComplete: true });
        if (changed.minimumCents > base.minimumCents && (!proposal || changed.minimumCents > proposal.minimumCents)) {
          proposal = { obligationId: item.id, name: item.name, originalDate: original.date, newDate: date, latestMoveDate: item.latestMoveDate, minimumCents: changed.minimumCents, baselineMinimumCents: base.minimumCents };
        }
      }
    }
  }
  return { minimumCents: base.minimumCents, reserveGapCents: base.reserveGapCents, needsAttention, payrollRisk: risk || null, proposal };
}
module.exports = { evaluateDraft };
