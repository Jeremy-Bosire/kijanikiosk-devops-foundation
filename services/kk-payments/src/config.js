'use strict';

// All runtime configuration comes from the environment. In Kubernetes the
// non-secret values are injected from the kk-payments-config ConfigMap and the
// S3 credentials from the kk-payments-receipts Secret, so the same image and
// the same Deployment manifest run unchanged in staging and production.

const REQUIRED = ['APP_ENV', 'DB_HOST', 'RECEIPTS_BUCKET', 'NOTIFICATIONS_BUCKET'];

function loadConfig(env = process.env) {
  const config = {
    port: Number(env.PORT || 3001),
    appEnv: env.APP_ENV || '',
    logLevel: (env.LOG_LEVEL || 'info').toLowerCase(),
    db: {
      host: env.DB_HOST || '',
      port: Number(env.DB_PORT || 5432),
      name: env.DB_NAME || 'kk_payments',
    },
    receipts: {
      bucket: env.RECEIPTS_BUCKET || '',
      notificationsBucket: env.NOTIFICATIONS_BUCKET || '',
      // Set for S3-compatible stores (local emulator). Leave unset on AWS.
      endpoint: env.S3_ENDPOINT || '',
      region: env.AWS_REGION || 'af-south-1',
    },
  };

  // A missing value does not crash the process. The server still starts,
  // /ready reports 503 with the missing keys, and Kubernetes keeps the pod out
  // of the Service, so a bad config rollout never takes traffic.
  config.missing = REQUIRED.filter((key) => !env[key] || !String(env[key]).trim());
  return config;
}

module.exports = { loadConfig, REQUIRED };
