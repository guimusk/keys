# Keys Cloud API. In Coolify: Build Pack "Dockerfile", base directory cloud, Dockerfile location
# api/Dockerfile, port 3480. (The API is built with cloud/core beside it.)
# Secrets (DATABASE_URL, SECRETS_KEY, SMTP_URL) are pasted in Coolify, never here.
FROM node:24-alpine AS packages
WORKDIR /app
RUN npm install -g pnpm@12.21.0
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY core/package.json core/
COPY api/package.json api/

FROM packages AS build
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm --filter keys-cloud-api build

FROM packages AS production
RUN pnpm install --frozen-lockfile --prod
COPY --from=build /app/core/dist core/dist
COPY --from=build /app/api/dist api/dist

FROM node:24-alpine
ENV NODE_ENV=production PORT=3480
COPY --from=production /app /app
WORKDIR /app/api
USER node
EXPOSE 3480
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:3480/health >/dev/null || exit 1
CMD ["node", "dist/main.js"]
