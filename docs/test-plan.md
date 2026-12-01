# Peer review test plan

Written before the review session. The reviewer follows the README on their own machine (or on mine, starting from a deleted cluster) without help, and records every point where they had to stop, guess or ask.

| | |
| :--- | :--- |
| System under test | KijaniKiosk delivery pipeline, branch `develop` |
| Reviewer | _name of classmate_ |
| Date | _date of session_ |
| Starting state | Fresh clone. `minikube delete` has been run. No `~/.kijanikiosk-ci` directory. |
| Results | Recorded in [feedback-log.md](feedback-log.md), one row per issue, each raised as a GitHub Issue |

## What the session has to answer

1. Can someone who did not build this get it running from the README alone?
2. Does each success criterion in the [scope document](project-scope.md) hold when someone else runs it?
3. When something is broken on purpose, does the system say so clearly enough for the reviewer to tell what happened?

## Severity scale

| Severity | Meaning |
| :--- | :--- |
| Critical | The reviewer cannot get a working system, or a success criterion fails |
| Major | Works, but only after a step that is not in the README, or the output is misleading |
| Minor | Typo, unclear wording, cosmetic |

## Test cases

Each case has an expected result that can be checked without interpretation. "Pass" means the expected result was seen exactly.

### A. Setup from the README

| ID | Steps | Expected result |
| :--- | :--- | :--- |
| A1 | Check the tools in README section 3 with `--version` | Every listed tool is present. Nothing else is needed later. |
| A2 | Run `scripts/bootstrap.sh` | Finishes without error and prints the URL summary. No prompt that the README did not announce. |
| A3 | Log in to Jenkins with the documented user and password file | Login works. Job `kijanikiosk-payments` exists. |
| A4 | Run `infrastructure/provision.sh` again | Terraform prints `No changes`. All three Ansible hosts show `changed=0`. |
| A5 | Run `scripts/verify-isolation.sh` (after the first pipeline run) | Every line is `PASS`. Exit code 0. |

### B. Pipeline happy path

| ID | Steps | Expected result |
| :--- | :--- | :--- |
| B1 | Start a run with `SIMULATE_FAULT=none` | All Build and Verify stages green. Staging deployed. |
| B2 | Open the console log at *Smoke Test Staging* | Seven `PASS` lines, including `receipt chain: validator -> formatter -> notifier completed`. |
| B3 | Look at the run while it waits | *Approve Production* is paused and asks for a reason. *Production* has not started. |
| B4 | Submit the approval with the reason `ok` | The run fails with a message that a reason of at least 10 characters is required. Production is unchanged. |
| B5 | Start another run, approve with a real reason | Production deploys and *Verify Production* passes. |
| B6 | `kubectl -n default rollout history deployment/kk-payments` | The newest revision's change-cause contains the approver and the reason typed in B5. |
| B7 | Compare `curl <staging>/health` and `curl <production>/health` | Same `version` and `commit`, different `env`. |

### C. Fault handling

| ID | Steps | Expected result |
| :--- | :--- | :--- |
| C1 | In one terminal: `watch -n1 curl -s -o /dev/null -w '%{http_code}' http://$(minikube ip):30081/health`. Start a run with `SIMULATE_FAULT=unready-config`. | The watch shows 200 throughout. The run fails at *Deploy to Staging* after about a minute, printing the pod's `required configuration is missing` log line and `rollback complete`. The gate is not offered. |
| C2 | Start a run with `SIMULATE_FAULT=failing-smoke-test` | *Smoke Test Staging* fails. The log shows staging being returned to the previous image. The gate is not offered. |
| C3 | Run `scripts/demo-receipt-outage.sh` and open the Prometheus alerts page | Payments during the outage return 201 with `receipt: failed`. The alert moves inactive, pending, firing. After recovery a new payment reaches `notified`. |
| C4 | `docker stop kk-registry`, then start a run | The run fails at *Image* with a push error. Staging and production are untouched. (`docker start kk-registry` afterwards.) |

### D. Documentation and repository

| ID | Steps | Expected result |
| :--- | :--- | :--- |
| D1 | Using only the README, find where to change staging's `DB_HOST` and apply it | The reviewer edits `host_vars/staging.yml`, runs `provision.sh`, and `verify-isolation.sh` shows the new value. |
| D2 | Compare `docs/architecture.png` with what `kubectl get all -A` and `docker ps` show | Every running component is on the diagram and every diagram component is running. |
| D3 | `git grep -nE 'password|secret|token' -- . ':!coursework' ':!*.md'` and read the hits | No literal credential values. Only variable names, file paths and the documented emulator constant. |
| D4 | Pick any arrow on the diagram and ask the author what flows across it and where it is configured | The author can name the file. |
| D5 | Read `docs/ai-governance-log.md` and pick one "what it got wrong" item | The commit it cites exists and its diff matches the description. |

## Not covered

- Load and performance. The latency alert is unit-tested but never fired against real traffic.
- A real AWS deployment of the receipt chain.
- Recovery from loss of the cluster node.
