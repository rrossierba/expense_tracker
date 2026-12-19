FROM node:26-alpine

WORKDIR /app

# The official image ships an unprivileged "node" user: the container must not
# run as root. /app/.next is created here so the anonymous volume that
# compose.yaml mounts on it is owned by "node" too.
RUN mkdir -p /app/.next && chown -R node:node /app
USER node

# Install dependencies based on package.json
COPY --chown=node:node package.json package-lock.json ./
RUN npm install

# Copy source code
COPY --chown=node:node . .

EXPOSE 3000

ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

CMD ["npm", "run", "dev"]
