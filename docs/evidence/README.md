# Evidence

Raw output captured on 2026-11-30 while the system was being built and tested. Nothing here is edited. Screenshots of the Jenkins UI for the pipeline demonstration (including the approval gate and the production deploy) are added to this directory after the rehearsal.

| File | Shows |
| :--- | :--- |
| [`build-05-smoke-test-catches-nosuchbucket.log`](build-05-smoke-test-catches-nosuchbucket.log) | First pipeline run. Staging deploys, the smoke test fails on the receipt write, and the gate is skipped. |
| [`build-11-staging-pass-stopped-at-gate.log`](build-11-staging-pass-stopped-at-gate.log) | Seven smoke checks pass, the run pauses at *Approve Production*, is stopped without approval, and reports production unchanged. |
| [`build-12-fault-unready-config.log`](build-12-fault-unready-config.log) | `SIMULATE_FAULT=unready-config`: rollout times out, automatic rollback, gate never offered. |
| [`build-14-fault-failing-smoke-test.log`](build-14-fault-failing-smoke-test.log) | `SIMULATE_FAULT=failing-smoke-test`: smoke test fails, the previous image is redeployed. |
| [`provision-second-run.log`](provision-second-run.log) | Terraform `No changes`, Ansible `changed=0` on all three hosts. |
| [`verify-isolation.log`](verify-isolation.log) | Configuration differences, quota, blocked cross-environment traffic, deployer permissions. |
| [`demo-receipt-outage.log`](demo-receipt-outage.log) | Payments at 201 during a receipt store outage, alert pending then firing, recovery. |

Not yet captured: a run approved through to production. That needs a person at the gate.
