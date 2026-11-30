# KijaniKiosk End-to-End Delivery: Project Scope

**Author:** Jeremy Bosire  |  **Track:** A, Infrastructure-First  |  **Repository:** github.com/Jeremy-Bosire/kijanikiosk-devops-foundation

## Problem statement

At the end of Week 7 a merge to `main` published an npm tarball and stopped. The only running `kk-payments` was one Deployment applied by hand to the `default` namespace from image `1.0.0-cf462db`. Nothing deployed it, nothing tested it after deployment, and nothing watched it. The cost of that gap is measurable in the code that was running: `GET /quote?amount=250` returned 404 for every amount, and no stage, probe or alert reported it. There was no environment in which a release could fail safely before production.

## In scope

1. A `kijani-staging` namespace created by Terraform (with quota and a least-privilege deployer identity) and configured by Ansible, isolated from production by NetworkPolicy.
2. A Jenkins pipeline that deploys every merge to staging, runs a smoke test, and offers a production approval gate only if that test passes.
3. One `kk-payments` Deployment manifest for both environments, with probes, limits and JSON logs, and all differences held in per-environment ConfigMaps.
4. Prometheus with five alert rules on `kk-payments` health signals, committed and unit-tested in the pipeline.
5. The serverless receipt chain (validator, formatter, notifier) triggered by receipt events that staging `kk-payments` writes to `kk-payments-receipts-staging`.

## Out of scope

| Excluded | Reason |
| :--- | :--- |
| Deploying the receipt chain to AWS | No cloud account is available for the project. The chain runs under `serverless-offline` with a local S3 endpoint from the same `serverless.yml`. |
| A real database behind `DB_HOST` | Persistence is a feature of the service, not of its delivery. `DB_HOST` is carried as configuration to prove separation between environments. |
| Alert delivery (Alertmanager, paging) | The requirement is a rule that fires. Routing needs an on-call destination that does not exist for this project. |
| A second cluster for production | One 8 GB machine hosts everything. Isolation is by namespace, quota, RBAC and NetworkPolicy instead. |

## Success criteria

Each is shown in the live demo by the command or screen named.

| # | Criterion | Shown by |
| :-- | :--- | :--- |
| 1 | A merge to `main` starts a run within 2 minutes with no manual step, and staging passes 7 of 7 smoke checks including the receipt chain. | Jenkins stage view and console |
| 2 | The approval gate appears only after the smoke test passes, refuses a reason under 10 characters, and the approver and reason appear in `kubectl rollout history`. | Jenkins input screen, then the command |
| 3 | Staging and production run the same image digest from the same manifest with different `DB_HOST`, and pods cannot reach the other environment. | `scripts/verify-isolation.sh`: all PASS |
| 4 | A release with broken configuration is rolled back automatically, staging returns 200 throughout, and the gate is never offered. | Run with `SIMULATE_FAULT=unready-config` |
| 5 | With the receipt store down, payments still return 201 and `KkPaymentsReceiptWritesFailing` is firing within 2 minutes. | `scripts/demo-receipt-outage.sh` and Prometheus |
| 6 | Re-running the infrastructure code changes nothing: Terraform `No changes`, Ansible `changed=0` on every host. | `infrastructure/provision.sh` |

## Architecture

`docs/architecture.png`, submitted with this page. Every arrow is labelled with what crosses it. The diagram is generated from `docs/tools/architecture.py`, so it changes in the same pull request as the system.
