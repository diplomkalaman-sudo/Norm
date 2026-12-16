# Один образ: собранный сайт + сервер (ИИ, вход, силлабусы, согласование). Запуск — docker-compose.yml и README.md.

# ---------- Сборка ----------
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
RUN npm ci
COPY . .
RUN npm run build && npm run server:build

# ---------- Запуск ----------
FROM node:22-bookworm-slim AS runtime
# LibreOffice нужен только для скачивания в PDF. Без него: docker build --build-arg WITH_PDF=false .
ARG WITH_PDF=true
RUN if [ "$WITH_PDF" = "true" ]; then \
      apt-get update \
      && apt-get install -y --no-install-recommends libreoffice-writer-nogui fonts-liberation fonts-dejavu-core \
      && rm -rf /var/lib/apt/lists/*; \
    fi
ENV NODE_ENV=production \
    PORT=3001
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
RUN npm ci --omit=dev --workspace server --include-workspace-root=false && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY --from=build /app/server/dist ./server/dist
COPY server/templates ./server/templates
COPY server/migrations ./server/migrations
WORKDIR /app/server
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:3001/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "dist/index.js"]
