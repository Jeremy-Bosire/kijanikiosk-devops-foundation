'use strict';

// kk-receipt-formatter
// Trigger : ObjectCreated on kk-receipts-validated-<stage>
// Output  : customer-readable receipt text -> kk-receipts-formatted-<stage>

const { formatReceipt } = require('../lib/receipt.js');
const { createLog } = require('../lib/log.js');

function createHandler({ store, recordsOf, log = createLog('kk-receipt-formatter'), env = process.env }) {
  return async function handler(event) {
    let processed = 0;
    for (const { bucket, key } of recordsOf(event)) {
      const receipt = await store.getJson(bucket, key);
      const formatted = formatReceipt(receipt);
      await store.putJson(env.FORMATTED_BUCKET, key, formatted);
      log.info('receipt formatted', { receiptId: receipt.receiptId, key, lines: formatted.text.split('\n').length });
      processed += 1;
    }
    return { processed };
  };
}

module.exports = { createHandler };
module.exports.handler = (event) => createHandler(require('../lib/s3.js'))(event);
