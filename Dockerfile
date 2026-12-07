FROM node:20-alpine

RUN apk add --no-cache ffmpeg

WORKDIR /app
COPY package.json server.json LICENSE README.md ./
COPY bin ./bin
COPY src ./src

ENTRYPOINT ["node", "bin/hardsub-check.mjs", "--mcp"]
