FROM node:22-alpine
ENV NODE_ENV=production PORT=8080
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev || npm install --omit=dev
COPY src ./src
COPY scripts ./scripts
COPY public ./public
COPY *.sql ./
USER node
EXPOSE 8080
CMD ["node","src/server.js"]
