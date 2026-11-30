'use strict';

// One JSON object per line, the same shape kk-payments logs, so a receipt can
// be followed across the Kubernetes service and all three functions by receiptId.
function createLog(fn, write = (line) => process.stdout.write(line)) {
  const emit = (level, msg, fields = {}) =>
    write(JSON.stringify({ time: new Date().toISOString(), level, service: fn, stage: process.env.STAGE || 'unset', msg, ...fields }) + '\n');
  return {
    info: (msg, fields) => emit('info', msg, fields),
    warn: (msg, fields) => emit('warn', msg, fields),
    error: (msg, fields) => emit('error', msg, fields),
  };
}

module.exports = { createLog };
