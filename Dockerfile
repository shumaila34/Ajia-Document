FROM node:20-slim

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=7860

COPY --chown=node:node package.json ./
COPY --chown=node:node server.js ./
COPY --chown=node:node public ./public

RUN mkdir -p /app/data && chown node:node /app/data

USER node

EXPOSE 7860

CMD ["npm", "start"]
