#!/usr/bin/env bash
# Fault demo: take the staging receipt store away and show that
#   1. kk-payments keeps accepting payments (201) and reports receipt "failed"
#   2. the KkPaymentsReceiptWritesFailing alert goes pending, then firing
#   3. after the store is back, new payments complete the receipt chain again
#
#   scripts/demo-receipt-outage.sh
#
# Touches staging only. Takes about two and a half minutes.
set -euo pipefail

CLUSTER_IP="${KK_CLUSTER_IP:-$(minikube ip)}"
STAGING="http://$CLUSTER_IP:30081"
PROMETHEUS="http://$CLUSTER_IP:30090"
CONTAINER="kk-receipts-staging"
ALERT="KkPaymentsReceiptWritesFailing"

say() { printf '\n== %s\n' "$*"; }
pay() { curl -sS --max-time 15 -X POST -H 'content-type: application/json' \
          -d '{"amount": 500, "phone": "+254700000002", "kioskId": "outage-demo"}' "$STAGING/payments"; }
alert_state() {
  curl -sS "$PROMETHEUS/api/v1/alerts" \
    | jq -r --arg a "$ALERT" '[.data.alerts[] | select(.labels.alertname == $a and .labels.namespace == "kijani-staging") | .state] | first // "inactive"'
}

# Always bring the store back, even if the script is interrupted.
trap 'docker start "$CONTAINER" >/dev/null 2>&1 || true' EXIT

say "Before: alert is $(alert_state)"
pay | jq -c '{receiptId, receipt: .receipt.status}'

say "Fault: stopping $CONTAINER (the staging receipt store and chain)"
docker stop "$CONTAINER" >/dev/null

say "Payments during the outage (expect 201 with receipt failed)"
for i in 1 2 3; do
  curl -sS --max-time 15 -o /dev/null -w "payment $i: HTTP %{http_code} in %{time_total}s\n" -X POST \
    -H 'content-type: application/json' -d '{"amount": 500, "kioskId": "outage-demo"}' "$STAGING/payments"
done
pay | jq -c '{receiptId, receipt: .receipt.status}'

say "Waiting for $ALERT to fire (rule: failures in 5m > 0, for 1m)"
for i in $(seq 1 40); do
  state="$(alert_state)"
  printf '  %3ss  %s\n' "$((i * 5))" "$state"
  [[ "$state" == "firing" ]] && break
  sleep 5
done
[[ "$state" == "firing" ]] || { echo "alert did not fire in time" >&2; exit 1; }
curl -sS "$PROMETHEUS/api/v1/alerts" \
  | jq -r --arg a "$ALERT" '.data.alerts[] | select(.labels.alertname == $a) | "  \(.labels.severity): \(.annotations.summary)"'

say "Recovery: starting $CONTAINER"
docker start "$CONTAINER" >/dev/null
until [[ "$(docker inspect -f '{{.State.Health.Status}}' "$CONTAINER")" == "healthy" ]]; do sleep 3; done
receipt_id="$(pay | jq -r .receiptId)"
for i in $(seq 1 20); do
  status="$(curl -sS "$STAGING/payments/$receipt_id/receipt" | jq -r .status)"
  [[ "$status" == "notified" ]] && break
  sleep 2
done
echo "new payment $receipt_id: receipt $status"
echo
echo "The alert clears by itself once 5 minutes pass without a failed write: $PROMETHEUS/alerts"
