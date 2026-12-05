# Garden sandbox walkthrough

This is a local, read-only banking connection. The forecasts, timing suggestions, and simulated outcomes are illustrative calculations from the user's own entered assumptions, not verified payment recommendations or instructions to a bank. Garden is a test institution. No live payment, unattended bank action, or realized savings claim is made.

1. Start the current server using `./scripts/connect-garden.sh` as described in the local setup guide, then sign in with Google and connect Garden. Select the relevant account; inspect its reported balance, timestamp, and transaction activity. Currency and credit inclusion must still be checked.
2. In Smart Pay, enter an upcoming expense and, where relevant, payroll based on information you actually have. Mark externally managed auto-debits. In Forecast, enter any expected income you actually have; none is invented for you.
3. Enter a reviewed opening balance and starting date, then calculate the draft. Inspect its assumptions, low point, daily chart and payroll preview. The calculation assumes expenses clear before same-day income; other activity and pending items may be missing. It is not Safe to Spend.
4. In What-if, choose an expense you control, set the latest date you believe is acceptable, and request a draft suggestion. Verify its assumptions, choose or adjust the suggested date, and compare both draft paths. Due dates, fees, payment rails and eligibility are not independently verified.
5. Prepare the comparison as a simulation. Review its inputs, approve the simulation, and choose a simulated outcome. The activity log and simulation report record the result; no real money moves and no actual savings are asserted.
6. In Rules & autopilot, enable assistant checks for the account. While the page is open, the assistant checks the most recently calculated draft every five minutes for payroll or reserve gaps. Approve further review or deny an insight on Daily plan. Optionally enable browser notifications. Checks stop when the page is closed or the session expires; approval does not authorize a bank action.

Use actual user-supplied information or genuine sandbox data. If the sandbox does not contain enough transaction history or the owner does not have meaningful upcoming events, show the empty state and explain the limitation rather than inventing results.
