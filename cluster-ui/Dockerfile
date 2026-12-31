# Stage 1: install dependencies and build
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --legacy-peer-deps
COPY . .
RUN npm run build

# Stage 2: serve the build
FROM node:22-alpine
# npm and yarn are not needed at runtime and bring their own vulnerable packages
RUN apk upgrade --no-cache \
    && rm -rf /usr/local/lib/node_modules /opt/yarn-* \
        /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
        /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
COPY --from=build --chown=node:node /app /app
USER node

# vite preview listens on 4173
EXPOSE 4173
CMD ["node", "node_modules/vite/bin/vite.js", "preview"]
