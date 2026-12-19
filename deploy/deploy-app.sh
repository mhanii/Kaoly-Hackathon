#!/usr/bin/env bash
set -euo pipefail

# Manual zero-touch-neighbours deploy for kaoly-app on the Dokploy host.
# Usage:
#   deploy/deploy-app.sh             # build HEAD on server, healthcheck, then swap kaoly-app
#   deploy/deploy-app.sh --rollback  # roll back kaoly-app to the previous image

SERVER="${DEPLOY_SERVER:-claude@95.111.248.108}"
APP_HOST="${DEPLOY_HOST:-kaoly.mhanii.com}"
PROXY_NETWORK="${DEPLOY_NETWORK:-dokploy-network}"
CONTAINER_NAME="kaoly-app"
STAGING_NAME="kaoly-app-staging"
IMAGE_REPO="kaoly-app"

REPO_ROOT="$(git rev-parse --show-toplevel)"
cd "$REPO_ROOT"

if [[ "${1:-}" == "--rollback" ]]; then
  echo "Rolling back ${CONTAINER_NAME} on ${SERVER}..."
  ssh -o BatchMode=yes "$SERVER" bash -s -- "$APP_HOST" "$PROXY_NETWORK" "$CONTAINER_NAME" <<'REMOTE_ROLLBACK'
set -euo pipefail
APP_HOST="$1"
PROXY_NETWORK="$2"
CONTAINER_NAME="$3"
PREV_FILE="$HOME/kaoly/previous_image"

if [[ ! -s "$PREV_FILE" ]]; then
  echo "No previous image recorded in $PREV_FILE" >&2
  exit 1
fi
PREV_IMAGE="$(cat "$PREV_FILE")"
[[ -s "$HOME/kaoly/known.json" ]] || { echo "No $HOME/kaoly/known.json on the server: refusing to start without the names list" >&2; exit 1; }
if ! docker image inspect "$PREV_IMAGE" >/dev/null 2>&1; then
  echo "Previous image $PREV_IMAGE not found locally on server" >&2
  exit 1
fi

if docker ps -a --format '{{.Names}}' | grep -qx "$CONTAINER_NAME"; then
  docker rm -f "$CONTAINER_NAME" >/dev/null
fi

docker run -d \
  --name "$CONTAINER_NAME" \
  --restart unless-stopped \
  -v kaoly-app-data:/data \
  --memory 768m \
  --network "$PROXY_NETWORK" \
  --env-file "$HOME/kaoly/.env" \
  -v "$HOME/kaoly/known.json:/run/private/known.json:ro" \
  -v "$HOME/kaoly/pitch:/app/public/pitch:ro" \
  -e PRIVACY_KNOWN=/run/private/known.json \
  --label "traefik.enable=true" \
  --label "traefik.docker.network=${PROXY_NETWORK}" \
  --label "traefik.http.routers.${CONTAINER_NAME}-web.entrypoints=web" \
  --label "traefik.http.routers.${CONTAINER_NAME}-web.middlewares=redirect-to-https@file" \
  --label "traefik.http.routers.${CONTAINER_NAME}-web.rule=Host(\`${APP_HOST}\`) || Host(\`brevane.95.111.248.108.sslip.io\`)" \
  --label "traefik.http.routers.${CONTAINER_NAME}-web.service=${CONTAINER_NAME}" \
  --label "traefik.http.routers.${CONTAINER_NAME}-websecure.entrypoints=websecure" \
  --label "traefik.http.routers.${CONTAINER_NAME}-websecure.rule=Host(\`${APP_HOST}\`) || Host(\`brevane.95.111.248.108.sslip.io\`)" \
  --label "traefik.http.routers.${CONTAINER_NAME}-websecure.service=${CONTAINER_NAME}" \
  --label "traefik.http.routers.${CONTAINER_NAME}-websecure.tls=true" \
  --label "traefik.http.routers.${CONTAINER_NAME}-websecure.tls.certresolver=letsencrypt" \
  --label "traefik.http.services.${CONTAINER_NAME}.loadbalancer.server.port=3000" \
  "$PREV_IMAGE" >/dev/null

for i in $(seq 1 30); do
  status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$CONTAINER_NAME" 2>/dev/null || echo missing)"
  if [[ "$status" == "healthy" ]]; then
    echo "Rollback healthy: ${CONTAINER_NAME} -> ${PREV_IMAGE}"
    exit 0
  fi
  sleep 2
done
echo "Rollback container did not become healthy in time" >&2
docker logs --tail 40 "$CONTAINER_NAME" >&2 || true
exit 1
REMOTE_ROLLBACK
  exit 0
fi

GIT_SHA="$(git rev-parse --short=12 HEAD)"
IMAGE_TAG="${IMAGE_REPO}:${GIT_SHA}"
REMOTE_TMP="/tmp/kaoly-src-${GIT_SHA}-$$"

echo "Deploying ${IMAGE_TAG} to ${SERVER} (host: ${APP_HOST}, network: ${PROXY_NETWORK})..."

# 1. Stream clean committed web/ source via git archive (no node_modules, no .env, no data/)
ssh -o BatchMode=yes "$SERVER" "rm -rf '$REMOTE_TMP' && mkdir -p '$REMOTE_TMP'"
git archive --format=tar HEAD web .dockerignore | ssh -o BatchMode=yes "$SERVER" "tar -xf - -C '$REMOTE_TMP'"

# 1b. Names list for the privacy gateway: git-ignored, built locally from data/brevane.db, sent as a private file
#     (mode 644 inside a 700 directory), mounted read-only into the container. Never committed, never in the image.
KNOWN_LOCAL="$REPO_ROOT/web/.private/known.json"
if [[ ! -s "$KNOWN_LOCAL" ]]; then
  python3 "$REPO_ROOT/web/scripts/build-privacy.py" >/dev/null
fi
[[ -s "$KNOWN_LOCAL" ]] || { echo "web/.private/known.json missing: names would go unmasked. Run web/scripts/build-privacy.py (needs data/brevane.db)." >&2; exit 1; }
ssh -o BatchMode=yes "$SERVER" 'umask 077; mkdir -p "$HOME/kaoly"; chmod 700 "$HOME/kaoly"; cat > "$HOME/kaoly/known.json.new" && chmod 644 "$HOME/kaoly/known.json.new" && mv "$HOME/kaoly/known.json.new" "$HOME/kaoly/known.json"' < "$KNOWN_LOCAL"

# 1c. Pitch media (clips and an email of real people, shown with their agreement): git-ignored, sent privately,
#     mounted read-only. Only these names are ever sent; without them the page simply leaves them out.
PITCH_LOCAL="$REPO_ROOT/web/public/pitch"
ssh -o BatchMode=yes "$SERVER" 'mkdir -p "$HOME/kaoly/pitch" && chmod 755 "$HOME/kaoly/pitch"'
PITCH_FILES=()
for f in call-1.mp4 call-2.mp4 email.png captions.json; do [[ -s "$PITCH_LOCAL/$f" ]] && PITCH_FILES+=("$f"); done
if (( ${#PITCH_FILES[@]} )); then
  tar -C "$PITCH_LOCAL" --mode=644 -cf - "${PITCH_FILES[@]}" | ssh -o BatchMode=yes "$SERVER" 'tar -C "$HOME/kaoly/pitch" -xf -'
  echo "Pitch media sent: ${PITCH_FILES[*]}"
fi

# 2. Ensure ~/kaoly/.env (mode 600, SIGNING_SECRET never printed), build, healthcheck staging, then swap
ssh -o BatchMode=yes "$SERVER" bash -s -- "$REMOTE_TMP" "$IMAGE_TAG" "$APP_HOST" "$PROXY_NETWORK" "$CONTAINER_NAME" "$STAGING_NAME" <<'REMOTE_DEPLOY'
set -euo pipefail
REMOTE_TMP="$1"
IMAGE_TAG="$2"
APP_HOST="$3"
PROXY_NETWORK="$4"
CONTAINER_NAME="$5"
STAGING_NAME="$6"

cleanup() {
  rm -rf "$REMOTE_TMP"
  if docker ps -a --format '{{.Names}}' | grep -qx "$STAGING_NAME"; then
    docker rm -f "$STAGING_NAME" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

# Prepare ~/kaoly/.env safely with mode 600 and SIGNING_SECRET (never printed)
mkdir -p "$HOME/kaoly"
chmod 700 "$HOME/kaoly"
ENV_FILE="$HOME/kaoly/.env"
if [[ ! -f "$ENV_FILE" ]]; then
  umask 077
  SECRET="$(openssl rand -hex 32 2>/dev/null || python3 -c 'import secrets; print(secrets.token_hex(32))')"
  printf 'SIGNING_SECRET=%s\n' "$SECRET" > "$ENV_FILE"
  unset SECRET
  chmod 600 "$ENV_FILE"
else
  chmod 600 "$ENV_FILE"
  if ! grep -q '^SIGNING_SECRET=' "$ENV_FILE"; then
    umask 077
    SECRET="$(openssl rand -hex 32 2>/dev/null || python3 -c 'import secrets; print(secrets.token_hex(32))')"
    printf '\nSIGNING_SECRET=%s\n' "$SECRET" >> "$ENV_FILE"
    unset SECRET
  fi
fi

# Build Docker image from archived web/ source
echo "Building ${IMAGE_TAG}..."
docker build -t "$IMAGE_TAG" -f "${REMOTE_TMP}/web/Dockerfile" "${REMOTE_TMP}/web"

# Clean source directory immediately after build
rm -rf "$REMOTE_TMP"

# Remove any stale staging container (only ours)
if docker ps -a --format '{{.Names}}' | grep -qx "$STAGING_NAME"; then
  docker rm -f "$STAGING_NAME" >/dev/null
fi

# Start staging container WITHOUT exposing host ports or Traefik routing, and verify health first
echo "Checking health on ${STAGING_NAME}..."
docker run -d \
  --name "$STAGING_NAME" \
  --memory 768m \
  --network "$PROXY_NETWORK" \
  --env-file "$ENV_FILE" \
  -v "$HOME/kaoly/known.json:/run/private/known.json:ro" \
  -v "$HOME/kaoly/pitch:/app/public/pitch:ro" \
  -e PRIVACY_KNOWN=/run/private/known.json \
  --label "traefik.enable=false" \
  "$IMAGE_TAG" >/dev/null

STAGING_OK=0
for i in $(seq 1 30); do
  status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$STAGING_NAME" 2>/dev/null || echo missing)"
  if [[ "$status" == "healthy" ]]; then
    if docker exec "$STAGING_NAME" node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>r.json()).then(j=>process.exit(j.ok&&j.privacy===true?0:1)).catch(()=>process.exit(1))"; then
      STAGING_OK=1
      break
    fi
  elif [[ "$status" == "exited" || "$status" == "dead" ]]; then
    break
  fi
  sleep 2
done

if [[ "$STAGING_OK" -ne 1 ]]; then
  echo "Staging container failed healthcheck; leaving existing ${CONTAINER_NAME} untouched." >&2
  docker logs --tail 40 "$STAGING_NAME" >&2 || true
  exit 1
fi

docker rm -f "$STAGING_NAME" >/dev/null

# Record previous image for rollback before replacing live kaoly-app
PREV_IMAGE=""
if docker ps -a --format '{{.Names}}' | grep -qx "$CONTAINER_NAME"; then
  PREV_IMAGE="$(docker inspect --format '{{.Config.Image}}' "$CONTAINER_NAME" 2>/dev/null || true)"
  if [[ -n "$PREV_IMAGE" && "$PREV_IMAGE" != "$IMAGE_TAG" ]]; then
    printf '%s\n' "$PREV_IMAGE" > "$HOME/kaoly/previous_image"
    docker tag "$PREV_IMAGE" "kaoly-app:previous" >/dev/null 2>&1 || true
  fi
  docker rm -f "$CONTAINER_NAME" >/dev/null
fi

start_live() {
  local img="$1"
  docker run -d \
    --name "$CONTAINER_NAME" \
    --restart unless-stopped \
    -v kaoly-app-data:/data \
    --memory 768m \
    --network "$PROXY_NETWORK" \
    --env-file "$ENV_FILE" \
    -v "$HOME/kaoly/known.json:/run/private/known.json:ro" \
    -v "$HOME/kaoly/pitch:/app/public/pitch:ro" \
    -e PRIVACY_KNOWN=/run/private/known.json \
    --label "traefik.enable=true" \
    --label "traefik.docker.network=${PROXY_NETWORK}" \
    --label "traefik.http.routers.${CONTAINER_NAME}-web.entrypoints=web" \
    --label "traefik.http.routers.${CONTAINER_NAME}-web.middlewares=redirect-to-https@file" \
    --label "traefik.http.routers.${CONTAINER_NAME}-web.rule=Host(\`${APP_HOST}\`) || Host(\`brevane.95.111.248.108.sslip.io\`)" \
    --label "traefik.http.routers.${CONTAINER_NAME}-web.service=${CONTAINER_NAME}" \
    --label "traefik.http.routers.${CONTAINER_NAME}-websecure.entrypoints=websecure" \
    --label "traefik.http.routers.${CONTAINER_NAME}-websecure.rule=Host(\`${APP_HOST}\`) || Host(\`brevane.95.111.248.108.sslip.io\`)" \
    --label "traefik.http.routers.${CONTAINER_NAME}-websecure.service=${CONTAINER_NAME}" \
    --label "traefik.http.routers.${CONTAINER_NAME}-websecure.tls=true" \
    --label "traefik.http.routers.${CONTAINER_NAME}-websecure.tls.certresolver=letsencrypt" \
    --label "traefik.http.services.${CONTAINER_NAME}.loadbalancer.server.port=3000" \
    "$img" >/dev/null
  # Private Odoo, when installed: reachable from the app only.
  if docker network inspect kaoly-odoo-net >/dev/null 2>&1; then
    docker network connect kaoly-odoo-net "$CONTAINER_NAME" || echo "Odoo network not attached" >&2
  fi
}

echo "Starting live ${CONTAINER_NAME} (${IMAGE_TAG})..."
start_live "$IMAGE_TAG"

LIVE_OK=0
for i in $(seq 1 30); do
  status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$CONTAINER_NAME" 2>/dev/null || echo missing)"
  if [[ "$status" == "healthy" ]]; then
    LIVE_OK=1
    break
  elif [[ "$status" == "exited" || "$status" == "dead" ]]; then
    break
  fi
  sleep 2
done

if [[ "$LIVE_OK" -ne 1 ]]; then
  echo "Live container ${CONTAINER_NAME} failed healthcheck." >&2
  docker logs --tail 40 "$CONTAINER_NAME" >&2 || true
  if [[ -n "$PREV_IMAGE" ]] && docker image inspect "$PREV_IMAGE" >/dev/null 2>&1; then
    echo "Attempting automatic rollback to ${PREV_IMAGE}..." >&2
    docker rm -f "$CONTAINER_NAME" >/dev/null 2>&1 || true
    start_live "$PREV_IMAGE"
  fi
  exit 1
fi

docker tag "$IMAGE_TAG" "kaoly-app:latest"
printf '%s\n' "$IMAGE_TAG" > "$HOME/kaoly/current_image"
echo "Live and healthy: ${CONTAINER_NAME} (${IMAGE_TAG}) -> https://${APP_HOST}"
REMOTE_DEPLOY
