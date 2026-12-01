'use strict';

// Structured logging: one JSON object per line on stdout, which is what
// `kubectl logs`, Loki and CloudWatch all parse without extra configuration.

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

function createLogger({ level = 'info', base = {}, write = (line) => process.stdout.write(line) } = {}) {
  const threshold = LEVELS[level] || LEVELS.info;

  function log(lvl, msg, fields = {}) {
    if (LEVELS[lvl] < threshold) return;
    write(JSON.stringify({ time: new Date().toISOString(), level: lvl, ...base, msg, ...fields }) + '\n');
  }

  return {
    debug: (msg, fields) => log('debug', msg, fields),
    info: (msg, fields) => log('info', msg, fields),
    warn: (msg, fields) => log('warn', msg, fields),
    error: (msg, fields) => log('error', msg, fields),
  };
}

// Customer phone numbers are personal data and must not reach the logs in full.
// +254712345678 -> +2547*****678
function maskPhone(phone) {
  if (typeof phone !== 'string' || phone.length < 7) return '***';
  return phone.slice(0, 5) + '*'.repeat(phone.length - 8) + phone.slice(-3);
}

module.exports = { createLogger, maskPhone };
