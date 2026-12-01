# Coursework archive (Weeks 3 to 7)

The weekly deliverables that led up to the capstone. They are kept for history and
evidence. Nothing in here is needed to run the capstone system described in the
top-level [README](../README.md).

| Directory | Week | What it contains |
| :--- | :--- | :--- |
| [`week3/`](week3/) | 3 | Server triage report, provisioning script, hardening decisions and verification logs |
| [`week4/friday/`](week4/friday/) | 4 | Terraform + Ansible pipeline for three Multipass VMs, state in MinIO, run logs ([evidence](week4/friday/evidence.md)) |
| [`week5/friday/`](week5/friday/) | 5 | Jenkins + Nexus CI pipeline write-up, fault injection log and evidence |
| [`week7-deployment-pipeline/`](week7-deployment-pipeline/) | 7 | Blue/green switch and rollback evidence, first container image and Kubernetes manifests |
| [`starter-kit/`](starter-kit/) | 5 | Cloud model, region, IAM and network design notes |

Paths quoted inside these documents and scripts refer to the repository layout at the
time each week was submitted. The live versions of anything that carried forward are:

| Then | Now |
| :--- | :--- |
| `kijanikiosk-payments/` | [`services/kk-payments/`](../services/kk-payments/) |
| `week5/friday/ci-infra/` | [`ci/`](../ci/) |
| `deployment-pipeline/containers/Dockerfile.production` | [`services/kk-payments/Dockerfile`](../services/kk-payments/Dockerfile) |
| `deployment-pipeline/containers/kk-payments-*.yaml` | [`k8s/`](../k8s/) |
