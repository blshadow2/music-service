# 음악 플레이리스트 서버 이미지 (Express 5 + Prisma 7, tsx로 실행)
FROM node:22-bookworm-slim

WORKDIR /app

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates openssl python3-venv \
 && rm -rf /var/lib/apt/lists/*

# 의존성 설치. postinstall의 prisma generate가 사용할 DIRECT_URL에
# 빌드할 때만 쓰는 임시 값을 넣는다 (실제 DB에는 접속하지 않음).
COPY package.json package-lock.json prisma.config.ts tsconfig.json ./
COPY prisma ./prisma
RUN DIRECT_URL="postgresql://build:build@localhost:5432/build" npm ci \
 && npm cache clean --force

COPY requirements.txt ./
RUN python3 -m venv /opt/ytmusic-venv \
 && /opt/ytmusic-venv/bin/python -m pip install --no-cache-dir -r requirements.txt

COPY src ./src
COPY public ./public
COPY scripts ./scripts

ENV NODE_ENV=production \
    PORT=3000 \
    PYTHON_BIN=/opt/ytmusic-venv/bin/python

RUN test -x node_modules/@prisma/engines/schema-engine-debian-openssl-3.0.x \
 || { echo 'Prisma schema engine for Debian OpenSSL 3 is missing or not executable' >&2; exit 1; }

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/songs').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node_modules/.bin/tsx", "src/server.ts"]
