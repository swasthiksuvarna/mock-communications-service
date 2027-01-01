#!/bin/sh
# Writes random local secrets to .env (git-ignored). Refuses to overwrite.
set -eu
[ -e .env ] && { echo ".env already exists" >&2; exit 1; }
umask 077
secret() { openssl rand -hex "$1"; }
cat > .env <<ENV
SEED_API_KEY=$(secret 32)
WS_TICKET_SECRET=$(secret 32)
POSTGRES_PASSWORD=$(secret 24)
APP_DB_PASSWORD=$(secret 24)
REDIS_PASSWORD=$(secret 24)
ENV
echo "wrote .env"
