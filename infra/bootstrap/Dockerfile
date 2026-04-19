FROM node:22-bookworm-slim

WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/package.json
COPY services/api/package.json services/api/package.json
COPY services/orchestrator/package.json services/orchestrator/package.json

RUN npm ci

COPY . .

RUN npm run prisma:generate

CMD ["bash", "-lc", "npm run db:migrate:deploy -- --allow-contract && npm run storage:seed:dev && npm run db:seed:dev"]
