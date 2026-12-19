# Targets:
#   dev  - development: `next dev` with hot reload (compose.yaml)
#   prod - production: optimized build served by `next start` (compose.prod.yaml)

FROM node:26-alpine AS base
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
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/.next ./.next
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/next.config.ts ./
CMD ["npm", "run", "start"]
