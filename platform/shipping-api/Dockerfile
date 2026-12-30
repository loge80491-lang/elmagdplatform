FROM node:22-alpine

ENV NODE_ENV=production
WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund \
    && npm cache clean --force

COPY src ./src
COPY db ./db
COPY scripts ./scripts

RUN mkdir -p /var/lib/shipping-private-documents \
    && chown -R node:node /app /var/lib/shipping-private-documents

USER node
EXPOSE 8080
CMD ["node", "src/server.js"]
