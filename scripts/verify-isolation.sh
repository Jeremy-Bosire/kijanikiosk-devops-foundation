#!/usr/bin/env bash
# Shows that staging (kijani-staging) and production (default) are separate:
# different configuration, a quota on staging, no network path between them,
# and a deployer identity that cannot read Secrets.
#
#   scripts/verify-isolation.sh
#
# Read-only. Needs kk-payments running in both namespaces for the network checks.
set -uo pipefail

STAGING_NS="kijani-staging"; PRODUCTION_NS="default"
DEPLOYER="system:serviceaccount:kijani-ci:jenkins-deployer"
failures=0
pass() { echo "  PASS  $*"; }
fail() { echo "  FAIL  $*"; failures=$((failures + 1)); }
config() { kubectl -n "$1" get configmap kk-payments-config -o "jsonpath={.data.$2}"; }
# Runs fetch() inside a kk-payments pod of namespace $1 against URL $2. Prints "open" or "blocked".
reach() {
  local pod; pod="$(kubectl -n "$1" get pods -l app=kk-payments --field-selector=status.phase=Running -o name | head -1)"
  [[ -n "$pod" ]] || { echo "no-pod"; return; }
  kubectl -n "$1" exec "$pod" -- node -e \
    "fetch('$2',{signal:AbortSignal.timeout(3000)}).then(()=>console.log('open')).catch(()=>console.log('blocked'))" 2>/dev/null
}

echo "1. Configuration differs per environment (same Deployment manifest, different ConfigMap)"
for key in APP_ENV DB_HOST DB_NAME RECEIPTS_BUCKET S3_ENDPOINT; do
  s="$(config "$STAGING_NS" "$key")"; p="$(config "$PRODUCTION_NS" "$key")"
  printf '        %-16s staging=%-46s production=%s\n' "$key" "$s" "$p"
  [[ -n "$s" && -n "$p" && "$s" != "$p" ]] || fail "$key is missing or identical in both environments"
done
[[ $failures -eq 0 ]] && pass "five settings differ between staging and production"

echo "2. Staging is capped by a ResourceQuota, production is not"
if kubectl -n "$STAGING_NS" get resourcequota environment-quota >/dev/null 2>&1; then
  pass "staging quota: $(kubectl -n "$STAGING_NS" get resourcequota environment-quota -o jsonpath='{.status.used.pods}/{.status.hard.pods} pods, {.status.used.requests\.memory}/{.status.hard.requests\.memory} memory requested')"
else
  fail "no ResourceQuota in $STAGING_NS"
fi

echo "3. No network path between the environments (NetworkPolicy)"
r="$(reach "$PRODUCTION_NS" "http://kk-payments-service.$STAGING_NS.svc.cluster.local:3001/health")"
[[ "$r" == "blocked" ]] && pass "production pod -> staging service: blocked" || fail "production pod -> staging service: $r"
r="$(reach "$STAGING_NS" "http://kk-payments-service.$PRODUCTION_NS.svc.cluster.local:3001/health")"
[[ "$r" == "blocked" ]] && pass "staging pod -> production service: blocked" || fail "staging pod -> production service: $r"
r="$(reach "$STAGING_NS" "http://kk-payments-service.$STAGING_NS.svc.cluster.local:3001/health")"
[[ "$r" == "open" ]] && pass "staging pod -> staging service: open (same namespace still works)" || fail "staging pod -> staging service: $r"

echo "4. The pipeline's deployer identity is least-privilege"
can() { kubectl auth can-i "$@" --as "$DEPLOYER" 2>/dev/null; }
[[ "$(can patch deployments -n "$STAGING_NS")" == "yes" ]] && pass "can deploy to staging" || fail "cannot deploy to staging"
[[ "$(can patch deployments -n "$PRODUCTION_NS")" == "yes" ]] && pass "can deploy to production" || fail "cannot deploy to production"
[[ "$(can get secrets -n "$STAGING_NS")" == "no" ]] && pass "cannot read Secrets" || fail "can read Secrets in staging"
[[ "$(can update configmaps -n "$PRODUCTION_NS")" == "no" ]] && pass "cannot edit environment configuration" || fail "can edit ConfigMaps in production"
[[ "$(can create deployments -n kube-system)" == "no" ]] && pass "no access outside the two environment namespaces" || fail "can deploy to kube-system"

echo
if [[ $failures -eq 0 ]]; then echo "Isolation verified."; else echo "$failures check(s) failed."; exit 1; fi
