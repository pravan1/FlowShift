# Backend implementation status

FlowShift runs locally against Garden. This is a development implementation and is not a completed production backend. Live money movement is deliberately absent.

## Connected pieces

- OIDC authorization-code login with PKCE, scoped read-only Consumer API account and transaction requests, local sessions, and access rechecks before local data access. Garden account and transaction reads were observed to work before the current round of changes.
- Manual and recurring expenses and expected income, draft forecasts and payroll checkpoints, scenario comparison, versioned rules, audit evidence, and hypothetical simulation plans are isolated by authenticated Banno user/account. Local records are encrypted at rest; expected income is unverified and the draft assumes outflows occur before same-day income.
- Transaction pagination, a Banno refresh task request, data-quality checks, owner-reviewed recurring suggestions, savings-report export, and explicit simulation failure/unknown/cancellation states.
- CP-SAT optimizer accepts explicit draft candidates with checkpoint deltas and eligibility flags; it is not connected to verified provider candidates. A separate user-controlled date suggestion searches the dates the user allows, using draft inputs. A what-if comparison may be explicitly approved and completed as a simulation without authorizing a payment; verified-plan approval remains gated.
- An opt-in assistant detects reserve or payroll gaps from the most recent draft and can suggest a timing change inside explicitly entered flexibility; it records approve-review/deny decisions. Checks run while the local server and authorized sessions remain active, with browser or macOS notifications subject to permission. Checks stop when sessions expire, the server stops, the machine sleeps or the draft becomes stale. It cannot perform bank actions or infer new forecast data from bank activity. Draft insight decisions do not approve any payment.
- Separate units exist for strict Safe to Spend gating, historical residual uncertainty, day-7 backtest measurement, rail and discount eligibility, and fee-inclusive autopilot preview. These are not connected to verified provider data or approved execution.

## Still needed for the full proposal

- Verify Banno data-refresh behavior, field and balance semantics, history coverage, currency and credit inclusion, pending-to-posted lineage, pagination consistency, and business-account entitlements against the selected institution. A newly enrolled Garden account has very limited history.
- Connect complete confirmed obligations and reliable bank snapshots to a conservative forecast, uncertainty model, funding-time checkpoints, and the Safe to Spend gate. Validate uncertainty and accuracy with sufficient real, consented history and chronological backtests. The current dashboard correctly reports Safe to Spend as unavailable.
- Obtain actual institution/payee/rail eligibility, settlement deadlines, fee quotes and a merchant payout source. Generate and validate optimizer candidates from those sources, then connect jointly validated plans to review and simulation. Current simulations are hypothetical expense lists, not optimized bank schedules.
- Complete durable background alert scheduling, calibrated forecast intervals, savings attribution from documented counterfactual evidence, historical autopilot replay, and full cross-screen lifecycle handling.
- Complete durable multi-user/server operation, bank-approved identity/role mapping, audit retention and integrity, token/session handling, security review, monitoring and incident procedures. The encrypted single-process vault is a local development mechanism.
- Test the latest web UI and Banno refresh, including browser accessibility and failure states, with the updated server. Deployment into Banno Online requires institution-specific plugin configuration and hosting; localhost is not a deployed plugin.

The earlier proposal's synthetic-business demonstration is not a source of product data for this build. Automated tests use isolated test fixtures only; no fixture is used as a customer's account data.
