# FlowShift

FlowShift is a small-business cash-flow web app being developed against Jack Henry's Banno Garden sandbox. It reads authorized account and transaction data, supports manually confirmed expenses and draft cash-flow scenarios, and provides local payment simulations. The current implementation is a local development build, not a production banking system. **No live payments or live autopilot are available.**

## Start locally

On this Mac, double-click **FlowShift.app** in the project folder. The first time, it asks for the Banno and Google application credentials and your existing local data passphrase, then saves them in a private `.env` file on this Mac. After setup, the app starts the local server and opens the website. If an older FlowShift server is running, the launcher offers to stop it. The generated app is specific to this checkout; recreate it with `npm run create-launcher` if you move or clone the project.

Alternatively, after creating a local `.env` from `.env.example` (or using the app's first-run setup), use `npm run dev` and open `http://localhost:8080`. The `.env` file is ignored by Git and must remain private. It includes the vault passphrase for convenience, so anyone who can read the file and vault can unlock the local data. Never use this development setup for production credentials.

For a visual preview without a bank connection, run `npm install` followed by `npm run preview` and open `http://localhost:8081`. The preview contains no account data. For the Banno-connected build, follow the instructions below.

Follow [the Banno setup guide](docs/LOCAL_BANNO_SETUP.md). In brief, create and enroll a Garden test user, configure the external application and callback, install Node.js and Python, and run:

```sh
npm install
./scripts/connect-garden.sh
```

Enter the Banno sandbox credentials and a local data passphrase in the terminal prompts. Keep the passphrase safe: it unlocks the encrypted local vault and cannot be recovered by the application. Open `http://localhost:8080` and sign in through Banno. The server binds only to the local machine.

## Current capabilities and limits

- Banno OAuth/OIDC sign-in and read-only account/transaction browsing; no bank passwords are collected by FlowShift.
- Recurring expense entry, editing and removal; encrypted local storage; versioned reserve/approval rules and audit records.
- Historical recurrence suggestions require owner review. A new account with too little history will not produce reliable suggestions.
- Draft cash paths, payroll checkpoints and what-if comparisons use a manually supplied opening balance and entered expenses and expected income. These are incomplete previews, **not Safe to Spend recommendations**; income amounts and arrival dates are user estimates.
- A CP-SAT draft optimizer, historical uncertainty and backtest components exist, but are not yet connected to a fully validated bank-data decision pipeline.
- A user can compare a timing change and approve a separate, clearly labeled what-if simulation without sending a payment. This is a demonstration of a hypothetical result, not approval to move money. Verified-plan approval stays blocked until bank, forecast, and plan inputs can be verified. The savings view does not invent benefits.
- An opt-in assistant checks the most recent draft for payroll and reserve risks every five minutes while FlowShift is running and the user's Google and Banno sessions remain valid. Users may explicitly record flexible dates for one-time expenses; the assistant can suggest a draft timing comparison and chime about new insights. It cannot change or send a payment. Checks stop when the server stops, the computer sleeps, sessions expire, or the draft is older than 24 hours. Browser and macOS notification permissions may be required.
- Banno sandbox access has been confirmed for account and transaction reads. Further verification is needed for refresh, pagination, field semantics, failure handling, and the complete integrated experience.

The product is unfinished: a validated conservative forecast, verified payment/rail eligibility, optimized approval-ready plans, calibrated backtests, and production security/operations are still needed. Garden is a test institution; its data is not a real business account. Production use requires institution authorization and separate review.

## Checks

```sh
npm test
.venv/bin/python -m unittest discover -s optimizer -p 'test_*.py' -v
```

Automated tests use isolated fixtures to verify calculations and authorization behavior. They do not establish forecast accuracy, Banno production access, or financial compliance.

## Product references

- [Product specification and calculation rules](PROJECT_SPEC.md)
- [Engineering milestones](docs/ENGINEERING_PLAN.md)
- [Screen reference guide](docs/SCREEN_GUIDE.md)
- [Jack Henry integration guide](docs/JACK_HENRY.md)
- [Sandbox demonstration walkthrough](docs/DEMO_WALKTHROUGH.md)

The mockups are visual references, not validated calculations or evidence of bank affiliation. Use neutral institution branding. The project does not include a license grant. Never commit credentials, tokens, personal financial records, raw provider responses, or `.flowshift/` vault files.
