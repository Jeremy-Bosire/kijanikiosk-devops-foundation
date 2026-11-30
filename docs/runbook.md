# kk-payments alert runbook

Alerts are defined in [`monitoring/alert-rules.yml`](../monitoring/alert-rules.yml) and shown at `http://$(minikube ip):30090/alerts`. Every alert carries a `namespace` label: `kijani-staging` is staging, `default` is production.

Set this once for the commands below:

```bash
NS=kijani-staging        # or default
```

## KkPaymentsReceiptWritesFailing

**Severity:** critical. **Fires when:** at least one receipt write failed in the last 5 minutes, for 1 minute.

**What it means.** Kiosks are fine: payments are still accepted with 201. Customers are not getting receipts, because the event that starts the receipt chain never reaches the bucket.

**Check.**

```bash
kubectl -n $NS logs deploy/kk-payments | jq -c 'select(.msg == "receipt event write failed") | {time, error, detail}' | tail -5
docker ps --filter name=kk-receipts
```

| `error` in the log | Cause | Fix |
| :--- | :--- | :--- |
| `ECONNREFUSED` or a timeout | The receipt store is down or unreachable | `docker compose -f ci/docker-compose.yml up -d` |
| `NoSuchBucket` | Wrong `RECEIPTS_BUCKET`, or the chain is running with a different stage | Compare `host_vars/<env>.yml` with the `STAGE` of the container |
| `InvalidAccessKeyId`, `SignatureDoesNotMatch` | The Secret does not match the store's credentials | Check the two files in `~/.kijanikiosk-ci`, then `infrastructure/provision.sh` |

**After the fix.** Receipts for payments taken during the outage were not written and are not retried. The affected receipt ids are in the log lines above. The alert clears 5 minutes after the last failed write.

## KkPaymentsHighErrorRate

**Severity:** critical. **Fires when:** more than 5% of `/quote` and `/payments` requests returned 5xx over 5 minutes, for 2 minutes.

**Check.**

```bash
kubectl -n $NS logs deploy/kk-payments | jq -c 'select(.level == "error")' | tail -20
```

- `receipt status lookup failed`: the receipt store is down. `GET /payments/:id/receipt` returns 503 while it is. Fix as for KkPaymentsReceiptWritesFailing.
- `unhandled error`: a bug in the release. Roll back: take the previous image from `kubectl -n $NS rollout history deploy/kk-payments` and run `scripts/deploy.sh <environment> <image> --reason "rollback: high error rate"`.

## KkPaymentsSlowPayments

**Severity:** warning. **Fires when:** p95 of `POST /payments` is above 500 ms for 5 minutes.

The handler does one thing that can be slow: the S3 write, which is capped at about 3 seconds per attempt and 2 attempts. Check the receipt store first. If it is healthy, check CPU throttling: `kubectl -n $NS top pod` against the 500m limit.

## KkPaymentsNoReadyPods

**Severity:** critical. **Fires when:** the Deployment has had zero available replicas for 1 minute.

**Check.**

```bash
kubectl -n $NS get pods -l app=kk-payments
curl -s http://$(minikube ip):30081/ready     # 30001 for production
```

- `/ready` returns 503 with `missingConfig`: a required key is absent from `kk-payments-config`. Fix `host_vars/<env>.yml` and run `infrastructure/provision.sh`.
- Pods `Pending`: in staging, the quota is exhausted. `kubectl -n kijani-staging describe resourcequota environment-quota`.
- `ImagePullBackOff`: the registry container is down, or the cluster was recreated without `scripts/bootstrap-cluster.sh`.

## KkPaymentsPodRestarting

**Severity:** warning. **Fires when:** a `kk-payments` container restarted 3 or more times in 15 minutes.

```bash
kubectl -n $NS logs <pod> --previous | tail -20
kubectl -n $NS describe pod <pod> | grep -A5 "Last State"
```

`OOMKilled` means the 256Mi limit is too low for current traffic. `Error` with a stack trace is a crash on start, usually from a bad release: roll back as above.
