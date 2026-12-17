#!/bin/sh
set -eu
root=$(mktemp -d)/checkout
git init -q -b main "$root"
cd "$root"
git config user.name "Trace demo"
git config user.email "demo@example.org"
mkdir orders billing receipts reporting accounting
cat > orders/checkout.py <<'PY'
from billing.card import charge
from receipts.email import send

def checkout(amount):
    send(charge(amount))
PY
cat > reporting/renewals.py <<'PY'
from billing.card import charge

def renew(amount):
    return charge(amount)
PY
printf 'def charge(amount):\n    return str(amount)\n' > billing/card.py
printf 'def send(receipt):\n    print(receipt)\n' > receipts/email.py
git add .
git commit -qm "Charge cards and email receipts"
git switch -qc ledger
cat > orders/checkout.py <<'PY'
from billing.card import charge
from accounting.ledger import record

def checkout(amount, currency):
    record(charge(amount, currency))
PY
cat > billing/card.py <<'PY'
from billing.currency import normalize

def charge(amount, currency):
    if amount < 0:
        raise ValueError("Negative payment")
    return str(amount) + normalize(currency)
PY
printf 'def normalize(currency):\n    return currency.upper()\n' > billing/currency.py
printf 'def record(receipt):\n    print(receipt)\n' > accounting/ledger.py
git add .
git commit -qm "Route payments to the ledger with explicit currency"
echo "$root"
