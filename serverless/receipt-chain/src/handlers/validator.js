'use strict';

// kk-receipt-validator
// Trigger : ObjectCreated on kk-payments-receipts-<stage> (written by kk-payments)
// Output  : valid receipts   -> kk-receipts-validated-<stage>
//           invalid receipts -> kk-receipts-rejected-<stage>, with the reasons
//
// Output keys equal input keys, so a redelivered S3 event overwrites the same
// object instead of creating a duplicate.

const { validateReceipt } = require('../lib/receipt.js');
const { createLog } = require('../lib/log.js');

function createHandler({ store, recordsOf, log = createLog('kk-receipt-validator'), env = process.env }) {
  return async function handler(event) {
    const results = [];
    for (const { bucket, key } of recordsOf(event)) {
      let receipt;
      let errors;
      try {
        receipt = await store.getJson(bucket, key);
        errors = validateReceipt(receipt, env.STAGE);
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        errors = ['object is not valid JSON'];
      }

      if (errors.length > 0) {
        await store.putJson(env.REJECTED_BUCKET, key, { key, rejectedAt: new Date().toISOString(), errors });
        log.warn('receipt rejected', { key, errors });
        results.push({ key, valid: false });
        continue;
      }

      await store.putJson(env.VALIDATED_BUCKET, key, receipt);
      log.info('receipt validated', { receiptId: receipt.receiptId, key, totalCents: receipt.totalCents });
      results.push({ key, valid: true });
    }
    return { processed: results.length, results };
  };
}

module.exports = { createHandler };
// Lambda entry point. The S3 client is only loaded when the function is invoked for real.
module.exports.handler = (event) => createHandler(require('../lib/s3.js'))(event);
