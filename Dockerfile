# Cloudy, hosted.
#
# Stage 1 builds the interface, stage 2 runs the same Express service the
# desktop app bundles, with yt-dlp and ffmpeg on PATH and a volume for the
# audio cache and the cloud accounts.
FROM node:22-bookworm-slim AS ui
ENV CLOUDY_NO_ELECTRON=1
WORKDIR /app
COPY . .
# The Electron download is not needed to build the renderer, and skipping
# postinstall keeps the image small.
RUN npm ci --ignore-scripts && npm run build

FROM node:22-bookworm-slim
ARG TARGETARCH
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*
# The self-contained yt-dlp build, so no Python is needed at runtime.
RUN case "$TARGETARCH" in \
      arm64|aarch64) YT=yt-dlp_linux_aarch64 ;; \
      *) YT=yt-dlp_linux ;; \
    esac \
 && curl -fsSL "https://github.com/yt-dlp/yt-dlp/releases/latest/download/${YT}" -o /usr/local/bin/yt-dlp \
 && chmod +x /usr/local/bin/yt-dlp \
 && yt-dlp --version

WORKDIR /app
COPY --from=ui /app/dist ./dist
COPY server ./server
RUN cd server && npm ci --omit=dev

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3456 \
    CLOUDY_HOSTED=1 \
    CLOUDY_DATA_DIR=/data \
    CLOUDY_AUDIO_DIR=/data/audio \
    CLOUDY_LYRICS_DIR=/data/lyrics

EXPOSE 3456
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD curl -fsS "http://127.0.0.1:${PORT}/health" || exit 1

CMD ["node", "server/index.js"]
