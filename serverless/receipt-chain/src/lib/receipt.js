'use strict';

// Pure receipt logic shared by the three functions. Nothing in this file
// touches S3 or the environment, which keeps it unit-testable without the SDK.

const RECEIPT_ID = /^rcpt_[0-9a-f-]{36}$/;
const PHONE = /^\+\d{9,15}$/;
const MAX_AMOUNT_CENTS = 15000000;

// Returns a list of problems. An empty list means the receipt is valid.
function validateReceipt(receipt, stage) {
  const errors = [];
  if (receipt === null || typeof receipt !== 'object' || Array.isArray(receipt)) {
    return ['receipt is not a JSON object'];
  }
  if (!RECEIPT_ID.test(String(receipt.receiptId))) errors.push('receiptId is missing or malformed');
  if (Number.isNaN(Date.parse(receipt.createdAt))) errors.push('createdAt is not a timestamp');
  if (receipt.currency !== 'KES') errors.push('currency must be KES');
  for (const field of ['amountCents', 'feeCents', 'totalCents']) {
    if (!Number.isInteger(receipt[field]) || receipt[field] < 0) errors.push(`${field} must be a non-negative integer`);
  }
  if (Number.isInteger(receipt.amountCents) && (receipt.amountCents < 100 || receipt.amountCents > MAX_AMOUNT_CENTS)) {
    errors.push('amountCents is outside the allowed range');
  }
  if (errors.length === 0 && receipt.amountCents + receipt.feeCents !== receipt.totalCents) {
    errors.push('totalCents does not equal amountCents + feeCents');
  }
  if (receipt.phone !== null && receipt.phone !== undefined && !PHONE.test(String(receipt.phone))) {
    errors.push('phone is not in international format');
  }
  // A staging chain must never process a production receipt, or the reverse.
  if (receipt.env !== stage) errors.push(`receipt env "${receipt.env}" does not match stage "${stage}"`);
  return errors;
}

function formatKes(cents) {
  const whole = Math.floor(cents / 100).toLocaleString('en-KE');
  return `KES ${whole}.${String(cents % 100).padStart(2, '0')}`;
}

function formatReceipt(receipt) {
  const text = [
    'KijaniKiosk receipt',
    `Ref: ${receipt.receiptId.slice(5, 13).toUpperCase()}`,
    `Date: ${receipt.createdAt.slice(0, 16).replace('T', ' ')} UTC`,
    `Amount: ${formatKes(receipt.amountCents)}`,
    `Fee: ${formatKes(receipt.feeCents)}`,
    `Total: ${formatKes(receipt.totalCents)}`,
    `Kiosk: ${receipt.kioskId || 'unknown'}`,
  ].join('\n');
  return { receiptId: receipt.receiptId, phone: receipt.phone || null, text };
}

// +254712345678 -> +2547*****678. Full numbers stay out of logs and out of
// the notification record, which other services are allowed to read.
function maskPhone(phone) {
  if (typeof phone !== 'string' || phone.length < 7) return '***';
  return phone.slice(0, 5) + '*'.repeat(phone.length - 8) + phone.slice(-3);
}

function buildNotification(formatted, stage, now = new Date()) {
  const hasPhone = Boolean(formatted.phone);
  return {
    receiptId: formatted.receiptId,
    stage,
    channel: hasPhone ? 'sms' : 'none',
    to: hasPhone ? maskPhone(formatted.phone) : null,
    // No SMS gateway is wired in. The send is simulated and recorded as such.
    provider: 'simulated',
    status: hasPhone ? 'sent' : 'skipped',
    messageLength: formatted.text.length,
    sentAt: now.toISOString(),
  };
}

module.exports = { validateReceipt, formatReceipt, formatKes, maskPhone, buildNotification };
