# BombaNotes API container: Google Cloud Run (or any Docker host).
#   gcloud run deploy ... --source server     (Cloud Build builds this file)
#   docker build -t bombanotes-api server/    (local)
# The app listens on $PORT (Cloud Run sets 8080). Secrets come from the environment, never the image.
ARG NODE_IMAGE=node:22-slim

# ---------- build: install, generate the Prisma client, compile TypeScript ----------
FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
# postinstall runs `prisma generate`, so the schema must be present first.
RUN npm ci --no-audit --no-fund
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

# ---------- runtime ----------
FROM ${NODE_IMAGE}
ENV NODE_ENV=production \
    PORT=8080
WORKDIR /app
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
# src (with the generated client) + scripts + data let the same image run one-off jobs:
#   npm run db:deploy | npm run db:check | npm run resources:import | npm run admin:create
COPY --from=build --chown=node:node /app/src ./src
COPY --chown=node:node package.json prisma.config.ts tsconfig.json ./
COPY --chown=node:node prisma ./prisma
COPY --chown=node:node scripts ./scripts
COPY --chown=node:node data ./data
USER node
EXPOSE 8080
CMD ["node", "dist/index.js"]
