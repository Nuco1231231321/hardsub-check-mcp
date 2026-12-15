FROM node:20-alpine

LABEL org.opencontainers.image.source="https://github.com/Nuco1231231321/hardsub-check-mcp"
LABEL org.opencontainers.image.description="Check soft vs burned-in video subtitles locally via ffprobe/ffmpeg and build safe FFmpeg commands."
LABEL org.opencontainers.image.licenses="MIT"
LABEL io.modelcontextprotocol.server.name="io.github.nuco1231231321/hardsub-check-mcp"

RUN apk add --no-cache ffmpeg

WORKDIR /app
COPY package.json server.json LICENSE README.md ./
COPY bin ./bin
COPY src ./src

ENTRYPOINT ["node", "bin/hardsub-check.mjs", "--mcp"]
