'use strict';

// kk-notifier
// Trigger : ObjectCreated on kk-receipts-formatted-<stage>
// Output  : one delivery record per receipt -> kk-notifications-<stage>
//
// kk-payments reads that record to answer GET /payments/:id/receipt. The record
// and the logs carry the masked phone number only.

const { buildNotification } = require('../lib/receipt.js');
const { createLog } = require('../lib/log.js');

function createHandler({ store, recordsOf, log = createLog('kk-notifier'), env = process.env }) {
  return async function handler(event) {
    let processed = 0;
    for (const { bucket, key } of recordsOf(event)) {
      const formatted = await store.getJson(bucket, key);
      const notification = buildNotification(formatted, env.STAGE);
      await store.putJson(env.NOTIFICATIONS_BUCKET, key, notification);
      log.info('receipt notification recorded', {
        receiptId: notification.receiptId,
        channel: notification.channel,
        to: notification.to,
        status: notification.status,
      });
      processed += 1;
    }
    return { processed };
  };
}

module.exports = { createHandler };
module.exports.handler = (event) => createHandler(require('../lib/s3.js'))(event);
