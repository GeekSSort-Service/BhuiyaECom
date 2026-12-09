# The shop as a container image. Build with Kiri: `kiri compose --profile app build`
# Stages: deps -> build -> app (the server), and migrate (brings the database up to date, then exits).

ARG NODE=24.23-bookworm-slim

# ---- deps ----
FROM node:${NODE} AS deps
WORKDIR /srv
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN pnpm install --frozen-lockfile

# ---- build ----
FROM deps AS build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm build

# ---- app ----
FROM node:${NODE} AS app
WORKDIR /srv
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /srv/.next/standalone ./
COPY --from=build --chown=node:node /srv/.next/static ./.next/static
COPY --from=build --chown=node:node /srv/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]

# ---- migrate ----
FROM node:${NODE} AS migrate
WORKDIR /srv
RUN npm install --no-save --no-audit --no-fund pg@8.23.1
COPY scripts/migrate.mjs scripts/migrate.mjs
COPY db/migrations db/migrations
USER node
CMD ["node", "scripts/migrate.mjs"]
