# Capstone reflection

**Jeremy Bosire · KijaniKiosk End-to-End Delivery · Track A**

> Working notes, not the submission. This page is written after the live demo, in my own words, and kept to one page. The bullets under each question are facts from the build to choose from. Delete this note and the bullets before rendering the PDF with `docs/tools/build-docs.sh`.

## 1. What did I get wrong?

_Name one technical decision, and say why a different approach would have been better._

Material from the build:

- The receipt chain was tested only on `127.0.0.1` before it was connected to the cluster. It passed. The first real request from a pod failed with `NoSuchBucket`, because the emulator read `host` in `host.minikube.internal` as a bucket name. Testing through the same address the pods use would have found it an hour earlier. (Build #5, fixed in `2478e38`.)
- The Deployment had `maxUnavailable: 0` and a SIGTERM handler, and that was taken to mean zero-downtime rollouts. Builds #8 and #10 failed because a rollout dropped connections. The missing piece was a `preStop` pause. (`1aa1a6c`)
- Receipts are lost, not retried, when the store is down. That was a deliberate trade-off, but it is still the weakest part of the design.
- Nexus was replaced by a plain registry to fit in 8 GB of RAM. That gave up write-once tags.

## 2. What is the most important thing I learned?

_One concept, the week it first appeared, and what changed in how I think about it._

Prompts:

- Which week's idea did the capstone make real for me? Idempotency (Week 4, second run `changed=0`)? Build once and promote the same artifact (Week 5 to 7)? Readiness versus liveness? Least privilege?
- What did I believe about it before, and what do I believe now? One concrete moment from this build that changed it.

## 3. What would I do on a second pass?

_Specific additions, removals or changes to named components._

Material from the build:

- Add: an outbox so receipts survive a store outage; Alertmanager with a route for `severity: critical`; a Trivy scan stage before the staging deploy.
- Change: deploy the receipt chain to real AWS and delete the emulator workarounds in `serverless.yml`; run the Jenkins agent inside the cluster so the long-lived deployer token goes away.
- Remove: the `SIMULATE_FAULT` parameter from the production Jenkinsfile, replacing it with a separate fault-test job, so a release job cannot be started in a broken mode by accident.
