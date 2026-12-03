FROM node:24-bookworm-slim AS build

WORKDIR /app

COPY package.json package-lock.json ./
COPY client/package.json ./client/package.json
COPY server/package.json ./server/package.json
RUN npm ci

COPY client ./client
COPY server ./server

RUN npx prisma generate --schema server/prisma/schema.prisma \
    && npm run build --workspace client \
    && npm run build --workspace server

FROM build AS migrate
USER node
CMD ["npm", "run", "db:migrate:deploy", "--workspace", "server"]

FROM node:24-bookworm-slim AS api

ENV NODE_ENV=production
ENV PORT=4000

RUN apt-get update \
    && apt-get install -y --no-install-recommends libreoffice-writer libreoffice-impress fonts-liberation \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json ./
COPY client/package.json ./client/package.json
COPY server/package.json ./server/package.json
RUN npm ci --omit=dev

COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /app/server/dist ./server/dist

RUN mkdir -p /app/server/storage/notes /app/server/storage/tutors \
    /app/server/storage/students /app/server/storage/media \
    && chown -R node:node /app/server

WORKDIR /app/server
USER node

EXPOSE 4000
CMD ["node", "dist/src/server.js"]

FROM nginx:stable-alpine AS web

COPY client/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/client/dist /usr/share/nginx/html

EXPOSE 80
