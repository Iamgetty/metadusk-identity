FROM node:25-bookworm-slim@sha256:81db02c4b671288a03915da9534dbd54f96d0e7c24d80ccc54f5b36b2e684370

ENV NODE_ENV=staging \
    PORT=8788 \
    HOST=0.0.0.0 \
    IDENTITY_PERSISTENCE=memory \
    IDENTITY_SELF_HOSTED_NETWORK_MODE=container \
    IDENTITY_SELF_HOSTED_REQUIRE_HEALTHCHECK=true

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=optional --omit=dev --no-audit --no-fund

COPY src ./src
COPY scripts ./scripts

USER node
EXPOSE 8788

HEALTHCHECK --interval=30s --timeout=6s --start-period=15s --retries=3 \
  CMD ["node", "scripts/verify-self-hosted-health.mjs"]

ENTRYPOINT ["sh", "-c", "node scripts/self-hosted-preflight.mjs && exec node src/index.mjs"]
