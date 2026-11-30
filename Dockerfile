# Machine Maintenance Tracker (ระบบต้นฉบับแท้ Node.js 22 + Express + SQLite)
FROM node:22-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \
    NODE_ENV=production \
    PORT=3000 \
    TZ=Asia/Bangkok \
    CLOUD=true

# Install Thai fonts and essential runtime packages
RUN apt-get update && apt-get install -y --no-install-recommends \
        fonts-thai-tlwg \
        ca-certificates \
        tzdata \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Cache dependencies
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev || npm install --omit=dev

# Copy application source
COPY . .

# Ensure persistent directories exist
RUN mkdir -p /app/db /app/uploads /app/rev_images /app/shift_images \
             /app/check_images /app/spare_images /app/ALL_QR/machine/png /app/ALL_QR/spare/png \
             /data/trace

EXPOSE 3000

# Health check
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "--max-old-space-size=4096", "server.js"]
