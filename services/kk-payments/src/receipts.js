'use strict';

// Integration seam between the Kubernetes service and the serverless receipt
// chain. kk-payments writes one JSON receipt event per accepted payment to the
// receipts bucket. The ObjectCreated event on that bucket starts the chain
// (validator -> formatter -> notifier). The notifier's output is read back
// here so a kiosk can ask whether the customer's receipt went out.

const { S3Client, PutObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');

function createReceiptStore({ bucket, notificationsBucket, endpoint, region }) {
  const client = new S3Client({
    region,
    // Fail fast: a slow receipt store must not hold a payment response open.
    maxAttempts: 2,
    requestHandler: { connectionTimeout: 2000, requestTimeout: 3000 },
    // Credentials come from AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY (or an
    // IAM role on AWS). Nothing is read from disk or hard-coded.
    ...(endpoint ? { endpoint, forcePathStyle: true } : {}),
  });

  const keyFor = (receiptId) => `${receiptId}.json`;

  async function put(receipt) {
    const key = keyFor(receipt.receiptId);
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: JSON.stringify(receipt),
        ContentType: 'application/json',
      }),
    );
    return { bucket, key };
  }

  // Returns the notifier's record, or null while the chain has not finished.
  async function getNotification(receiptId) {
    try {
      const res = await client.send(new GetObjectCommand({ Bucket: notificationsBucket, Key: keyFor(receiptId) }));
      return JSON.parse(await res.Body.transformToString());
    } catch (error) {
      if (error.name === 'NoSuchKey' || error.$metadata?.httpStatusCode === 404) return null;
      throw error;
    }
  }

  return { put, getNotification };
}

module.exports = { createReceiptStore };
