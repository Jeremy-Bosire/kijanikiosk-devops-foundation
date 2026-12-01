'use strict';

// A small Prometheus text-format registry. The service needs three counters,
// one histogram and one gauge, which did not justify adding a metrics library
// to the runtime image.

const DURATION_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5];

function labelString(labels) {
  const parts = Object.entries(labels).map(
    ([k, v]) => `${k}="${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`,
  );
  return parts.length ? `{${parts.join(',')}}` : '';
}

function createMetrics(buildInfo = {}) {
  const requests = new Map(); // "method route status" -> count
  const durations = new Map(); // route -> { buckets[], sum, count }
  const receiptWrites = { success: 0, error: 0 };
  const startedAt = Date.now() / 1000;

  function observeRequest({ method, route, status, seconds }) {
    const key = JSON.stringify([method, route, status]);
    requests.set(key, (requests.get(key) || 0) + 1);

    let h = durations.get(route);
    if (!h) {
      h = { buckets: DURATION_BUCKETS.map(() => 0), sum: 0, count: 0 };
      durations.set(route, h);
    }
    DURATION_BUCKETS.forEach((le, i) => {
      if (seconds <= le) h.buckets[i] += 1;
    });
    h.sum += seconds;
    h.count += 1;
  }

  function countReceiptWrite(result) {
    receiptWrites[result === 'success' ? 'success' : 'error'] += 1;
  }

  function render() {
    const out = [];

    out.push('# HELP kk_payments_build_info Build that is running, value is always 1.');
    out.push('# TYPE kk_payments_build_info gauge');
    out.push(`kk_payments_build_info${labelString(buildInfo)} 1`);

    out.push('# HELP kk_payments_http_requests_total HTTP requests handled, by method, route and status code.');
    out.push('# TYPE kk_payments_http_requests_total counter');
    for (const [key, count] of requests) {
      const [method, route, status] = JSON.parse(key);
      out.push(`kk_payments_http_requests_total${labelString({ method, route, status })} ${count}`);
    }

    out.push('# HELP kk_payments_http_request_duration_seconds HTTP request duration in seconds, by route.');
    out.push('# TYPE kk_payments_http_request_duration_seconds histogram');
    for (const [route, h] of durations) {
      DURATION_BUCKETS.forEach((le, i) => {
        out.push(`kk_payments_http_request_duration_seconds_bucket${labelString({ route, le })} ${h.buckets[i]}`);
      });
      out.push(`kk_payments_http_request_duration_seconds_bucket${labelString({ route, le: '+Inf' })} ${h.count}`);
      out.push(`kk_payments_http_request_duration_seconds_sum${labelString({ route })} ${h.sum}`);
      out.push(`kk_payments_http_request_duration_seconds_count${labelString({ route })} ${h.count}`);
    }

    out.push('# HELP kk_payments_receipt_writes_total Receipt events written to the receipts bucket, by result.');
    out.push('# TYPE kk_payments_receipt_writes_total counter');
    for (const result of ['success', 'error']) {
      out.push(`kk_payments_receipt_writes_total${labelString({ result })} ${receiptWrites[result]}`);
    }

    out.push('# HELP process_start_time_seconds Start time of the process since unix epoch in seconds.');
    out.push('# TYPE process_start_time_seconds gauge');
    out.push(`process_start_time_seconds ${startedAt}`);

    out.push('# HELP process_resident_memory_bytes Resident memory size in bytes.');
    out.push('# TYPE process_resident_memory_bytes gauge');
    out.push(`process_resident_memory_bytes ${process.memoryUsage().rss}`);

    return out.join('\n') + '\n';
  }

  return { observeRequest, countReceiptWrite, render };
}

module.exports = { createMetrics, DURATION_BUCKETS };
