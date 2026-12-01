# Local runtime for the receipt chain: serverless-offline + serverless-s3-local.
# On AWS none of this is used; the functions run on Lambda and the buckets are real.
#
#   docker build -t kk-receipt-chain:dev serverless/receipt-chain
FROM node:22.11.0-alpine3.20

WORKDIR /app

COPY package*.json ./
RUN npm ci --no-audit --no-fund

COPY serverless.yml ./
COPY src ./src

# AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY below are the emulator's fixed,
# publicly documented key pair. They grant nothing outside this container.
# The S3 emulator keeps its objects under /data (a named volume in ci/docker-compose.yml).
RUN mkdir -p /data /app/.serverless && chown -R node:node /data /app
ENV STAGE=staging \
    S3_DATA_DIR=/data \
    S3_ENDPOINT=http://127.0.0.1:4569 \
    AWS_REGION=af-south-1 \
    AWS_ACCESS_KEY_ID=S3RVER \
    AWS_SECRET_ACCESS_KEY=S3RVER \
    SLS_TELEMETRY_DISABLED=1 \
    SLS_NOTIFICATIONS_MODE=off
USER node

EXPOSE 4569

HEALTHCHECK --interval=10s --timeout=3s --start-period=40s --retries=5 \
  CMD nc -z 127.0.0.1 4569

CMD ["sh", "-c", "exec node_modules/.bin/serverless offline start --stage \"$STAGE\""]
