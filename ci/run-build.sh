#!/usr/bin/env bash
# Starts a run of the kijanikiosk-payments pipeline and follows it until it
# finishes or stops at the production approval gate.
#
#   ci/run-build.sh [log-file]
#   SIMULATE_FAULT=unready-config ci/run-build.sh
#
# It never approves anything: the gate is answered by a person in the Jenkins UI.
set -euo pipefail

JENKINS="${JENKINS:-http://localhost:8080}"
JOB="kijanikiosk-payments"
FAULT="${SIMULATE_FAULT:-none}"
jar="$(mktemp)"; trap 'rm -f "$jar"' EXIT
auth=(-u "admin:$(cat "${HOME}/.kijanikiosk-ci/jenkins_admin_password")" -b "$jar" -c "$jar")
api() { curl -fsS "${auth[@]}" "$@"; }

crumb="$(api "$JENKINS/crumbIssuer/api/json" | jq -r '.crumbRequestField + ":" + .crumb')"

# Runs are serialised. If one is already waiting at the gate, a new run would
# sit in the queue behind it for up to 30 minutes, so say so instead of waiting.
last="$(api "$JENKINS/job/$JOB/api/json?tree=lastBuild%5Bnumber,building%5D")"
if [[ "$(jq -r '.lastBuild.building // false' <<<"$last")" == "true" ]]; then
  running="$(jq -r .lastBuild.number <<<"$last")"
  if api "$JENKINS/job/$JOB/$running/wfapi/pendingInputActions" | jq -e 'length > 0' >/dev/null; then
    echo "#$running is waiting for production approval: $JENKINS/job/$JOB/$running/input"
    echo "Approve or abort it there first. Nothing was queued."
    exit 1
  fi
fi

next="$(api "$JENKINS/job/$JOB/api/json?tree=nextBuildNumber" | jq -r .nextBuildNumber)"
api -H "$crumb" -X POST "$JENKINS/job/$JOB/buildWithParameters?SIMULATE_FAULT=$FAULT" -o /dev/null
echo "Queued $JOB #$next (SIMULATE_FAULT=$FAULT)"

until api "$JENKINS/job/$JOB/$next/api/json?tree=number" >/dev/null 2>&1; do sleep 3; done

state=""
while :; do
  info="$(api "$JENKINS/job/$JOB/$next/api/json?tree=building,result,duration")"
  if [[ "$(jq -r .building <<<"$info")" != "true" ]]; then
    state="finished: $(jq -r .result <<<"$info") after $(( $(jq -r .duration <<<"$info") / 1000 ))s"
    break
  fi
  if api "$JENKINS/job/$JOB/$next/wfapi/pendingInputActions" | jq -e 'length > 0' >/dev/null; then
    state="waiting for production approval at $JENKINS/job/$JOB/$next/input"
    break
  fi
  sleep 5
done
echo "#$next $state"

if [[ -n "${1:-}" ]]; then
  api "$JENKINS/job/$JOB/$next/consoleText" -o "$1"
  echo "Console log saved to $1"
fi
