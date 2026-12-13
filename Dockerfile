FROM node:22-alpine AS build
WORKDIR /app
ARG VITE_SERVER_STORAGE=true
ENV VITE_SERVER_STORAGE=$VITE_SERVER_STORAGE

COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

COPY index.html ./
COPY vite.config.ts tsconfig.json ./
COPY src ./src
COPY public ./public
RUN npm run build

FROM node:22-alpine AS production-dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY --from=production-dependencies --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json ./
COPY --chown=node:node server ./server
COPY --from=build --chown=node:node /app/dist ./dist

USER node
EXPOSE 3000
CMD ["node", "server/index.mjs"]
