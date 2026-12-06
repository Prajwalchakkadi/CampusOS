FROM node:24-bookworm-slim

ENV NODE_ENV=production
ENV PORT=5000

WORKDIR /app/backend

COPY backend/package*.json ./

RUN npm ci --omit=dev && npm cache clean --force

COPY backend/ ./
COPY frontend/ /app/frontend/

USER node

EXPOSE 5000

CMD ["node", "server.js"]
