# Stage 1: Build Vite frontend and bundle Node.js server
FROM node:22-bookworm-slim AS builder

WORKDIR /app
COPY package.json ./
RUN npm install --legacy-peer-deps --no-audit --no-fund
COPY . .
RUN npm run build

# Stage 2: Production runtime with ffmpeg, yt-dlp, faster-whisper (CPU), and tesseract-ocr
FROM node:22-bookworm-slim AS runtime

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    ffmpeg \
    python3 \
    python3-pip \
    python3-venv \
    tesseract-ocr \
    tesseract-ocr-eng \
  && rm -rf /var/lib/apt/lists/*

# Install yt-dlp + faster-whisper (CPU-only, fast int8 transcription) in an isolated venv
RUN python3 -m venv /opt/venv \
  && /opt/venv/bin/pip install --no-cache-dir --upgrade pip \
  && /opt/venv/bin/pip install --no-cache-dir yt-dlp faster-whisper

ENV PATH="/opt/venv/bin:${PATH}"
ENV NODE_ENV=production
ENV PORT=3000
ENV WHISPER_CACHE_DIR=/data/whisper-cache
ENV LOCAL_WHISPER_MODEL=base.en

WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --legacy-peer-deps --no-audit --no-fund && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.js ./server.js

# Persistent cache directory for downloaded Whisper model weights
RUN mkdir -p /data/whisper-cache

EXPOSE 3000
CMD ["node", "server.js"]
