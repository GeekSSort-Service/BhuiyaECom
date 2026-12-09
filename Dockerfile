# The shop as a container image. Build with Kiri: `kiri compose --profile app build`
# The Next.js app. The Rust server (API, migrations) has its own Dockerfile in server/.
# Stages: deps -> build -> app.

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
