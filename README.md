# KijaniKiosk DevOps Foundation

End-to-end delivery for `kk-payments`, the KijaniKiosk payments service: infrastructure as code, a pipeline that deploys to staging on every merge, a human approval gate in front of production, monitoring with alert rules, and a serverless receipt chain.

This is the Track A (infrastructure-first) capstone. Everything runs on one Linux machine with Docker and minikube. There is no cloud account involved.

## Capstone deliverables

Everything submitted for the capstone is in this repository. The table follows the numbering of the submission brief.

| # | Deliverable | Where | Status |
| :-- | :--- | :--- | :--- |
| 1 | Project scope and architecture diagram | [docs/project-scope.pdf](docs/project-scope.pdf) ([source](docs/project-scope.md)), [docs/architecture.png](docs/architecture.png) | Complete |
| 2 | Working repository | This repository. Start at [Setup](#4-setup). | Complete. Production has not yet been released through the approval gate. |
| 3 | Pipeline demonstration | Run logs in [docs/evidence/](docs/evidence/): staging deploy and smoke test, a run stopped at the approval gate, both injected faults, the outage demo | Logs only. The recording of an approved run through to production is still to be added. |
| 4 | Peer feedback log | [docs/feedback-log.md](docs/feedback-log.md), written against [docs/test-plan.md](docs/test-plan.md). [GitHub Issues](https://github.com/Jeremy-Bosire/kijanikiosk-devops-foundation/issues) | Six self-review findings with commits. The peer session is still to be recorded. |
| 5 | Slide deck | [docs/slides/kijanikiosk-capstone-slides.pdf](docs/slides/kijanikiosk-capstone-slides.pdf) ([source](docs/slides/slides.html)) | Complete |
| 6 | Reflection | [docs/reflection.md](docs/reflection.md) | Working notes. The reflection is written after the live demo. |

Supporting documents:

| | |
| :--- | :--- |
| AI governance log | [docs/ai-governance-log.md](docs/ai-governance-log.md) |
| Alert runbook | [docs/runbook.md](docs/runbook.md) |
| Demo script | [docs/demo-script.md](docs/demo-script.md) |

## Contents

1. [Overview](#1-overview)
2. [Architecture](#2-architecture)
3. [Prerequisites](#3-prerequisites)
4. [Setup](#4-setup)
5. [Using the pipeline](#5-using-the-pipeline)
6. [Testing and fault handling](#6-testing-and-fault-handling)
7. [Repository structure](#7-repository-structure)
8. [Configuration and secrets](#8-configuration-and-secrets)
9. [Troubleshooting](#9-troubleshooting)
10. [Known gaps](#10-known-gaps)
11. [Contributing](#11-contributing)

## 1. Overview

Before this project, a merge produced an npm tarball in Nexus and nothing else. The only running `kk-payments` was a Deployment applied by hand in Week 7. There was no staging environment, no probes and no alerting, and `GET /quote?amount=250` returned 404 for every input without anything noticing.

What exists now:

| Layer | What it does | Where |
| :--- | :--- | :--- |
| Infrastructure | Terraform creates the `kijani-staging` namespace, its quota, and a least-privilege deployer identity. Ansible configures each environment (ConfigMap, Secret, NetworkPolicy) and installs Prometheus. | [`infrastructure/`](infrastructure/) |
| Delivery | Jenkins builds one image per commit, deploys it to staging, smoke-tests it, waits for a named approver with a reason, then deploys the same image digest to production. | [`Jenkinsfile`](Jenkinsfile), [`ci/`](ci/), [`scripts/`](scripts/) |
| Runtime | `kk-payments` on Kubernetes with JSON logs, liveness and readiness probes, resource limits, and all configuration from the environment. One Deployment manifest for both environments. | [`services/kk-payments/`](services/kk-payments/), [`k8s/`](k8s/) |
| Intelligence | Prometheus scrapes both environments and evaluates five alert rules that are unit-tested in the pipeline. AI-assisted work is recorded in the governance log. | [`monitoring/`](monitoring/), [`docs/ai-governance-log.md`](docs/ai-governance-log.md) |
| Receipt chain | Each accepted payment writes a receipt event to an S3 bucket. Three functions (validator, formatter, notifier) run off bucket events. | [`serverless/receipt-chain/`](serverless/receipt-chain/) |

Environments:

| | Staging | Production |
| :--- | :--- | :--- |
| Namespace | `kijani-staging` | `default` |
| URL | `http://<cluster-ip>:30081` | `http://<cluster-ip>:30001` |
| Replicas | 1 | 2 |
| `DB_HOST` | `payments-db.staging.kijanikiosk.internal` | `payments-db.prod.kijanikiosk.internal` |
| Receipts bucket | `kk-payments-receipts-staging` | `kk-payments-receipts-production` |
| Deployed | automatically, on every merge to `main` | after approval, same image digest |

`<cluster-ip>` is the output of `minikube ip`, normally `192.168.49.2`.

## 2. Architecture

![Architecture](docs/architecture.png)

How a change reaches production:

1. A pull request is merged to `main` on GitHub.
2. Jenkins polls the repository every two minutes and starts a run.
3. **Build and Verify**: lint, then in parallel unit tests (service and receipt chain), `npm audit`, `promtool` rule tests and a manifest render check. One image is built, tagged `<semver>-<git-sha>` and pushed to the local registry.
4. **Staging**: `scripts/deploy.sh` applies the staging overlay with that image's digest and waits for the rollout. `scripts/smoke-test.sh` then exercises the public API, including a payment whose receipt must travel through the whole receipt chain.
5. **Approve Production**: only reached if the smoke test passed. The approver must enter a reason of at least 10 characters.
6. **Production**: the same digest is deployed to `default` and verified with the same smoke test. The approver and reason are archived as `approval-record.json` and written to the Deployment's change-cause.

How a payment produces a receipt:

1. `POST /payments` prices the payment and writes `rcpt_<uuid>.json` to `kk-payments-receipts-<env>`.
2. The bucket event invokes `kk-receipt-validator`, which copies valid receipts to `kk-receipts-validated-<env>` and invalid ones to `kk-receipts-rejected-<env>`.
3. `kk-receipt-formatter` renders the receipt text into `kk-receipts-formatted-<env>`.
4. `kk-notifier` records the (simulated) SMS send in `kk-notifications-<env>`.
5. `GET /payments/<id>/receipt` on `kk-payments` reads that record and returns `notified`.

## 3. Prerequisites

A Linux host with about 8 GB of RAM. The addresses used here (`192.168.49.x`) are the Docker bridge that minikube creates, which is only routable from the host on Linux.

| Tool | Tested with | Used for |
| :--- | :--- | :--- |
| Docker Engine + Compose plugin | 29.9 | everything; your user must be in the `docker` group |
| minikube | 1.39 | the Kubernetes cluster (docker driver, containerd) |
| kubectl | 1.37 | cluster access |
| Terraform | 1.17 (needs 1.10 or newer) | namespaces, quota, deployer identity |
| jq, curl, git, bash | any recent | scripts |

Ansible does not need to be installed. `infrastructure/provision.sh` runs the playbook from a toolbox image when `ansible-playbook` is not on the PATH. Node.js is only needed if you want to run the service or its tests outside Docker (Node 22).

Ports that must be free on the host: `8080` (Jenkins) and `5000` (registry) on localhost.

## 4. Setup

From a clean checkout:

```bash
git clone https://github.com/Jeremy-Bosire/kijanikiosk-devops-foundation.git
cd kijanikiosk-devops-foundation
scripts/bootstrap.sh
```

`bootstrap.sh` runs four idempotent steps and prints the URLs at the end. The first run takes 10 to 15 minutes, mostly image downloads.

| Step | Script | Result |
| :--- | :--- | :--- |
| 1. Cluster | `scripts/bootstrap-cluster.sh` | minikube running and able to pull from the local registry |
| 2. Secrets | `ci/init-secrets.sh` | secret files in `~/.kijanikiosk-ci` (mode 600, outside the repository) |
| 3. Infrastructure | `infrastructure/provision.sh` | Terraform apply, generated Ansible inventory, playbook run, Prometheus verified |
| 4. Delivery stack | `docker compose -f ci/docker-compose.yml up -d --build` | registry, two receipt chains, Jenkins |

Jenkins is at <http://localhost:8080>. The user is `admin` and the password is in `~/.kijanikiosk-ci/jenkins_admin_password`.

By default the pipeline builds the `main` branch of the public GitHub repository. To build commits from your checkout before pushing them, run `scripts/bootstrap.sh --local-repo` instead: Jenkins then builds the branch you have checked out, from a read-only mount of this directory.

Check the result:

```bash
kubectl get ns kijani-staging monitoring kijani-ci
scripts/verify-isolation.sh
```

To prove the infrastructure layer is reproducible, run `infrastructure/provision.sh` a second time. Terraform must print `No changes` and every Ansible host must report `changed=0`.

To tear down: `docker compose -f ci/docker-compose.yml down`, then `infrastructure/provision.sh destroy`, then `minikube delete`.

## 5. Using the pipeline

**Start a run.** Merge a pull request to `main`. Jenkins picks it up within two minutes. To start one immediately, use *Build with Parameters* on the [kijanikiosk-payments job](http://localhost:8080/job/kijanikiosk-payments/) and leave `SIMULATE_FAULT` on `none`.

**Watch it.** The stage view shows Build and Verify, Staging, Approve Production and Production. A run reaches the gate in about 90 seconds once images are cached.

**Approve it.** When *Approve Production* is waiting, open the run, choose *Paused for Input*, type the reason and click *Deploy to production*. A reason shorter than 10 characters fails the run and nothing is deployed. If nobody approves within 30 minutes the run ends as aborted and production is left unchanged. Runs are serialised, so a run waiting at the gate holds back the next one.

**See what was released and why.**

```bash
kubectl -n default rollout history deployment/kk-payments
curl -s http://$(minikube ip):30001/health
```

The change-cause of each revision carries the image digest, build number, approver and reason. The same record is attached to the Jenkins run as `approval-record.json`.

**Roll back by hand.** `scripts/deploy.sh production <previous-image-ref> --reason "why"`. The previous image reference is in the rollout history.

**Change environment configuration.** Edit `infrastructure/ansible/host_vars/<environment>.yml` and run `infrastructure/provision.sh`. Ansible updates the ConfigMap and restarts the pods only if something changed.

## 6. Testing and fault handling

| What | Command | Runs in the pipeline |
| :--- | :--- | :--- |
| Service unit tests (20) | `cd services/kk-payments && npm ci && npm test` | yes |
| Receipt chain unit tests (13) | `cd serverless/receipt-chain && node --test test/*.test.js` | yes |
| Lint | `cd services/kk-payments && npm run lint` | yes |
| Dependency audit | `cd services/kk-payments && npm audit --omit=dev --audit-level=high` | yes |
| Alert rule tests | `docker run --rm --entrypoint promtool -v "$PWD/monitoring:/m" -w /m prom/prometheus:v3.5.0 test rules alert-rules.test.yml` | yes |
| Smoke test of an environment | `scripts/smoke-test.sh http://$(minikube ip):30081 staging` | yes, after each deploy |
| Environment isolation | `scripts/verify-isolation.sh` | no |

Three deliberate faults can be run on demand:

| Fault | How to trigger | What should happen |
| :--- | :--- | :--- |
| Release with broken configuration | Build with `SIMULATE_FAULT=unready-config` | New pods report 503 on `/ready` and never join the Service. After 60 seconds the rollout is undone. Staging keeps serving the old version the whole time. The run fails before the smoke test and the gate is never offered. |
| Release that fails verification | Build with `SIMULATE_FAULT=failing-smoke-test` | The release deploys, the smoke test fails, and the pipeline redeploys the image that was running before. The gate is never offered. |
| Receipt store outage | `scripts/demo-receipt-outage.sh` | Payments still return 201 with `receipt.status: failed`. `KkPaymentsReceiptWritesFailing` goes pending and then firing in about 90 seconds. After the store returns, new receipts complete the chain. |

Alerts are visible at `http://$(minikube ip):30090/alerts`. What each alert means and what to do about it is in [docs/runbook.md](docs/runbook.md).

## 7. Repository structure

```
.
├── Jenkinsfile                     delivery pipeline
├── README.md
├── services/
│   └── kk-payments/                the service: src/, test/, Dockerfile
├── serverless/
│   └── receipt-chain/              serverless.yml, three functions, tests, local runtime image
├── k8s/
│   ├── base/                       the one Deployment and Service
│   └── overlays/
│       ├── staging/                namespace, replicas, NodePort for staging
│       └── production/             namespace, replicas, NodePort for production
├── infrastructure/
│   ├── provision.sh                Terraform -> inventory -> Ansible
│   ├── terraform/                  namespaces, quota, limit range, deployer identity
│   │   └── modules/environment/
│   └── ansible/                    site.yml, host_vars per environment
│       └── roles/
│           ├── environment/        ConfigMap, Secret, NetworkPolicy
│           └── monitoring/         Prometheus and kube-state-metrics
├── monitoring/
│   ├── alert-rules.yml             the five alert rules
│   └── alert-rules.test.yml        promtool unit tests for them
├── ci/
│   ├── docker-compose.yml          registry, receipt chains, Jenkins
│   ├── init-secrets.sh
│   ├── run-build.sh                trigger a run and save its console log
│   └── jenkins/                    image, plugins, configuration as code
├── scripts/
│   ├── bootstrap.sh                bring everything up
│   ├── bootstrap-cluster.sh
│   ├── deploy.sh                   deploy one image to one environment, roll back on failure
│   ├── smoke-test.sh
│   ├── verify-isolation.sh
│   └── demo-receipt-outage.sh
├── docs/                           scope, diagram, governance log, test plan, feedback log, runbook, slides
└── coursework/                     Weeks 3 to 7 deliverables, kept for history
```

Naming: directories and files are lowercase with hyphens. Kubernetes objects, buckets and functions are prefixed `kk-`. Anything that exists per environment ends in the environment name.

## 8. Configuration and secrets

Nothing secret is committed. Secret files live in `~/.kijanikiosk-ci` and reach their consumers as Docker secrets or Kubernetes Secrets.

| File in `~/.kijanikiosk-ci` | Created by | Consumer |
| :--- | :--- | :--- |
| `jenkins_admin_password` | `ci/init-secrets.sh` (random) | Jenkins admin login |
| `kk_deployer_kubeconfig` | Terraform | Jenkins file credential `kk-deployer-kubeconfig` |
| `receipts_s3_access_key_id`, `receipts_s3_secret_access_key` | `ci/init-secrets.sh` | Ansible, which writes the `kk-payments-receipts` Secret |

The two receipt store values default to `S3RVER`. That is the fixed key pair of the local S3 emulator and is public, not a secret. It is still delivered through secret files so that pointing an environment at real AWS means replacing two files and nothing else.

`kk-payments` reads these environment variables:

| Variable | Source | Meaning |
| :--- | :--- | :--- |
| `APP_ENV` | ConfigMap | `staging` or `production`; stamped on receipts and checked by the validator |
| `DB_HOST`, `DB_PORT`, `DB_NAME` | ConfigMap | database address. No connection is opened yet (see Known gaps); the values demonstrate configuration separation and `DB_HOST` is required for readiness |
| `RECEIPTS_BUCKET`, `NOTIFICATIONS_BUCKET` | ConfigMap | where receipt events are written and delivery records are read |
| `S3_ENDPOINT` | ConfigMap | set for the local emulator, unset on AWS |
| `LOG_LEVEL` | ConfigMap | `debug` in staging, `info` in production |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Secret | receipt store credentials |

Where each kind of setting lives:

| To change | Edit |
| :--- | :--- |
| A value that differs per environment | `infrastructure/ansible/host_vars/<environment>.yml` |
| Quota, namespaces, deployer permissions | `infrastructure/terraform/terraform.tfvars` and `modules/environment/` |
| Probes, resources, security context | `k8s/base/deployment.yaml` |
| Replicas or NodePort of one environment | `k8s/overlays/<environment>/kustomization.yaml` |
| Alert thresholds | `monitoring/alert-rules.yml` (and its test file) |
| Which repository and branch Jenkins builds | `PIPELINE_REPO_URL`, `PIPELINE_BRANCH` when starting the compose stack |

## 9. Troubleshooting

| Symptom | Cause and fix |
| :--- | :--- |
| `provision.sh`: cluster context is not reachable | minikube is stopped. Run `scripts/bootstrap-cluster.sh`. |
| Pods stuck in `ImagePullBackOff` after `minikube delete` | The new cluster does not trust the registry yet. Run `scripts/bootstrap-cluster.sh`. |
| Smoke test: `payment accepted but the receipt event was not stored` | The receipt chain container for that environment is down. `docker ps` and `docker compose -f ci/docker-compose.yml up -d`. |
| Smoke test: `receipt chain did not finish` | The emulator is up but a function failed. `docker logs kk-receipts-staging` shows one JSON line per function per receipt. |
| Jenkins cannot run `docker` | The docker socket's group id differs from the default. Start the stack through `scripts/bootstrap.sh`, which exports `DOCKER_GID`. |
| Deploy stage: `kk-payments-config not found` | Ansible has not configured that namespace. Run `infrastructure/provision.sh`. |
| Runs start every two minutes with no new commit | Jenkins polls with the SCM settings of the last successful run. If the Jenkins volume holds a successful run from an older branch and no run has been approved since, every poll reports a change. Approve one run through to production. A fresh Jenkins volume does not have the problem. |
| A run sits in the queue | Another run is waiting at the approval gate. Approve or abort it. |
| Compose fails with `network minikube not found` | The cluster has never been started on this host. Run `scripts/bootstrap-cluster.sh` first. |

Useful commands:

```bash
kubectl -n kijani-staging logs deploy/kk-payments | jq -c 'select(.level != "debug")'
docker logs kk-receipts-staging 2>&1 | grep '"service"'
kubectl -n kijani-staging describe resourcequota environment-quota
```

## 10. Known gaps

What stands between this and a production system, and what would close each gap:

| Gap | Remediation |
| :--- | :--- |
| The receipt chain runs under `serverless-offline` with a local S3 emulator. It has never been deployed to AWS. | `serverless deploy --stage staging` with real buckets, replace the two secret files with IAM credentials (or IRSA), unset `S3_ENDPOINT`. |
| Alerts fire in Prometheus but are not sent anywhere. | Add Alertmanager with a route for `severity: critical` to an on-call channel. |
| Prometheus data is on an `emptyDir` and is lost when the pod restarts. | A PersistentVolumeClaim, or remote write to a managed store. |
| The registry is plain HTTP with no authentication, reachable only from the host and the cluster network. Tags can be overwritten. | TLS and credentials, or a registry with immutable tags. The pipeline already deploys by digest. |
| `kk-payments` opens no database connection. Payments are priced and receipted but not persisted. | Add the database, move its password to a Secret, and extend `/ready` to check connectivity. |
| The deployer uses a long-lived ServiceAccount token. | Run the Jenkins agent in the cluster with a projected token, or rotate the token on a schedule. |
| Staging and production share one cluster and one node. | A separate production cluster. The overlays and the Terraform module already take the environment as input. |
| The image is not scanned and not signed. | Add a Trivy scan stage and sign the digest with cosign before the staging deploy. |
| One Jenkins controller builds on its own executors and mounts the Docker socket. | Ephemeral build agents without socket access (Kaniko or BuildKit rootless). |
| Phone numbers are masked in logs and delivery records but stored in clear in the receipt, validated and formatted buckets. | Bucket encryption and a lifecycle rule that expires intermediate objects, or pass a token instead of the number. |
| Egress from the pods is unrestricted. | Extend the NetworkPolicy with egress rules for DNS and the receipt store only. |

## 11. Contributing

- Branch from `develop` as `feature/<topic>` or `fix/<topic>`. Do not commit to `main` or `develop` directly.
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org): `type(scope): summary`, with the reason in the body. Types in use: `feat`, `fix`, `docs`, `test`, `refactor`, `build`, `chore`.
- Open a pull request into `develop`. Reference the GitHub issue it closes (`Closes #12`).
- `develop` is merged to `main` by pull request when it is ready to release. That merge is what starts the pipeline.
- Before pushing: `npm run lint && npm test` in `services/kk-payments`, and `scripts/bootstrap.sh --local-repo` if you changed the pipeline, the manifests or the scripts, so Jenkins runs your branch first.
- If you used an AI tool for part of a change, add an entry to [docs/ai-governance-log.md](docs/ai-governance-log.md) in the same pull request.
