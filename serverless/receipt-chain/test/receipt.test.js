'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validateReceipt, formatReceipt, formatKes, maskPhone, buildNotification } = require('../src/lib/receipt.js');

const receipt = () => ({
  receiptId: 'rcpt_123e4567-e89b-12d3-a456-426614174000',
  createdAt: '2026-11-30T10:15:00.000Z',
  env: 'staging',
  kioskId: 'kiosk-nrb-014',
  phone: '+254712345678',
  currency: 'KES',
  amountCents: 100000,
  feeCents: 1300,
  totalCents: 101300,
});

test('a well-formed receipt for this stage has no validation errors', () => {
  assert.deepEqual(validateReceipt(receipt(), 'staging'), []);
  assert.deepEqual(validateReceipt({ ...receipt(), phone: null }, 'staging'), []);
});

test('a receipt from another environment is rejected', () => {
  const errors = validateReceipt(receipt(), 'production');
  assert.equal(errors.length, 1);
  assert.match(errors[0], /does not match stage "production"/);
});

test('a total that does not add up is rejected', () => {
  assert.deepEqual(validateReceipt({ ...receipt(), totalCents: 100000 }, 'staging'), [
    'totalCents does not equal amountCents + feeCents',
  ]);
});

test('malformed fields are each reported', () => {
  const errors = validateReceipt(
    { ...receipt(), receiptId: 'abc', currency: 'USD', amountCents: 12.5, phone: '0712345678' },
    'staging',
  );
  assert.ok(errors.includes('receiptId is missing or malformed'));
  assert.ok(errors.includes('currency must be KES'));
  assert.ok(errors.includes('amountCents must be a non-negative integer'));
  assert.ok(errors.includes('phone is not in international format'));
  assert.deepEqual(validateReceipt('nope', 'staging'), ['receipt is not a JSON object']);
  assert.deepEqual(validateReceipt(null, 'staging'), ['receipt is not a JSON object']);
});

test('amounts outside the single-transaction limits are rejected', () => {
  assert.ok(validateReceipt({ ...receipt(), amountCents: 50, totalCents: 1350 }, 'staging').length > 0);
  assert.ok(validateReceipt({ ...receipt(), amountCents: 15000001, totalCents: 15001301 }, 'staging').length > 0);
});

test('formatReceipt renders shilling amounts and a short reference', () => {
  const formatted = formatReceipt(receipt());
  assert.equal(formatted.receiptId, receipt().receiptId);
  assert.equal(formatted.phone, '+254712345678');
  assert.deepEqual(formatted.text.split('\n'), [
    'KijaniKiosk receipt',
    'Ref: 123E4567',
    'Date: 2026-11-30 10:15 UTC',
    'Amount: KES 1,000.00',
    'Fee: KES 13.00',
    'Total: KES 1,013.00',
    'Kiosk: kiosk-nrb-014',
  ]);
  assert.equal(formatKes(5), 'KES 0.05');
});

test('buildNotification masks the phone and marks the send as simulated', () => {
  const n = buildNotification(formatReceipt(receipt()), 'staging', new Date('2026-11-30T10:15:02Z'));
  assert.deepEqual(n, {
    receiptId: receipt().receiptId,
    stage: 'staging',
    channel: 'sms',
    to: '+2547*****678',
    provider: 'simulated',
    status: 'sent',
    messageLength: formatReceipt(receipt()).text.length,
    sentAt: '2026-11-30T10:15:02.000Z',
  });
  assert.ok(!JSON.stringify(n).includes('+254712345678'));
});

test('a receipt without a phone number is recorded as skipped, not failed', () => {
  const n = buildNotification(formatReceipt({ ...receipt(), phone: null }), 'staging');
  assert.equal(n.channel, 'none');
  assert.equal(n.status, 'skipped');
  assert.equal(n.to, null);
  assert.equal(maskPhone(null), '***');
});
