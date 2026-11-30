'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const validator = require('../src/handlers/validator.js');
const formatter = require('../src/handlers/formatter.js');
const notifier = require('../src/handlers/notifier.js');

const ENV = {
  STAGE: 'staging',
  VALIDATED_BUCKET: 'kk-receipts-validated-staging',
  REJECTED_BUCKET: 'kk-receipts-rejected-staging',
  FORMATTED_BUCKET: 'kk-receipts-formatted-staging',
  NOTIFICATIONS_BUCKET: 'kk-notifications-staging',
};
const KEY = 'rcpt_123e4567-e89b-12d3-a456-426614174000.json';
const RECEIPT = {
  receiptId: 'rcpt_123e4567-e89b-12d3-a456-426614174000',
  createdAt: '2026-11-30T10:15:00.000Z',
  env: 'staging',
  kioskId: 'kiosk-nrb-014',
  phone: '+254712345678',
  currency: 'KES',
  amountCents: 100000,
  feeCents: 1300,
  totalCents: 101300,
};

// In-memory stand-in for S3 that records every write.
function fakeS3(objects = {}) {
  const logs = [];
  const collect = (level) => (msg, fields) => logs.push({ level, msg, ...fields });
  return {
    objects,
    logs,
    deps: {
      env: ENV,
      log: { info: collect('info'), warn: collect('warn'), error: collect('error') },
      recordsOf: (event) => event.Records.map((r) => ({ bucket: r.s3.bucket.name, key: r.s3.object.key })),
      store: {
        getJson: async (bucket, key) => JSON.parse(objects[`${bucket}/${key}`]),
        putJson: async (bucket, key, value) => {
          objects[`${bucket}/${key}`] = JSON.stringify(value);
        },
      },
    },
  };
}
const eventFor = (bucket, key = KEY) => ({ Records: [{ s3: { bucket: { name: bucket }, object: { key } } }] });

test('validator copies a valid receipt to the validated bucket', async () => {
  const s3 = fakeS3({ [`kk-payments-receipts-staging/${KEY}`]: JSON.stringify(RECEIPT) });
  const result = await validator.createHandler(s3.deps)(eventFor('kk-payments-receipts-staging'));
  assert.deepEqual(result, { processed: 1, results: [{ key: KEY, valid: true }] });
  assert.deepEqual(JSON.parse(s3.objects[`kk-receipts-validated-staging/${KEY}`]), RECEIPT);
  assert.equal(s3.objects[`kk-receipts-rejected-staging/${KEY}`], undefined);
});

test('validator sends an invalid receipt to the rejected bucket with reasons', async () => {
  const bad = { ...RECEIPT, env: 'production' };
  const s3 = fakeS3({ [`kk-payments-receipts-staging/${KEY}`]: JSON.stringify(bad) });
  await validator.createHandler(s3.deps)(eventFor('kk-payments-receipts-staging'));
  assert.equal(s3.objects[`kk-receipts-validated-staging/${KEY}`], undefined);
  const rejected = JSON.parse(s3.objects[`kk-receipts-rejected-staging/${KEY}`]);
  assert.match(rejected.errors[0], /does not match stage/);
  assert.equal(s3.logs[0].level, 'warn');
});

test('validator rejects an object that is not JSON instead of crashing', async () => {
  const s3 = fakeS3({ [`kk-payments-receipts-staging/${KEY}`]: '{broken' });
  const result = await validator.createHandler(s3.deps)(eventFor('kk-payments-receipts-staging'));
  assert.equal(result.results[0].valid, false);
  assert.deepEqual(JSON.parse(s3.objects[`kk-receipts-rejected-staging/${KEY}`]).errors, ['object is not valid JSON']);
});

test('the three handlers chained end to end produce a masked notification', async () => {
  const s3 = fakeS3({ [`kk-payments-receipts-staging/${KEY}`]: JSON.stringify(RECEIPT) });
  await validator.createHandler(s3.deps)(eventFor('kk-payments-receipts-staging'));
  await formatter.createHandler(s3.deps)(eventFor('kk-receipts-validated-staging'));
  await notifier.createHandler(s3.deps)(eventFor('kk-receipts-formatted-staging'));

  const formatted = JSON.parse(s3.objects[`kk-receipts-formatted-staging/${KEY}`]);
  assert.match(formatted.text, /Total: KES 1,013\.00/);

  const notification = JSON.parse(s3.objects[`kk-notifications-staging/${KEY}`]);
  assert.equal(notification.receiptId, RECEIPT.receiptId);
  assert.equal(notification.status, 'sent');
  assert.equal(notification.to, '+2547*****678');

  // The full number must not appear in any log line or in the notification record.
  assert.ok(!JSON.stringify(s3.logs).includes(RECEIPT.phone));
  assert.ok(!s3.objects[`kk-notifications-staging/${KEY}`].includes(RECEIPT.phone));
});

test('processing the same event twice overwrites the same keys', async () => {
  const s3 = fakeS3({ [`kk-payments-receipts-staging/${KEY}`]: JSON.stringify(RECEIPT) });
  const run = validator.createHandler(s3.deps);
  await run(eventFor('kk-payments-receipts-staging'));
  await run(eventFor('kk-payments-receipts-staging'));
  assert.equal(Object.keys(s3.objects).length, 2);
});
