'use strict';

const { S3Client, GetObjectCommand, PutObjectCommand } = require('@aws-sdk/client-s3');

let client;

// S3_ENDPOINT is only set when running against the local S3 emulator. On AWS
// it is unset and the SDK uses the function's IAM role and the regional endpoint.
function getClient() {
  if (!client) {
    const endpoint = process.env.S3_ENDPOINT;
    client = new S3Client({
      region: process.env.AWS_REGION || 'af-south-1',
      ...(endpoint ? { endpoint, forcePathStyle: true } : {}),
    });
  }
  return client;
}

const store = {
  async getJson(bucket, key) {
    const res = await getClient().send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    return JSON.parse(await res.Body.transformToString());
  },
  async getText(bucket, key) {
    const res = await getClient().send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    return res.Body.transformToString();
  },
  async putJson(bucket, key, value) {
    await getClient().send(
      new PutObjectCommand({ Bucket: bucket, Key: key, Body: JSON.stringify(value), ContentType: 'application/json' }),
    );
  },
};

// S3 event keys are URL-encoded and use + for spaces.
function recordsOf(event) {
  return (event.Records || []).map((r) => ({
    bucket: r.s3.bucket.name,
    key: decodeURIComponent(r.s3.object.key.replace(/\+/g, ' ')),
  }));
}

module.exports = { store, recordsOf };
