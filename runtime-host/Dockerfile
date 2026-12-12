FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY runtime-host/ ./
USER node
EXPOSE 3000
CMD ["node", "server.mjs"]
