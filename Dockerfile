FROM node:22-alpine

WORKDIR /app

# tini for clean shutdowns (optional but nice)
RUN apk add --no-cache tini

COPY package.json package-lock.json* ./
RUN npm install --omit=dev

COPY src ./src

ENV NODE_ENV=production
ENTRYPOINT ["/sbin/tini","--"]
CMD ["node", "src/index.js"]
