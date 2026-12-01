# Build context is this directory:
#   docker build -t kk-payments:dev services/kk-payments

# Stage 1: build dist/ with the full toolchain
FROM node:22.11.0-alpine3.20 AS build

WORKDIR /app

COPY package*.json ./
RUN npm ci --no-audit --no-fund

COPY src ./src
COPY scripts ./scripts

# Stamped into dist/build-info.json and reported by /health and /metrics.
ARG APP_VERSION=""
ARG GIT_COMMIT="local"
ARG BUILD_NUMBER="local"
RUN APP_VERSION="$APP_VERSION" GIT_COMMIT="$GIT_COMMIT" BUILD_NUMBER="$BUILD_NUMBER" npm run build


# Stage 2: production dependencies only (no eslint, no test tooling)
FROM node:22.11.0-alpine3.20 AS deps

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund


# Stage 3: minimal runtime
FROM alpine:3.24 AS production

# Node.js runtime only. A fixed numeric UID lets Kubernetes enforce runAsNonRoot.
RUN apk add --no-cache nodejs \
    && addgroup -S -g 10001 kijani \
    && adduser -S -u 10001 -G kijani kijani

WORKDIR /app

COPY --from=deps  --chown=kijani:kijani /app/node_modules ./node_modules
COPY --from=build --chown=kijani:kijani /app/dist ./dist
COPY --from=build --chown=kijani:kijani /app/package.json ./package.json

ENV NODE_ENV=production
USER 10001

EXPOSE 3001

HEALTHCHECK --interval=10s --timeout=3s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3001/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"

CMD ["node", "dist/server.js"]
