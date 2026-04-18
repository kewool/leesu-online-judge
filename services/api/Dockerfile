FROM node:22-bookworm-slim AS base

RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

FROM base AS deps

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/package.json
COPY services/api/package.json services/api/package.json
COPY services/orchestrator/package.json services/orchestrator/package.json

RUN npm ci

FROM deps AS builder

COPY . .

RUN npm run prisma:generate && npm run build --workspace api

FROM base AS runner

WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/package-lock.json ./package-lock.json
COPY --from=builder /app/services/api ./services/api
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/packages/generated ./packages/generated
COPY --from=builder /app/scripts ./scripts

EXPOSE 4000

CMD ["node", "services/api/dist/main.js"]
