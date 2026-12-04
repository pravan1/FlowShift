#!/bin/zsh
# Keep sandbox credentials in this process only; never print or write them to disk.
set -e
cd "${0:A:h:h}"
if [[ ! -d node_modules ]]; then npm ci; fi
if [[ ! -x .venv/bin/python ]]; then python3 -m venv .venv; fi
if ! .venv/bin/python -c 'import importlib.metadata as m; assert m.version("ortools") == "9.15.6755"' >/dev/null 2>&1; then .venv/bin/python -m pip install -r requirements.txt; fi
printf 'Paste the Banno client ID from your developer dashboard: '
IFS= read -r BANNO_CLIENT_ID
printf 'Paste the Banno client secret (input is hidden): '
IFS= read -rs BANNO_CLIENT_SECRET
printf '\n'
if [[ -z "$BANNO_CLIENT_ID" || -z "$BANNO_CLIENT_SECRET" ]]; then
  printf 'Both values are required.\n' >&2
  exit 1
fi
printf 'Enter your local data passphrase (at least 12 characters; input is hidden): '
IFS= read -rs FLOWSHIFT_DATA_PASSPHRASE
printf '\nRepeat the local data passphrase: '
IFS= read -rs FLOWSHIFT_DATA_CONFIRM
printf '\n'
if [[ ${#FLOWSHIFT_DATA_PASSPHRASE} -lt 12 || "$FLOWSHIFT_DATA_PASSPHRASE" != "$FLOWSHIFT_DATA_CONFIRM" ]]; then
  printf 'Passphrases must match and contain at least 12 characters.\n' >&2
  exit 1
fi
unset FLOWSHIFT_DATA_CONFIRM
export BANNO_CLIENT_ID BANNO_CLIENT_SECRET FLOWSHIFT_DATA_PASSPHRASE
export SESSION_SECRET="$(openssl rand -hex 32)"
printf 'Starting FlowShift at http://localhost:8080. Keep this window open.\n'
exec npm start
