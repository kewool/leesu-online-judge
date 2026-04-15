FROM node:22-bookworm-slim AS deps

WORKDIR /app
ENV NUXT_TELEMETRY_DISABLED=1

COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/package.json
COPY services/api/package.json services/api/package.json
COPY services/orchestrator/package.json services/orchestrator/package.json

RUN npm ci

FROM deps AS builder

COPY . .

RUN npm run build --workspace web

FROM node:22-bookworm-slim AS runner

WORKDIR /app
ENV NODE_ENV=production
ENV NUXT_TELEMETRY_DISABLED=1

COPY --from=builder /app/apps/web/.output ./apps/web/.output

EXPOSE 3000

CMD ["node", "apps/web/.output/server/index.mjs"]
