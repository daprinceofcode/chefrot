#!/usr/bin/env bash
set -euo pipefail

# ChefRot VPS Setup Script (Ubuntu / Debian)
# Installs Docker + Compose, optional HTTPS via Caddy, firewall rules,
# creates .env, adds swap on low-RAM servers, and launches ChefRot with
# yt-dlp, ffmpeg, faster-whisper, and tesseract-ocr bundled inside Docker.

echo "=========================================="
echo "  ChefRot VPS Setup"
echo "=========================================="
echo ""

# 1. Require root / sudo
if [[ "${EUID}" -ne 0 ]]; then
  echo "Please run this script with sudo: sudo bash setup-vps.sh"
  exit 1
fi

# 2. Verify we're inside the ChefRot project directory
if [[ ! -f "Dockerfile" || ! -f "docker-compose.yml" ]]; then
  echo "Error: Run this script from inside your ChefRot project folder"
  echo "(the folder containing Dockerfile and docker-compose.yml)."
  exit 1
fi

# 3. Verify Ubuntu / Debian (apt-get)
if ! command -v apt-get >/dev/null 2>&1; then
  echo "Error: This script currently supports Ubuntu/Debian servers (apt-get)."
  exit 1
fi

# 4. Gather configuration (supports non-interactive env vars too)
DOMAIN="${CHEFROT_DOMAIN:-}"
if [[ -z "${DOMAIN}" && -t 0 ]]; then
  read -r -p "Domain for free automatic HTTPS (e.g. recipes.yourdomain.com, leave blank for IP:3000): " DOMAIN || true
fi
DOMAIN="$(echo "${DOMAIN}" | sed 's|^https\?://||; s|/.*$||; s/[[:space:]]//g')"

WHISPER_MODEL="${LOCAL_WHISPER_MODEL:-}"
if [[ -z "${WHISPER_MODEL}" && -t 0 ]]; then
  read -r -p "Whisper model [base.en] (tiny.en / base.en / small.en): " WHISPER_MODEL || true
fi
WHISPER_MODEL="${WHISPER_MODEL:-base.en}"

GEMINI_KEY="${GEMINI_API_KEY:-}"
if [[ -z "${GEMINI_KEY}" && -t 0 ]]; then
  read -r -s -p "Optional Gemini API key (leave blank to run without Gemini): " GEMINI_KEY || true
  echo ""
fi

# Detect public IP for IP-only fallback APP_URL
PUBLIC_IP="$(curl -fsS --max-time 4 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')"
if [[ -n "${DOMAIN}" ]]; then
  APP_URL="https://${DOMAIN}"
else
  APP_URL="http://${PUBLIC_IP}:3000"
fi

echo ""
echo "-> Target URL:     ${APP_URL}"
echo "-> Whisper model:  ${WHISPER_MODEL}"
echo "-> Gemini polish:  $([[ -n "${GEMINI_KEY}" ]] && echo "enabled" || echo "skipped (100% local)")"
echo ""

# 5. Install base prerequisites
echo "[1/6] Installing system prerequisites..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y --no-install-recommends ca-certificates curl gnupg lsb-release

# 6. Install Docker Engine + Compose plugin (if missing)
if ! command -v docker >/dev/null 2>&1; then
  echo "[2/6] Installing Docker Engine & Compose plugin..."
  install -m 0755 -d /etc/apt/keyrings
  . /etc/os-release
  curl -fsSL "https://download.docker.com/linux/${ID}/gpg" | gpg --dearmor --yes -o /etc/apt/keyrings/docker.gpg
  chmod a+r /etc/apt/keyrings/docker.gpg
  echo \
    "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/${ID} \
    ${VERSION_CODENAME} stable" > /etc/apt/sources.list.d/docker.list
  apt-get update -y
  apt-get install -y --no-install-recommends docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  systemctl enable --now docker
else
  echo "[2/6] Docker already installed — skipping."
fi

# 7. Ensure at least 2 GB swap on small VPS instances (helps Docker build + Whisper)
TOTAL_RAM_MB="$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)"
SWAP_MB="$(awk '/SwapTotal/ {print int($2/1024)}' /proc/meminfo)"
if [[ "${TOTAL_RAM_MB}" -lt 3200 && "${SWAP_MB}" -lt 1024 && ! -f /swapfile ]]; then
  echo "[3/6] Detected ${TOTAL_RAM_MB} MB RAM — creating 2 GB swapfile for smoother builds & Whisper..."
  fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  if ! grep -q '^/swapfile ' /etc/fstab; then
    echo '/swapfile none swap sw 0 0' >> /etc/fstab
  fi
else
  echo "[3/6] Memory/swap looks good (${TOTAL_RAM_MB} MB RAM, ${SWAP_MB} MB swap)."
fi

# 8. Create .env (preserve existing unless absent)
WRITE_ENV=true
if [[ -f ".env" && -t 0 ]]; then
  read -r -p "An existing .env file was found. Overwrite it? [y/N]: " OVERWRITE || true
  if [[ ! "${OVERWRITE}" =~ ^[Yy]$ ]]; then
    WRITE_ENV=false
    echo "Keeping existing .env file."
  fi
fi

if [[ "${WRITE_ENV}" == "true" ]]; then
  echo "[4/6] Writing .env..."
  cat > .env <<EOF
APP_URL="${APP_URL}"
GEMINI_API_KEY="${GEMINI_KEY}"
LOCAL_WHISPER_MODEL="${WHISPER_MODEL}"
LOCAL_WHISPER_LANG=""
WHISPER_CACHE_DIR="/data/whisper-cache"
YTDLP_COOKIES_FILE=""
EOF
  chmod 600 .env
else
  echo "[4/6] Using existing .env."
fi

# 9. Optional Caddy reverse proxy for automatic HTTPS
if [[ -n "${DOMAIN}" ]]; then
  echo "[5/6] Setting up automatic HTTPS with Caddy for ${DOMAIN}..."
  if ! command -v caddy >/dev/null 2>&1; then
    apt-get install -y --no-install-recommends debian-keyring debian-archive-keyring apt-transport-https
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -y
    apt-get install -y caddy
  fi

  cat > /etc/caddy/Caddyfile <<EOF
${DOMAIN} {
    reverse_proxy 127.0.0.1:3000
}
EOF
  systemctl enable caddy
  systemctl restart caddy
else
  echo "[5/6] No domain provided — skipping Caddy HTTPS setup (accessible on port 3000)."
fi

# Configure UFW firewall safely if installed
if command -v ufw >/dev/null 2>&1; then
  ufw allow OpenSSH >/dev/null 2>&1 || ufw allow 22/tcp >/dev/null 2>&1 || true
  if [[ -n "${DOMAIN}" ]]; then
    ufw allow 80/tcp >/dev/null 2>&1 || true
    ufw allow 443/tcp >/dev/null 2>&1 || true
  else
    ufw allow 3000/tcp >/dev/null 2>&1 || true
  fi
fi

# 10. Build and start ChefRot container
echo "[6/6] Building and starting ChefRot (first build takes a few minutes)..."
docker compose up --build -d

# Wait briefly for the server to come up and verify local video tools
echo ""
echo "Waiting for ChefRot to start..."
STATUS_JSON=""
for _ in $(seq 1 20); do
  if STATUS_JSON="$(curl -fsS http://127.0.0.1:3000/api/local-video/status 2>/dev/null)"; then
    break
  fi
  sleep 2
done

echo ""
echo "=========================================="
echo "  ChefRot is up and running!"
echo "=========================================="
echo ""
echo "  Open ChefRot:   ${APP_URL}"
if [[ -n "${STATUS_JSON}" ]]; then
  echo "  Video tools:    ${STATUS_JSON}"
fi
echo ""
echo "  Next steps:"
if [[ -n "${DOMAIN}" ]]; then
  echo "  1. Make sure DNS A record for ${DOMAIN} points to ${PUBLIC_IP}."
  echo "  2. In Firebase Console -> Authentication -> Settings -> Authorized domains,"
  echo "     add: ${DOMAIN}"
else
  echo "  1. In Firebase Console -> Authentication -> Settings -> Authorized domains,"
  echo "     add: ${PUBLIC_IP}"
  echo "     (Tip: Google Sign-In works best over HTTPS with a domain name.)"
fi
echo "  3. On your iPhone, open ${APP_URL} in Safari to re-add ChefRot"
echo "     to your Home Screen and copy your new /?import= Shortcut link."
echo ""
echo "  Useful commands:"
echo "    Logs:    docker compose logs -f"
echo "    Update:  git pull && docker compose up --build -d"
echo "    Stop:    docker compose down"
echo ""
