#!/usr/bin/env bash
# Brings the whole system up from a clean checkout, in dependency order.
# Safe to re-run: every step is idempotent.
#
#   scripts/bootstrap.sh                 Jenkins builds the public repository's main branch
#   scripts/bootstrap.sh --local-repo    Jenkins builds this checkout's current branch
#
#   1. cluster     minikube + trust for the image registry
#   2. secrets     local secret files in ~/.kijanikiosk-ci
#   3. infra       Terraform (namespaces, quota, deployer) then Ansible (config, monitoring)
#   4. delivery    registry, receipt chains and Jenkins (docker compose)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
step() { printf '\n##### %s #####\n' "$*"; }

if [[ "${1:-}" == "--local-repo" ]]; then
  export PIPELINE_REPO_URL="file:///repo"
  export PIPELINE_BRANCH="$(git -C "$ROOT" branch --show-current)"
fi

step "1/4 cluster"
"$ROOT/scripts/bootstrap-cluster.sh"

step "2/4 secrets"
"$ROOT/ci/init-secrets.sh"

step "3/4 infrastructure (Terraform + Ansible)"
"$ROOT/infrastructure/provision.sh"

step "4/4 delivery stack (registry, receipt chains, Jenkins)"
export DOCKER_GID="$(stat -c %g /var/run/docker.sock)"
docker compose -f "$ROOT/ci/docker-compose.yml" up -d --build

echo "waiting for Jenkins ..."
until curl -fs -o /dev/null http://localhost:8080/login; do sleep 5; done

CLUSTER_IP="$(minikube ip)"
cat <<SUMMARY

System is up.

  Jenkins      http://localhost:8080            user admin, password in ~/.kijanikiosk-ci/jenkins_admin_password
  Pipeline     http://localhost:8080/job/kijanikiosk-payments/
               builds ${PIPELINE_REPO_URL:-the public repository} @ ${PIPELINE_BRANCH:-main}
  Prometheus   http://$CLUSTER_IP:30090/alerts
  Staging      http://$CLUSTER_IP:30081/health   (after the first pipeline run)
  Production   http://$CLUSTER_IP:30001/health   (after the first approved run)

Start a run now with ci/run-build.sh, or merge to main and wait for the next poll.
SUMMARY
