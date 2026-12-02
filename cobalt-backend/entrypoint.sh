#!/bin/sh
set -eu

export API_PORT="${PORT:-${API_PORT:-7860}}"
export API_LISTEN_ADDRESS="${API_LISTEN_ADDRESS:-0.0.0.0}"
export CORS_WILDCARD="${CORS_WILDCARD:-1}"
export FORCE_LOCAL_PROCESSING="${FORCE_LOCAL_PROCESSING:-never}"

if [ -z "${API_URL:-}" ]; then
  if [ -n "${SPACE_HOST:-}" ]; then
    export API_URL="https://${SPACE_HOST}/"
  elif [ -n "${RENDER_EXTERNAL_URL:-}" ]; then
    export API_URL="${RENDER_EXTERNAL_URL%/}/"
  elif [ -n "${RAILWAY_PUBLIC_DOMAIN:-}" ]; then
    export API_URL="https://${RAILWAY_PUBLIC_DOMAIN}/"
  else
    export API_URL="http://localhost:${API_PORT}/"
  fi
fi

if [ -n "${COBALT_API_KEY:-}" ]; then
  node -e '
    const fs = require("fs");
    const key = String(process.env.COBALT_API_KEY || "").trim().toLowerCase();
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    if (!uuidRegex.test(key)) {
      console.error("ERROR: COBALT_API_KEY debe ser un UUID válido (ej: generado con crypto.randomUUID()).");
      process.exit(1);
    }
    fs.writeFileSync("/tmp/keys.json", JSON.stringify({ [key]: { limit: "unlimited" } }, null, 2));
  '
  export API_KEY_URL="file:///tmp/keys.json"
  export API_AUTH_REQUIRED="${API_AUTH_REQUIRED:-1}"
fi

if [ -n "${COOKIES_JSON:-}" ]; then
  node -e '
    const fs = require("fs");
    const parsed = JSON.parse(process.env.COOKIES_JSON);
    fs.writeFileSync("/tmp/cookies.json", JSON.stringify(parsed, null, 2));
  '
  export COOKIE_PATH="/tmp/cookies.json"
fi

exec node src/cobalt
