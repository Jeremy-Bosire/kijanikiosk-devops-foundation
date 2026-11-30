# Feedback log

Issues found by testing, each with severity, resolution and evidence. The severity scale and the test cases referred to are in [test-plan.md](test-plan.md).

## Peer review session

| | |
| :--- | :--- |
| Reviewer | _to be completed_ |
| Date | _to be completed_ |
| Method | Reviewer followed [test-plan.md](test-plan.md) from a fresh clone |

| # | Test case | Issue | Severity | Resolution | Evidence |
| :-- | :--- | :--- | :--- | :--- | :--- |
| P1 | | | | | GitHub Issue #, commit |
| P2 | | | | | |
| P3 | | | | | |

## Self-review before the session

These were found by running the pipeline against its own smoke test while building it, before any peer saw it. They are recorded here because each one changed the repository and the before and after are visible in the history. They do not replace the peer session.

| # | How it was found | Issue | Severity | Resolution | Evidence |
| :-- | :--- | :--- | :--- | :--- | :--- |
| S1 | Reading the Week 7 handler; confirmed with `curl` against the Week 7 image in production | `GET /quote?amount=250` returned 404 for every amount. The route compared the raw URL, query string included, to `/quote`. | Critical | Routes are matched on the parsed path. A regression test covers it. | `6e06f7e`, test in `3390ec5` |
| S2 | Build #5, *Smoke Test Staging* | Payments from the cluster were accepted but the receipt write failed with `NoSuchBucket`. The S3 emulator read the first label of `host.minikube.internal` as the bucket name. Local tests on `127.0.0.1` did not show it. | Critical | `vhostBuckets: false` | `2478e38`; build #5 failed, build #11 passed 7 of 7 |
| S3 | Builds #8 and #10, *Smoke Test Staging* | Requests hung for 10 seconds right after a successful rollout. The old pod got SIGTERM while still receiving traffic. | Major | 5 second `preStop` sleep; first smoke-test contact retried | `1aa1a6c`; probe every 250 ms lost 1 to 2 requests per rollout before, 0 of 240 after |
| S4 | Jenkins SCM poll log, then the Jenkins API | Builds started every few minutes with no new commit (#6, #7, #9, #13, #15, #16). First diagnosis, a wildcard in the branch spec, was wrong and its fix changed nothing. Actual cause: Jenkins polls with the SCM settings of the last successful build, which was still Week 7's build #4 on another branch. | Major | Open until the first approved run completes, which replaces #4 as the last successful build. Documented in README troubleshooting. Does not occur on a fresh Jenkins volume. | `29001ec` (did not fix it); API shows `lastSuccessfulBuild: 4` |
| S5 | Build #12, fault injection | The rollback worked, but the failure output was five debug lines of probe traffic and did not show why the pods were not ready. | Minor | Error-level lines are printed first; staging timeout 120s to 60s | `9894ae8` |
| S6 | Build #5 failure notification | `Commit: not available` in the notification. | Minor | Commit id captured in the Initialize stage | `0791cf4` |
