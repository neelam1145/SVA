FROM node:22-slim

ARG OS_PATCH_DAY=default
RUN apt-get update && apt-get full-upgrade -y --no-install-recommends && rm -rf /var/lib/apt/lists/*

WORKDIR /app/Backend

# Reuse only npm's content cache. npm ci still verifies the lockfile on every install.
RUN --mount=type=bind,source=Backend/package.json,target=/tmp/package.json \
    --mount=type=bind,source=Backend/package-lock.json,target=/tmp/package-lock.json \
    --mount=type=cache,target=/root/.npm,id=sva-build-cache \
    cp /tmp/package*.json . && npm ci --prefer-offline --omit=dev --no-audit --no-fund \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack

# The runtime account can write application data, but cannot rewrite source or dependencies.
RUN --mount=type=bind,source=.,target=/src \
    cp -R /src/Backend/. /app/Backend/ && cp -R /src/Frontend /app/Frontend \
    && chmod -R a+rX /app/Frontend /app/Backend \
    && mkdir -p data backups uploads/profile-pics uploads/receipts uploads/study-material \
    && chown -R node:node data backups uploads

ENV NODE_ENV=production
ENV PORT=5000
USER node

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 5000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.js"]
