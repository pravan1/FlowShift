'use strict';
// Preview only. The trusted server must compute eligibility and safety; never
// accept these booleans as proof from a browser or a user-supplied plan.
function evaluatePreview({ actions, rules, planVerified, dataFresh, reserveProtected, deadlinesMet }) {
  const blockers = [];
  if (planVerified !== true || dataFresh !== true || reserveProtected !== true || deadlinesMet !== true) blockers.push('Plan, freshness, reserve, or deadlines are not verified.');
  if (!rules || !Number.isSafeInteger(rules.approvalCeilingCents) || rules.approvalCeilingCents < 0 || !Number.isSafeInteger(rules.aggregateCeilingCents) || rules.aggregateCeilingCents < 0 || rules.protectPayroll !== true || rules.requirePayeeApproval !== true) blockers.push('Valid payroll and payee guardrails are required.');
  if (!Array.isArray(actions) || actions.length === 0 || actions.length > 100) return { mode: 'preview', wouldApprove: false, blockers: [...blockers, 'A valid plan is required.'] };
  let total = 0;
  for (const action of actions) {
    if (!action || !Number.isSafeInteger(action.amountCents) || action.amountCents <= 0 || !Number.isSafeInteger(action.feeCents) || action.feeCents < 0) { blockers.push('An action has invalid amounts.'); continue; }
    const exposure = action.amountCents + action.feeCents;
    if (!Number.isSafeInteger(exposure) || !Number.isSafeInteger(total + exposure)) { blockers.push('Exposure is out of range.'); continue; }
    total += exposure;
    if (!rules || !Number.isSafeInteger(rules.approvalCeilingCents) || exposure > rules.approvalCeilingCents) blockers.push('An action exceeds the fee-inclusive approval ceiling.');
    if (action.eligible !== true || action.newOrChangedPayee !== false || action.quoteCurrent !== true) blockers.push('An action requires review for eligibility, payee, or quote.');
    if (rules?.instantOnlyWhenCheaper === true && action.instant === true && action.cheaperThanSafeAlternative !== true) blockers.push('An instant action does not meet the cost rule.');
  }
  if (!rules || !Number.isSafeInteger(rules.aggregateCeilingCents) || total > rules.aggregateCeilingCents) blockers.push('The plan exceeds the aggregate ceiling.');
  return { mode: 'preview', wouldApprove: blockers.length === 0, totalExposureCents: total, blockers: [...new Set(blockers)] };
}
module.exports = { evaluatePreview };
