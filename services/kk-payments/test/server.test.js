'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const { createApp } = require('../src/server.js');
const { loadConfig } = require('../src/config.js');
const { createLogger, maskPhone } = require('../src/logger.js');
const { createMetrics } = require('../src/metrics.js');

const VALID_ENV = {
  APP_ENV: 'test',
  DB_HOST: 'db.test.internal',
  RECEIPTS_BUCKET: 'kk-payments-receipts-test',
  NOTIFICATIONS_BUCKET: 'kk-notifications-test',
};

// Starts the real request handler on a random port with a fake receipt store.
async function startApp({ env = VALID_ENV, store } = {}) {
  const logs = [];
  const written = [];
  const receiptStore = store || {
    put: async (receipt) => {
      written.push(receipt);
      return { bucket: env.RECEIPTS_BUCKET, key: `${receipt.receiptId}.json` };
    },
    getNotification: async () => null,
  };
  const metrics = createMetrics({ version: 'test', commit: 'abc1234', env: 'test' });
  const logger = createLogger({ level: 'debug', write: (line) => logs.push(JSON.parse(line)) });
  const app = createApp({
    config: loadConfig(env),
    logger,
    metrics,
    receiptStore,
    buildInfo: { version: '9.9.9-abc1234', gitCommit: 'abc1234' },
  });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, logs, written, metrics, close: () => new Promise((resolve) => server.close(resolve)) };
}

test('GET /health reports the running version, commit and environment', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const res = await fetch(`${app.base}/health`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: 'healthy', version: '9.9.9-abc1234', commit: 'abc1234', env: 'test' });
});

test('GET /ready is 200 when all required configuration is present', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const res = await fetch(`${app.base}/ready`);
  assert.equal(res.status, 200);
});

test('GET /ready is 503 and names the missing keys when configuration is incomplete', async (t) => {
  const app = await startApp({ env: { ...VALID_ENV, DB_HOST: '' } });
  t.after(app.close);
  const res = await fetch(`${app.base}/ready`);
  assert.equal(res.status, 503);
  assert.deepEqual((await res.json()).missingConfig, ['DB_HOST']);
});

test('GET /quote reads the amount from the query string', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const res = await fetch(`${app.base}/quote?amount=250`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { currency: 'KES', amountCents: 25000, feeCents: 700, totalCents: 25700 });
});

test('GET /quote rejects a missing or out-of-range amount with 400', async (t) => {
  const app = await startApp();
  t.after(app.close);
  assert.equal((await fetch(`${app.base}/quote`)).status, 400);
  assert.equal((await fetch(`${app.base}/quote?amount=abc`)).status, 400);
  assert.equal((await fetch(`${app.base}/quote?amount=0.5`)).status, 400);
});

test('POST /payments writes one receipt event and masks the phone in the response', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const res = await fetch(`${app.base}/payments`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ amount: 1000, phone: '+254712345678', kioskId: 'kiosk-nrb-014' }),
  });
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.match(body.receiptId, /^rcpt_[0-9a-f-]{36}$/);
  assert.equal(body.totalCents, 101300);
  assert.equal(body.phone, '+2547*****678');
  assert.equal(body.receipt.status, 'stored');
  assert.equal(body.receipt.bucket, 'kk-payments-receipts-test');

  assert.equal(app.written.length, 1);
  assert.equal(app.written[0].receiptId, body.receiptId);
  assert.equal(app.written[0].phone, '+254712345678');
  assert.equal(app.written[0].env, 'test');
});

test('POST /payments still accepts the payment when the receipt store is down', async (t) => {
  const app = await startApp({
    store: {
      put: async () => {
        throw Object.assign(new Error('connect ECONNREFUSED'), { name: 'TimeoutError' });
      },
      getNotification: async () => null,
    },
  });
  t.after(app.close);
  const res = await fetch(`${app.base}/payments`, { method: 'POST', body: JSON.stringify({ amount: 50 }) });
  assert.equal(res.status, 201);
  assert.equal((await res.json()).receipt.status, 'failed');

  const text = await (await fetch(`${app.base}/metrics`)).text();
  assert.match(text, /kk_payments_receipt_writes_total\{result="error"\} 1/);
  assert.ok(app.logs.some((l) => l.level === 'error' && l.msg === 'receipt event write failed'));
});

test('POST /payments rejects bad input without writing a receipt', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const post = (body) => fetch(`${app.base}/payments`, { method: 'POST', body });
  assert.equal((await post('{not json')).status, 400);
  assert.equal((await post(JSON.stringify({}))).status, 400);
  assert.equal((await post(JSON.stringify({ amount: 100, phone: '0712345678' }))).status, 400);
  assert.equal((await post(JSON.stringify({ amount: 99999999 }))).status, 400);
  assert.equal(app.written.length, 0);
});

test('GET /payments/:id/receipt is 404 pending until the notifier record exists', async (t) => {
  const id = 'rcpt_123e4567-e89b-12d3-a456-426614174000';
  let notification = null;
  const app = await startApp({ store: { put: async () => ({}), getNotification: async () => notification } });
  t.after(app.close);

  let res = await fetch(`${app.base}/payments/${id}/receipt`);
  assert.equal(res.status, 404);
  assert.equal((await res.json()).status, 'pending');

  notification = { receiptId: id, channel: 'sms', status: 'sent' };
  res = await fetch(`${app.base}/payments/${id}/receipt`);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, 'notified');

  assert.equal((await fetch(`${app.base}/payments/..%2Fetc/receipt`)).status, 400);
});

test('GET /metrics exposes request counters with a bounded route label', async (t) => {
  const app = await startApp();
  t.after(app.close);
  await fetch(`${app.base}/quote?amount=100`);
  await fetch(`${app.base}/payments/rcpt_123e4567-e89b-12d3-a456-426614174000/receipt`);
  await fetch(`${app.base}/no-such-path`);
  const res = await fetch(`${app.base}/metrics`);
  assert.match(res.headers.get('content-type'), /text\/plain/);
  const text = await res.text();
  assert.match(text, /kk_payments_build_info\{version="test",commit="abc1234",env="test"\} 1/);
  assert.match(text, /kk_payments_http_requests_total\{method="GET",route="\/quote",status="200"\} 1/);
  assert.match(text, /kk_payments_http_requests_total\{method="GET",route="\/payments\/:id\/receipt",status="404"\} 1/);
  assert.match(text, /kk_payments_http_requests_total\{method="GET",route="unmatched",status="404"\} 1/);
  assert.match(text, /kk_payments_http_request_duration_seconds_bucket\{route="\/quote",le="\+Inf"\} 1/);
});

test('request logs are JSON, carry a request id and never the full phone number', async (t) => {
  const app = await startApp();
  t.after(app.close);
  await fetch(`${app.base}/payments`, {
    method: 'POST',
    headers: { 'x-request-id': 'req-42' },
    body: JSON.stringify({ amount: 100, phone: '+254712345678' }),
  });
  // The access log line is written on the response 'finish' event.
  await new Promise((resolve) => setImmediate(resolve));
  const line = app.logs.find((l) => l.msg === 'request completed');
  assert.equal(line.requestId, 'req-42');
  assert.equal(line.route, '/payments');
  assert.equal(line.status, 201);
  assert.ok(!JSON.stringify(app.logs).includes('+254712345678'));
});

test('unsupported methods on a known route return 405', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const res = await fetch(`${app.base}/payments`);
  assert.equal(res.status, 405);
  assert.equal(res.headers.get('allow'), 'POST');
});

test('maskPhone keeps the prefix and last three digits only', () => {
  assert.equal(maskPhone('+254712345678'), '+2547*****678');
  assert.equal(maskPhone('123'), '***');
  assert.equal(maskPhone(undefined), '***');
});

test('loadConfig lists every missing required key', () => {
  assert.deepEqual(loadConfig({}).missing, ['APP_ENV', 'DB_HOST', 'RECEIPTS_BUCKET', 'NOTIFICATIONS_BUCKET']);
  assert.deepEqual(loadConfig(VALID_ENV).missing, []);
  assert.equal(loadConfig({ ...VALID_ENV, PORT: '8080' }).port, 8080);
});
