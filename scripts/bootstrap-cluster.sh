#!/usr/bin/env bash
# Starts the local Kubernetes cluster and lets it pull from the pipeline's
# image registry. Safe to re-run.
#
#   scripts/bootstrap-cluster.sh
set -euo pipefail

PROFILE="${MINIKUBE_PROFILE:-minikube}"
# The registry container (ci/docker-compose.yml) listens on the host's address
# on the minikube Docker network.
REGISTRY="${KK_REGISTRY_PULL:-192.168.49.1:5000}"

for tool in minikube kubectl docker; do
  command -v "$tool" >/dev/null || { echo "ERROR: $tool is not installed" >&2; exit 1; }
done

if minikube -p "$PROFILE" status --format '{{.Host}}' 2>/dev/null | grep -q Running; then
  echo "cluster '$PROFILE' is already running"
else
  # 2560 MB / 2 CPUs runs both environments plus Prometheus on a 8 GB laptop.
  minikube -p "$PROFILE" start --driver=docker --container-runtime=containerd \
    --memory="${MINIKUBE_MEMORY:-2560}" --cpus="${MINIKUBE_CPUS:-2}"
fi

# The registry is plain HTTP. containerd needs an explicit hosts entry to pull
# from it; this is the per-registry equivalent of --insecure-registry and can
# be applied to a cluster that already exists.
minikube -p "$PROFILE" ssh -- "sudo mkdir -p /etc/containerd/certs.d/$REGISTRY && \
  printf 'server = \"http://$REGISTRY\"\n\n[host.\"http://$REGISTRY\"]\n  capabilities = [\"pull\", \"resolve\"]\n  skip_verify = true\n' \
  | sudo tee /etc/containerd/certs.d/$REGISTRY/hosts.toml >/dev/null"
echo "cluster trusts registry $REGISTRY"

kubectl --context "$PROFILE" wait --for=condition=Ready node --all --timeout=120s
