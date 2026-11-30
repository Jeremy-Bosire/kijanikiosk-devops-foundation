# Demo script (5 minutes)

Run sheet for the live demo and the recorded walkthrough. Timings assume images are cached and the system is already up.

## Before the audience arrives

```bash
scripts/bootstrap.sh                      # everything running
ci/run-build.sh                           # one full run, approved in the UI, so production is current
scripts/verify-isolation.sh               # all PASS
```

Open three browser tabs: the Jenkins job, Prometheus `/alerts`, and the GitHub repository. Open one terminal with a large font. Have a small pull request into `main` ready to merge (for example a one-line README change).

If the network is unreliable, start the run with *Build with Parameters* instead of the merge and say so.

## Run sheet

| Time | Action | What to say |
| :--- | :--- | :--- |
| 0:00 | Show `docs/architecture.png` | One sentence per layer: Terraform and Ansible build the environments, Jenkins delivers, Kubernetes runs it, Prometheus watches, the receipt chain hangs off S3 events. |
| 0:30 | Merge the pull request on GitHub. Switch to Jenkins. | Nothing else is needed to start a release. Jenkins polls every two minutes. While waiting, show `scripts/verify-isolation.sh` output. |
| 1:15 | Stage view as the run progresses | Tests, audit, alert rule tests and the manifest check run in parallel. One image, deployed by digest. |
| 2:00 | Console at *Smoke Test Staging* | Seven checks. The sixth is the integration seam: a payment made in the cluster comes back as `notified` after three functions ran. |
| 2:30 | *Paused for Input*: type `ok`, submit | The gate refuses a release without a real reason. Production is unchanged. |
| 2:50 | Start a second run from the UI, and while it builds: `scripts/demo-receipt-outage.sh` in the terminal | This is the runtime fault. Payments keep returning 201. Switch to Prometheus: pending, then firing. |
| 4:00 | Back to Jenkins, approve the second run with a real reason | Same digest that passed staging. |
| 4:30 | `kubectl -n default rollout history deployment/kk-payments` and `curl .../health` on both ports | Who approved, why, and that both environments run the same commit. |
| 4:50 | Close | The gaps slide: what this still lacks before real money goes through it. |

## Fallbacks

- **The poll does not fire in time.** Use *Build with Parameters*. The trigger is still visible in the job configuration.
- **The outage demo is too slow for the slot.** Run with `SIMULATE_FAULT=unready-config` instead. It fails in about 70 seconds and the console shows the rollback.
- **Anything else fails.** The screenshots in `docs/evidence/` show each step from a rehearsal.

## Questions to expect

| Question | Short answer | Where |
| :--- | :--- | :--- |
| Why deploy by digest? | The registry lets a tag be overwritten. A digest cannot change between staging and production. | `Jenkinsfile`, Image stage |
| Why is the payment accepted when the receipt fails? | A receipt outage should not stop kiosks taking money. The failure is counted and alerted on instead. | `server.js`, `createPayment` |
| What stops staging calling production? | A NetworkPolicy per namespace, and the validator rejects receipts whose `env` does not match its stage. | `roles/environment/templates/networkpolicy.yml.j2`, `receipt.js` |
| Can Jenkins read the S3 credentials? | No. The deployer Role has no access to Secrets. | `modules/environment/main.tf` |
| Where is Terraform's state? | In a Secret in `kube-system`, locked with a Lease. | `infrastructure/terraform/backend.tf` |
