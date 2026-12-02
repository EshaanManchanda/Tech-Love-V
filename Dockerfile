# syntax=docker/dockerfile:1
# One Dockerfile, two images (build from the repo root):
#   docker build -t clp-server .               -> api + worker (the default; what Render builds)
#   docker build -t clp-web --target web .     -> Next.js web app (local/self-host; production web is on Vercel)
# docker-compose.yml (`--profile app`) runs all three locally.

ARG NODE_IMAGE=node:24-bookworm-slim

# ---- all workspace deps (incl. dev, for tsc / next build) ----
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
COPY packages/sdk/package.json packages/sdk/
RUN npm ci --no-audit --no-fund

# ---- web ----
FROM deps AS web-build
# NEXT_PUBLIC_* are baked into the bundle at build time.
ARG NEXT_PUBLIC_API_URL=http://localhost:4000
ARG NEXT_PUBLIC_SITE_URL=http://localhost:3000
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL NEXT_TELEMETRY_DISABLED=1 NEXT_OUTPUT=standalone
# apps/web imports the site content JSON from the repo root.
COPY marketing-site/*.json marketing-site/
COPY apps/web apps/web
RUN npm run build -w apps/web

FROM ${NODE_IMAGE} AS web
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=web-build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=web-build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=web-build --chown=node:node /app/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]

# ---- api + worker ----
FROM deps AS server-build
COPY apps/api apps/api
COPY apps/worker apps/worker
RUN npm run build -w apps/api && npm run build -w apps/worker

FROM ${NODE_IMAGE} AS server-deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
COPY packages/sdk/package.json packages/sdk/
RUN npm ci --omit=dev --no-audit --no-fund -w apps/api -w apps/worker

# Last stage = default build target, so Render needs no target setting.
FROM ${NODE_IMAGE} AS server
WORKDIR /app
ENV NODE_ENV=production
COPY --from=server-deps /app/node_modules ./node_modules
COPY --from=server-deps /app/package.json ./
COPY --from=server-build /app/apps/api/package.json /app/apps/api/
COPY --from=server-build /app/apps/api/dist /app/apps/api/dist
COPY --from=server-build /app/apps/worker/package.json /app/apps/worker/
COPY --from=server-build /app/apps/worker/dist /app/apps/worker/dist
COPY scripts/start-server.sh ./scripts/
USER node
EXPOSE 4000
# Runs api + worker together (Render's free plan has no background-worker type).
# Compose overrides this to run each one in its own container.
CMD ["bash", "scripts/start-server.sh"]
