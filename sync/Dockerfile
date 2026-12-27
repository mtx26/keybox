# docker build -f sync/Dockerfile .
FROM node:24-alpine AS reader
WORKDIR /w
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund && node node_modules/esbuild/install.js
COPY web web
COPY tools tools
RUN npx esbuild tools/read.mjs tools/watch.mjs --bundle --platform=node --target=node20 --format=esm --out-extension:.js=.mjs --loader:.wasm=binary --log-level=error --outdir=/out

FROM alpine:3.23
RUN apk add --no-cache docker-cli github-cli nodejs python3
COPY --from=reader /out/ /app/
COPY sync/sync.py /app/sync.py
COPY LICENSE /app/LICENSE
ENV PYTHONDONTWRITEBYTECODE=1 DOCKER_CONFIG=/tmp GH_CONFIG_DIR=/tmp
# The state is written at each pass, at least once per INTERVAL.
HEALTHCHECK --interval=5m --start-period=3m CMD find "${STATE_FILE:-/state/state.json}" -mmin "-$((${INTERVAL:-3600} / 60 + 30))" | grep -q .
CMD ["python3", "/app/sync.py"]
