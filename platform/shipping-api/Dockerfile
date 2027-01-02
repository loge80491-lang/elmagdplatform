FROM node:22-alpine

ENV NODE_ENV=production
WORKDIR /app

COPY shipping-api/package.json ./package.json
RUN npm install --omit=dev --no-audit --no-fund \
    && npm cache clean --force

COPY shipping-api/src ./src
COPY shipping-api/db ./db
COPY shipping-api/scripts ./scripts
COPY backend/public/shipping-app ./public/shipping-app

RUN mkdir -p /var/lib/shipping-private-documents \
    && chown -R node:node /app /var/lib/shipping-private-documents

USER node
EXPOSE 8080
CMD ["node", "src/server.js"]
