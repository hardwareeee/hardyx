FROM node:24-bookworm-slim
WORKDIR /app
COPY LICENSE NOTICE ./
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY tsconfig.json environment.d.ts ./
COPY src ./src
RUN npm run build && npm prune --omit=dev --ignore-scripts
USER node
CMD ["node", "dist/src/index.js"]
