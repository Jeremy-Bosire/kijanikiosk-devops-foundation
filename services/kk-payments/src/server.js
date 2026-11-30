'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const payments = require('./index.js');
const { loadConfig } = require('./config.js');
const { createLogger, maskPhone } = require('./logger.js');
const { createMetrics } = require('./metrics.js');

const MAX_BODY_BYTES = 10 * 1024;
const PHONE_PATTERN = /^\+\d{9,15}$/;
const RECEIPT_ID_PATTERN = /^rcpt_[0-9a-f-]{36}$/;

// build-info.json is written by scripts/build.js, so it only exists in dist/.
function readBuildInfo() {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, 'build-info.json'), 'utf8'));
  } catch {
    return { version: 'dev', gitCommit: 'local' };
  }
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('request body too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(Object.assign(new Error('request body is not valid JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

// createApp wires the request handler from its dependencies so tests can pass
// a fake receipt store instead of talking to S3.
function createApp({ config, logger, metrics, receiptStore, buildInfo }) {
  const routes = [
    { method: 'GET', pattern: /^\/health$/, name: '/health', handler: health },
    { method: 'GET', pattern: /^\/ready$/, name: '/ready', handler: ready },
    { method: 'GET', pattern: /^\/metrics$/, name: '/metrics', handler: metricsText },
    { method: 'GET', pattern: /^\/quote$/, name: '/quote', handler: quote },
    { method: 'POST', pattern: /^\/payments$/, name: '/payments', handler: createPayment },
    { method: 'GET', pattern: /^\/payments\/([^/]+)\/receipt$/, name: '/payments/:id/receipt', handler: receiptStatus },
  ];

  // Liveness: the process is up and able to answer. No dependency checks here,
  // otherwise a receipt-store outage would restart healthy pods.
  function health(ctx) {
    sendJson(ctx.res, 200, {
      status: 'healthy',
      version: buildInfo.version,
      commit: buildInfo.gitCommit,
      env: config.appEnv,
    });
  }

  // Readiness: the pod has the configuration it needs to take traffic.
  function ready(ctx) {
    if (config.missing.length > 0) {
      sendJson(ctx.res, 503, { status: 'not ready', missingConfig: config.missing });
      return;
    }
    sendJson(ctx.res, 200, { status: 'ready' });
  }

  function metricsText(ctx) {
    ctx.res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4; charset=utf-8' });
    ctx.res.end(metrics.render());
  }

  function parseAmount(raw) {
    if (raw === null || raw === undefined || raw === '') {
      throw new TypeError('amount is required');
    }
    return Number(raw);
  }

  function quote(ctx) {
    try {
      sendJson(ctx.res, 200, payments.quote(parseAmount(ctx.url.searchParams.get('amount'))));
    } catch (error) {
      sendJson(ctx.res, 400, { error: error.message });
    }
  }

  async function createPayment(ctx) {
    let body;
    let priced;
    try {
      body = await readJsonBody(ctx.req);
      priced = payments.quote(parseAmount(body.amount));
      if (body.phone !== undefined && !PHONE_PATTERN.test(String(body.phone))) {
        throw new TypeError('phone must be in international format, for example +254712345678');
      }
    } catch (error) {
      sendJson(ctx.res, error.status || 400, { error: error.message });
      return;
    }

    const receipt = {
      receiptId: `rcpt_${crypto.randomUUID()}`,
      createdAt: new Date().toISOString(),
      env: config.appEnv,
      kioskId: typeof body.kioskId === 'string' ? body.kioskId.slice(0, 64) : 'unknown',
      phone: body.phone ? String(body.phone) : null,
      ...priced,
    };

    // The payment is accepted whether or not the receipt event is stored. A
    // receipt-store outage degrades receipts, it must not stop kiosks taking
    // payments. The failure is logged, counted and alerted on instead.
    let receiptState;
    try {
      const location = await receiptStore.put(receipt);
      metrics.countReceiptWrite('success');
      receiptState = { status: 'stored', ...location };
      logger.info('receipt event written', { requestId: ctx.requestId, receiptId: receipt.receiptId, ...location });
    } catch (error) {
      metrics.countReceiptWrite('error');
      receiptState = { status: 'failed' };
      logger.error('receipt event write failed', {
        requestId: ctx.requestId,
        receiptId: receipt.receiptId,
        bucket: config.receipts.bucket,
        error: error.name,
        detail: error.message,
      });
    }

    sendJson(ctx.res, 201, {
      receiptId: receipt.receiptId,
      currency: receipt.currency,
      amountCents: receipt.amountCents,
      feeCents: receipt.feeCents,
      totalCents: receipt.totalCents,
      phone: receipt.phone ? maskPhone(receipt.phone) : null,
      receipt: receiptState,
    });
  }

  async function receiptStatus(ctx) {
    const receiptId = ctx.params[0];
    if (!RECEIPT_ID_PATTERN.test(receiptId)) {
      sendJson(ctx.res, 400, { error: 'invalid receipt id' });
      return;
    }
    try {
      const notification = await receiptStore.getNotification(receiptId);
      if (!notification) {
        sendJson(ctx.res, 404, { receiptId, status: 'pending' });
        return;
      }
      sendJson(ctx.res, 200, { receiptId, status: 'notified', notification });
    } catch (error) {
      logger.error('receipt status lookup failed', { requestId: ctx.requestId, receiptId, error: error.name, detail: error.message });
      sendJson(ctx.res, 503, { receiptId, status: 'unknown', error: 'receipt store unavailable' });
    }
  }

  return async function handle(req, res) {
    const started = process.hrtime.bigint();
    const url = new URL(req.url, 'http://localhost');
    const requestId = req.headers['x-request-id'] || crypto.randomUUID();
    res.setHeader('x-request-id', requestId);

    let routeName = 'unmatched';
    res.on('finish', () => {
      const seconds = Number(process.hrtime.bigint() - started) / 1e9;
      metrics.observeRequest({ method: req.method, route: routeName, status: res.statusCode, seconds });
      // Probe and scrape traffic is logged at debug so it does not drown real requests.
      const quiet = routeName === '/health' || routeName === '/ready' || routeName === '/metrics';
      logger[quiet ? 'debug' : 'info']('request completed', {
        requestId,
        method: req.method,
        route: routeName,
        status: res.statusCode,
        durationMs: Math.round(seconds * 1e6) / 1e3,
      });
    });

    try {
      for (const route of routes) {
        const match = route.pattern.exec(url.pathname);
        if (!match) continue;
        routeName = route.name;
        if (route.method !== req.method) {
          res.setHeader('allow', route.method);
          sendJson(res, 405, { error: 'method not allowed' });
          return;
        }
        await route.handler({ req, res, url, requestId, params: match.slice(1) });
        return;
      }
      sendJson(res, 404, { error: 'not found' });
    } catch (error) {
      logger.error('unhandled error', { requestId, route: routeName, error: error.name, detail: error.message });
      if (!res.headersSent) sendJson(res, 500, { error: 'internal error' });
      else res.end();
    }
  };
}

function main() {
  const config = loadConfig();
  const buildInfo = readBuildInfo();
  const logger = createLogger({
    level: config.logLevel,
    base: { service: 'kk-payments', env: config.appEnv || 'unset', version: buildInfo.version },
  });
  const metrics = createMetrics({
    version: buildInfo.version,
    commit: buildInfo.gitCommit,
    env: config.appEnv || 'unset',
  });
  // Required lazily so unit tests of createApp do not load the AWS SDK.
  const { createReceiptStore } = require('./receipts.js');
  const receiptStore = createReceiptStore(config.receipts);

  const server = http.createServer(createApp({ config, logger, metrics, receiptStore, buildInfo }));

  server.listen(config.port, '0.0.0.0', () => {
    logger.info('kk-payments listening', {
      port: config.port,
      commit: buildInfo.gitCommit,
      dbHost: config.db.host,
      receiptsBucket: config.receipts.bucket,
      s3Endpoint: config.receipts.endpoint || 'aws',
    });
    if (config.missing.length > 0) {
      logger.error('required configuration is missing, readiness will report 503', { missingConfig: config.missing });
    }
  });

  // Kubernetes sends SIGTERM before removing the pod. Stop accepting new
  // connections, let in-flight requests finish, then exit.
  function shutdown(signal) {
    logger.info('shutdown requested', { signal });
    server.close(() => {
      logger.info('shutdown complete');
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

if (require.main === module) {
  main();
}

module.exports = { createApp };
