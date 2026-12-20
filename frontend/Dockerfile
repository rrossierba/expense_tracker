# Targets:
#   dev  - development: `next dev` with hot reload (compose.yaml)
#   prod - production: optimized build served by `next start` (compose.prod.yaml)

FROM node:26-alpine AS base
# Security fixes released after the base image was built
RUN apk upgrade --no-cache
WORKDIR /app
# The official image ships an unprivileged "node" user: the container must not
# run as root. /app/.next is created here so the anonymous volume that
# compose.yaml mounts on it is owned by "node" too.
RUN mkdir -p /app/.next && chown -R node:node /app
USER node
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"
EXPOSE 3000


FROM base AS dev
COPY --chown=node:node package.json package-lock.json ./
RUN npm install
COPY --chown=node:node . .
CMD ["npm", "run", "dev"]


FROM base AS build
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci
COPY --chown=node:node . .
# NEXT_PUBLIC_* values are inlined into the JavaScript bundle at build time
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL}
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build && npm prune --omit=dev


FROM base AS prod
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
# npm is only needed to install and build: the scan flags the copies of tar,
# glob and minimatch bundled with it, and the server runs without it
USER root
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
USER node
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/.next ./.next
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/next.config.ts ./
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:3000/favicon.ico').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "node_modules/next/dist/bin/next", "start"]
