#!/usr/bin/env bash
# Black-box smoke test for one kk-payments environment. Uses only the public
# HTTP API, so it tests what a kiosk would see.
#
#   scripts/smoke-test.sh <base-url> <environment> [expected-version]
#   scripts/smoke-test.sh http://192.168.49.2:30081 staging 1.1.0-abc1234
#
# Checks, in order:
#   1. /health  reports healthy, the expected environment and (if given) version
#   2. /ready   the pod has its configuration
#   3. /quote   KES 250 is priced with the KES 7 fee tier
#   4. bad input is rejected with 400
#   5. /payments accepts a payment and stores the receipt event in S3
#   6. the receipt chain runs: validator -> formatter -> notifier (polled)
#   7. /metrics exposes the series the alert rules depend on
#
# Exits non-zero on the first failed check.
set -euo pipefail

BASE="${1:?usage: smoke-test.sh <base-url> <environment> [expected-version]}"
ENVIRONMENT="${2:?usage: smoke-test.sh <base-url> <environment> [expected-version]}"
EXPECTED_VERSION="${3:-}"
CHAIN_TIMEOUT="${CHAIN_TIMEOUT:-60}"

pass() { echo "  PASS  $*"; }
fail() { echo "  FAIL  $*" >&2; exit 1; }
# Prints "<body>\n<status>"; never fails on HTTP errors so the status can be asserted.
request() { curl -sS --max-time 10 -w '\n%{http_code}' "$@"; }
body_of() { sed '$d' <<<"$1"; }
status_of() { tail -n1 <<<"$1"; }

echo "Smoke test: $ENVIRONMENT at $BASE"

# 1. health. The first contact is retried for a short while: this script often
# runs seconds after a rollout, and one slow connection must not fail a release.
r=""
for attempt in 1 2 3 4 5; do
  r="$(curl -sS --connect-timeout 3 --max-time 5 -w '\n%{http_code}' "$BASE/health" 2>/dev/null)" && break
  r=""
  echo "  ....  /health not reachable yet (attempt $attempt of 5)"
  sleep 2
done
[[ -n "$r" ]] || fail "/health is not reachable after 5 attempts"
[[ "$(status_of "$r")" == "200" ]] || fail "/health returned $(status_of "$r")"
[[ "$(body_of "$r" | jq -r .status)" == "healthy" ]] || fail "/health status is not healthy: $(body_of "$r")"
[[ "$(body_of "$r" | jq -r .env)" == "$ENVIRONMENT" ]] \
  || fail "/health reports env '$(body_of "$r" | jq -r .env)', expected '$ENVIRONMENT'"
version="$(body_of "$r" | jq -r .version)"
if [[ -n "$EXPECTED_VERSION" && "$version" != "$EXPECTED_VERSION" ]]; then
  fail "running version is '$version', expected '$EXPECTED_VERSION'"
fi
pass "/health: healthy, env=$ENVIRONMENT, version=$version"

# 2. readiness
r="$(request "$BASE/ready")"
[[ "$(status_of "$r")" == "200" ]] || fail "/ready returned $(status_of "$r"): $(body_of "$r")"
pass "/ready: configuration complete"

# 3. quote
r="$(request "$BASE/quote?amount=250")"
[[ "$(status_of "$r")" == "200" ]] || fail "/quote returned $(status_of "$r"): $(body_of "$r")"
[[ "$(body_of "$r" | jq -r '.feeCents')" == "700" && "$(body_of "$r" | jq -r '.totalCents')" == "25700" ]] \
  || fail "/quote?amount=250 priced wrongly: $(body_of "$r")"
pass "/quote: KES 250.00 + KES 7.00 fee = KES 257.00"

# 4. input validation
r="$(request "$BASE/quote?amount=-5")"
[[ "$(status_of "$r")" == "400" ]] || fail "/quote accepted a negative amount ($(status_of "$r"))"
pass "/quote: negative amount rejected with 400"

# 5. payment + receipt event
r="$(request -X POST -H 'content-type: application/json' \
  -d '{"amount": 1000, "phone": "+254700000001", "kioskId": "smoke-test"}' "$BASE/payments")"
[[ "$(status_of "$r")" == "201" ]] || fail "POST /payments returned $(status_of "$r"): $(body_of "$r")"
receipt_id="$(body_of "$r" | jq -r .receiptId)"
[[ "$(body_of "$r" | jq -r .receipt.status)" == "stored" ]] \
  || fail "payment accepted but the receipt event was not stored: $(body_of "$r")"
bucket="$(body_of "$r" | jq -r .receipt.bucket)"
[[ "$bucket" == "kk-payments-receipts-$ENVIRONMENT" ]] \
  || fail "receipt written to '$bucket', expected 'kk-payments-receipts-$ENVIRONMENT'"
[[ "$(body_of "$r" | jq -r .phone)" != "+254700000001" ]] || fail "response contains the unmasked phone number"
pass "POST /payments: 201, receipt $receipt_id stored in $bucket"

# 6. receipt chain
deadline=$((SECONDS + CHAIN_TIMEOUT))
while :; do
  r="$(request "$BASE/payments/$receipt_id/receipt")"
  [[ "$(status_of "$r")" == "200" ]] && break
  if (( SECONDS >= deadline )); then
    fail "receipt chain did not finish within ${CHAIN_TIMEOUT}s (last: $(status_of "$r") $(body_of "$r"))"
  fi
  sleep 2
done
[[ "$(body_of "$r" | jq -r .notification.stage)" == "$ENVIRONMENT" ]] \
  || fail "notification came from stage '$(body_of "$r" | jq -r .notification.stage)', expected '$ENVIRONMENT'"
[[ "$(body_of "$r" | jq -r .notification.status)" == "sent" ]] || fail "notification status: $(body_of "$r")"
pass "receipt chain: validator -> formatter -> notifier completed, sent to $(body_of "$r" | jq -r .notification.to)"

# 7. metrics (served by whichever replica answers, so only assert what every replica exposes)
metrics="$(curl -sS --max-time 10 "$BASE/metrics")"
grep -q "kk_payments_build_info{.*env=\"$ENVIRONMENT\"} 1" <<<"$metrics" \
  || fail "/metrics does not report build info for env=$ENVIRONMENT"
grep -q '^kk_payments_receipt_writes_total{result="error"}' <<<"$metrics" \
  || fail "/metrics does not expose the receipt write counters that the alert rules use"
pass "/metrics: build info and receipt write counters exposed"

echo "Smoke test passed: $ENVIRONMENT"
