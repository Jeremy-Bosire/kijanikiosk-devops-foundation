#!/usr/bin/env bash
# Deploys one kk-payments image to one environment and waits for the rollout.
# If the new pods do not become Ready in time, the Deployment is rolled back to
# the previous revision and the script exits non-zero.
#
#   scripts/deploy.sh <staging|production> <image-ref> [--reason "text"] [--simulate-fault unready-config]
#
# <image-ref> is repo:tag or repo@sha256:digest. The pipeline always passes a
# digest so staging and production run byte-identical images.
set -euo pipefail

usage() { sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }

ENVIRONMENT="${1:-}"; IMAGE="${2:-}"
[[ -n "$ENVIRONMENT" && -n "$IMAGE" ]] || usage
shift 2

REASON="manual deploy by $(id -un)"
FAULT="none"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --reason)         REASON="${2:?--reason needs a value}"; shift 2 ;;
    --simulate-fault) FAULT="${2:?--simulate-fault needs a value}"; shift 2 ;;
    *) usage ;;
  esac
done

case "$ENVIRONMENT" in
  staging)    NAMESPACE="kijani-staging" ;;
  production) NAMESPACE="default" ;;
  *) echo "unknown environment: $ENVIRONMENT (expected staging or production)" >&2; exit 2 ;;
esac

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TIMEOUT="${ROLLOUT_TIMEOUT:-120s}"
WORK="$ROOT/.deploy/$ENVIRONMENT"
log() { echo "[deploy:$ENVIRONMENT] $*"; }

# The environment must have been prepared by Terraform + Ansible first. Only
# the ConfigMap is checked: the deployer identity may not read Secrets.
if ! kubectl -n "$NAMESPACE" get configmap/kk-payments-config >/dev/null 2>&1; then
  echo "kk-payments-config not found in namespace $NAMESPACE (or no access to it)." >&2
  echo "Run infrastructure/provision.sh first." >&2
  exit 1
fi

# A throwaway kustomization on top of the committed overlay pins the image.
# The overlay itself is never edited, so the working tree stays clean.
rm -rf "$WORK"; mkdir -p "$WORK"
{
  echo "apiVersion: kustomize.config.k8s.io/v1beta1"
  echo "kind: Kustomization"
  echo "resources:"
  echo "  - ../../k8s/overlays/$ENVIRONMENT"
  echo "images:"
  echo "  - name: kk-payments"
  if [[ "$IMAGE" == *@* ]]; then
    echo "    newName: ${IMAGE%@*}"
    echo "    digest: ${IMAGE#*@}"
  else
    echo "    newName: ${IMAGE%:*}"
    echo "    newTag: ${IMAGE##*:}"
  fi
  case "$FAULT" in
    none) ;;
    unready-config)
      # Demo fault: blank out a required setting so /ready returns 503 and the
      # new pods never join the Service. An explicit env entry wins over envFrom.
      echo "patches:"
      echo "  - target: {kind: Deployment, name: kk-payments}"
      echo "    patch: |-"
      echo "      - op: add"
      echo "        path: /spec/template/spec/containers/0/env/-"
      echo "        value: {name: DB_HOST, value: \"\"}"
      ;;
    *) echo "unknown fault: $FAULT (expected unready-config)" >&2; exit 2 ;;
  esac
} > "$WORK/kustomization.yaml"

PREVIOUS="$(kubectl -n "$NAMESPACE" get deploy kk-payments -o jsonpath='{.spec.template.spec.containers[0].image}' 2>/dev/null || true)"
log "image    : $IMAGE"
log "previous : ${PREVIOUS:-none (first deploy)}"
log "reason   : $REASON"
[[ "$FAULT" == "none" ]] || log "FAULT INJECTION ACTIVE: $FAULT"

kubectl apply -k "$WORK"
kubectl -n "$NAMESPACE" annotate deploy/kk-payments --overwrite \
  "kubernetes.io/change-cause=$IMAGE | $REASON" >/dev/null

if kubectl -n "$NAMESPACE" rollout status deploy/kk-payments --timeout="$TIMEOUT"; then
  log "rollout complete"
  kubectl -n "$NAMESPACE" get pods -l app=kk-payments -o wide
  exit 0
fi

log "ROLLOUT FAILED: new pods were not Ready within $TIMEOUT"
kubectl -n "$NAMESPACE" get pods -l app=kk-payments -o wide || true
# Show why: the newest pod's conditions and what it logged.
NEWEST="$(kubectl -n "$NAMESPACE" get pods -l app=kk-payments --sort-by=.metadata.creationTimestamp -o name | tail -1)"
if [[ -n "$NEWEST" ]]; then
  kubectl -n "$NAMESPACE" get "$NEWEST" -o jsonpath='{range .status.conditions[*]}{.type}={.status} {.message}{"\n"}{end}' || true
  # Error lines first: with debug logging on, the last lines are only probe requests.
  LOGS="$(kubectl -n "$NAMESPACE" logs "$NEWEST" --tail=200 2>/dev/null || true)"
  if grep -q '"level":"error"' <<<"$LOGS"; then
    grep '"level":"error"' <<<"$LOGS" | tail -3
  else
    tail -5 <<<"$LOGS"
  fi
fi

if [[ -n "$PREVIOUS" ]]; then
  log "rolling back to $PREVIOUS"
  kubectl -n "$NAMESPACE" rollout undo deploy/kk-payments
  kubectl -n "$NAMESPACE" rollout status deploy/kk-payments --timeout="$TIMEOUT"
  log "rollback complete, $ENVIRONMENT is serving the previous version"
else
  log "no previous revision to roll back to"
fi
exit 1
