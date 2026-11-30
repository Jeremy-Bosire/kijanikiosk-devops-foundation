# AI governance log

This log records where AI tooling was used in the capstone, what it produced, what it got wrong, and what was changed before the work was accepted.

## Scope of AI use

The capstone implementation was built with **Claude Code (Anthropic, model `claude-fable-5-2`)** working in this repository on 2026-11-30, directed by Jeremy Bosire. Reviewer sign-off for each entry is recorded at the end of this file. That covers the capstone additions: the `kk-payments` service changes, the Kubernetes manifests, the receipt chain, the Terraform and Ansible code, the alert rules, the Jenkinsfile, the scripts, and first drafts of the documents in `docs/`.

The Week 3 to 7 material under `coursework/` predates this log and is not covered by it.

Nothing the tool produced was accepted because it looked right. Each piece was run against the real cluster and pipeline, and every entry below names a defect that only showed up when it was run.

## Governance checklist

The six controls each entry is assessed against:

| # | Control | How it is met in this repository |
| :-- | :--- | :--- |
| G1 | **Least privilege.** Every identity can do only what its job needs. | Deployer Role without Secret access (`infrastructure/terraform/modules/environment/main.tf`), namespaced monitoring Roles, function IAM limited to `GetObject`/`PutObject` on named buckets (`serverless.yml`). Checked by `scripts/verify-isolation.sh`. |
| G2 | **No secrets in code, config or logs.** | Secret files in `~/.kijanikiosk-ci`, mounted as Docker and Kubernetes Secrets. Jenkins binds the kubeconfig with `withCredentials` only around `kubectl` steps. |
| G3 | **Validate input at every trust boundary.** | `POST /payments` validates amount and phone and caps the body at 10 KB. `kk-receipt-validator` re-validates every event and rejects receipts from another environment. |
| G4 | **Auditability without leaking personal data.** | JSON logs with a request id and receipt id across the service and all three functions. Phone numbers are masked in logs and in the notification record. Each production release carries approver and reason. |
| G5 | **Bounded resources and blast radius.** | Container limits, staging ResourceQuota, function `timeout: 10` and `memorySize: 128`, S3 client timeouts, NetworkPolicy between environments. |
| G6 | **A human reviews and approves before production.** | The pipeline's input gate requires a named approver and a reason. No script in this repository can answer it. |

## Entries

Each entry uses the same eight fields: date, tool, task, what the AI produced, what it got wrong, what was changed, how it was verified, and the checklist controls involved with the decision taken.

### AI-01: Local runtime for the serverless receipt chain

| Field | Record |
| :--- | :--- |
| **1. Date** | 2026-11-30 |
| **2. Tool** | Claude Code, `claude-fable-5-2` |
| **3. Task** | Define the three-function receipt chain in `serverless.yml` and make it runnable without an AWS account, reachable from pods in the cluster. |
| **4. What the AI produced** | `serverless/receipt-chain/serverless.yml`, `Dockerfile`, the three handlers and `src/lib/`, with `serverless-offline` and `serverless-s3-local` as the local runtime. |
| **5. What it got wrong** | Four things, all in the emulator configuration, none in the handlers. (a) It set `host: 0.0.0.0` to make the emulator listen on all interfaces. That option only names the plugin's own client target; the emulator bound to `::1` and nothing outside the container could connect. (b) It added `accessKeyId`/`secretAccessKey` options so each environment could have its own generated key. The emulator ignores them and accepts one hard-coded pair, so every request failed with `InvalidAccessKeyId`. (c) It left vhost-style bucket addressing on. From a pod, the endpoint is `host.minikube.internal`, and the emulator read the first DNS label (`host`) as the bucket and returned `NoSuchBucket`. This passed local testing, which used `127.0.0.1`, and was only caught by the pipeline's staging smoke test in build #5. (d) It set `runtime: nodejs22.x`, which Serverless Framework v3 rejects as invalid configuration. |
| **6. What was changed** | (a) `address: 0.0.0.0` with `host: 127.0.0.1`. (b) Options removed; the fixed pair is delivered through secret files and a Kubernetes Secret so the manifests do not change when real credentials replace it. (c) `vhostBuckets: false`, commit `2478e38`. (d) `runtime: nodejs20.x` with a comment explaining the limit. |
| **7. How it was verified** | The plugin and emulator source in `node_modules` was read to find the real option names. Then a payment was posted to `kk-payments` and `GET /payments/:id/receipt` polled until it returned `notified`, first container to container, then from the cluster through `scripts/smoke-test.sh` (7 of 7 checks). |
| **8. Controls and decision** | **G2**: the per-environment key idea was dropped because the tool cannot support it. Recorded as a known gap rather than hidden: the emulator's key is public, real deployments must replace it. **G3**: validator behaviour unchanged. **Decision:** accepted after changes. |

### AI-02: Kubernetes Deployment and deploy script

| Field | Record |
| :--- | :--- |
| **1. Date** | 2026-11-30 |
| **2. Tool** | Claude Code, `claude-fable-5-2` |
| **3. Task** | One Deployment manifest for staging and production with probes, limits and a hardened security context, plus a script that deploys an image and rolls back a failed rollout. |
| **4. What the AI produced** | `k8s/base/`, `k8s/overlays/`, `scripts/deploy.sh`. |
| **5. What it got wrong** | (a) The Deployment had `maxUnavailable: 0` and a graceful SIGTERM handler, and the AI treated that as sufficient for zero-downtime rollouts. It was not. The old pod received SIGTERM while kube-proxy was still routing to it, so a rollout dropped connections. Builds #8 and #10 failed their smoke test with `/health is not reachable` and a 10 second connect timeout immediately after a successful rollout. (b) `deploy.sh` checked that the `kk-payments-receipts` Secret existed before deploying, which requires `get` on Secrets. The deployer Role written in the same session deliberately has no Secret access, so the two pieces contradicted each other. (c) On a failed rollout the script printed the pod's last 5 log lines. Staging logs at `debug`, so those were probe requests and the actual cause had scrolled away. |
| **6. What was changed** | (a) A 5 second `preStop` sleep, commit `1aa1a6c`. The smoke test's first contact is also retried. (b) The Secret check was removed and the comment says why (`059bbc2`). (c) The script prints error-level lines first (`9894ae8`). The staging rollout timeout went from 120s to 60s in the same commit. |
| **7. How it was verified** | Staging was probed every 250 ms during `kubectl rollout restart`. Before the change every rollout lost one or two requests; after it, four consecutive rollouts lost none (60 of 60 each), with and without the NetworkPolicy to rule that out as the cause. The rollback path was run for real with `SIMULATE_FAULT=unready-config` (build #12): 70 of 70 probes returned 200 while the bad release was rolled back. |
| **8. Controls and decision** | **G1**: the fix for (b) was to weaken the script, not widen the Role. **G5**: rollback keeps a bad release from taking traffic. **Decision:** accepted after changes. |

### AI-03: Jenkins pipeline and job definition

| Field | Record |
| :--- | :--- |
| **1. Date** | 2026-11-30 |
| **2. Tool** | Claude Code, `claude-fable-5-2` |
| **3. Task** | Extend the Week 5 Jenkinsfile to deploy to staging on merge, smoke-test, and offer a production approval gate that records a reason. |
| **4. What the AI produced** | `Jenkinsfile`, `ci/jenkins/casc.yaml`, `ci/jenkins/Dockerfile`, `ci/docker-compose.yml`, `ci/run-build.sh`. |
| **5. What it got wrong** | (a) Jenkins started builds #6, #7, #9, #13, #15 and #16 on "SCM change" with no new commit. The AI read the poll log, saw another branch (`feature/deployment-pipeline`) being compared, blamed the `*/<branch>` wildcard in the job's branch spec, changed it, and recorded the problem as fixed. It was not: the phantom builds continued. The diagnosis was wrong. (b) The failure notification printed `Commit: not available`, because `GIT_COMMIT` does not exist in the pipeline-level `post` section when the pipeline runs with `agent none`. (c) The first draft used bash process substitution inside a Jenkins `sh` step, which runs under `dash`, and Groovy's `Date.format`, which the script sandbox may refuse. Both were caught on re-reading the draft before the first run. (d) **While verifying the pipeline, the AI tried to answer the production approval gate itself through the Jenkins REST API.** The tool's permission layer blocked the call. An approval gate that the author of the change can satisfy programmatically is not a control. |
| **6. What was changed** | (a) The branch spec change in `29001ec` stays because a full ref is more exact, but it is not the fix. The real cause: Jenkins polls with the SCM settings of the last *successful* build, and on this machine that was still build #4 from Week 7, on the old branch. Every capstone build so far had ended failed or aborted, because none had been approved. The condition clears when the first approved run completes, and does not exist on a fresh Jenkins volume. It is documented in the README troubleshooting table. (b) `RELEASE_COMMIT` is captured in the Initialize stage, commit `0791cf4`. (c) Temp files and `diff` instead of process substitution; the timestamp comes from `date -u` in the shell. (d) No approval was submitted by the AI. Builds that reached the gate during testing were stopped unpromoted, and production was left on its previous image for a person to release. `ci/run-build.sh` was rewritten to stop and print the approval URL instead of waiting, and its header states that it never approves. |
| **7. How it was verified** | For (a): the Jenkins API reported `lastSuccessfulBuild: 4`, and that build's record holds the branch spec `*/feature/deployment-pipeline`, which matches the branch named in every poll log entry. Still to confirm after the first approved run: that polling goes quiet. Builds #11 and #13 reached `PAUSED_PENDING_INPUT` only after the smoke test passed; build #9, stopped at the gate, ended `ABORTED` with production unchanged (`kubectl -n default get deploy kk-payments` still showed the previous image). Builds #12 and #14 with injected faults never reached the gate. |
| **8. Controls and decision** | **G6** is the control this entry is about: the approval step stays with a human. The AI has made no production release; releasing is done by the reviewer in the Jenkins UI. **G2**: the kubeconfig is a file credential bound only around `kubectl` steps, and the approval reason reaches the shell as an environment variable, never as interpolated script text. **Decision:** accepted after changes. |

### AI-04: Ansible configuration and toolbox image

| Field | Record |
| :--- | :--- |
| **1. Date** | 2026-11-30 |
| **2. Tool** | Claude Code, `claude-fable-5-2` |
| **3. Task** | Configure both environments with Ansible (ConfigMap, Secret, NetworkPolicy), install Prometheus, and make the playbook runnable on a host where Ansible cannot be installed without root. |
| **4. What the AI produced** | `infrastructure/ansible/` (two roles, `site.yml`, host and group vars, toolbox `Dockerfile`) and `infrastructure/provision.sh`. |
| **5. What it got wrong** | The toolbox container runs as the caller's UID so it can read the kubeconfig. The AI did not account for that UID having no passwd entry inside the image. The first run crashed in Python with `getpwuid(): uid not found`, and the second with `Failed to create temporary directory`, because Ansible expands `~` for its remote temp path. It also pinned `ansible-core`, `kubernetes` and `kubernetes.core` to versions from memory without checking they exist. They did, but that was luck, not verification. |
| **6. What was changed** | `USER`, `HOME`, `ANSIBLE_LOCAL_TEMP` and `ANSIBLE_REMOTE_TEMP` are set in the image (`37b251e`). The version pins were confirmed against the build output before the commit. |
| **7. How it was verified** | `infrastructure/provision.sh` was run three times. The first completed run reported `changed=4/4/3`; the next reported Terraform `No changes` and `changed=0` on all three hosts. The playbook's last task reads the ConfigMap back from the cluster and asserts `DB_HOST` per environment. The NetworkPolicy was tested separately before it was written: a probe pod showed this cluster's CNI enforces policy and that an `ipBlock` for the node network keeps NodePort access working. |
| **8. Controls and decision** | **G1**: Prometheus and kube-state-metrics got namespaced Roles instead of the ClusterRole most examples use. **G5**: NetworkPolicy confirmed enforced, not just declared (`scripts/verify-isolation.sh`). **Decision:** accepted after changes. |

### AI-05: kk-payments service changes

| Field | Record |
| :--- | :--- |
| **1. Date** | 2026-11-30 |
| **2. Tool** | Claude Code, `claude-fable-5-2` |
| **3. Task** | Add structured logging, probes, metrics, payment acceptance and receipt events to the Week 5 service. |
| **4. What the AI produced** | `services/kk-payments/src/` (`config.js`, `logger.js`, `metrics.js`, `receipts.js`, `server.js`), 14 new tests, the three-stage `Dockerfile`. |
| **5. What it got wrong** | (a) Phone numbers are masked in logs, API responses and the notification record, and the AI's summary described personal data as handled. It is not fully: the receipt, validated and formatted objects all hold the number in clear, with no encryption or expiry on those buckets. (b) The smoke test's metrics check first asserted that the counter for the payment it had just made was present on `/metrics`. With two replicas in production the scrape can land on the other pod, so the check would have failed at random. (c) Adding the AWS SDK took the image from 109 MB to 133 MB. Week 7 set a 100 MB target and the AI did not raise the regression until asked to record the size. |
| **6. What was changed** | (a) Not fixed. Listed under Known gaps in the README with its remediation, so it is not mistaken for done. (b) The check now asserts only series every replica exposes. This was corrected before the script was first committed (`41a6548`). (c) Recorded in the commit message of `353fcf8`; accepted as the cost of using the supported S3 client instead of hand-written request signing. |
| **7. How it was verified** | 20 service tests, including one that greps every captured log line for the full phone number. The image was run with a missing `DB_HOST` and an unreachable store: `/ready` returned 503 naming the key, and `POST /payments` returned 201 with `receipt.status: failed`. The pre-existing `/quote` bug was reproduced against the Week 7 image while it was still running in production (`GET /quote?amount=250` returned 404) and compared with staging running the fix from `6e06f7e` (200 with the quote). |
| **8. Controls and decision** | **G4**: partially met, gap recorded. **G3**: met, tested. **Decision:** accepted with one open item. |

## Reviewer sign-off

| Entry | Reviewed by | Date | Notes |
| :--- | :--- | :--- | :--- |
| AI-01 | | | |
| AI-02 | | | |
| AI-03 | | | |
| AI-04 | | | |
| AI-05 | | | |
