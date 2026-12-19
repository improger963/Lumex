#!/usr/bin/env bash
# LUMEX production helpers — shared by deploy/backup/restore scripts.
# Sourced, never executed directly. sudo-aware Docker, mirrors scripts/_common.sh.
set -uo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"   # <root>/deploy
ROOT_DIR="$(cd "$DEPLOY_DIR/.." && pwd)"
COMPOSE_FILE="$ROOT_DIR/compose.prod.yaml"
ENV_FILE="$DEPLOY_DIR/.env.prod"
PROD_ENV_DIR="$DEPLOY_DIR/../backups"

info() { printf '\033[36m[prod]\033[0m %s\n' "$*"; }
ok()   { printf '\033[32m[ ok ]\033[0m %s\n' "$*"; }
warn() { printf '\033[33m[warn]\033[0m %s\n' "$*"; }
err()  { printf '\033[31m[fail]\033[0m %s\n' "$*" >&2; }
die()  { err "$*"; exit 1; }

DOCKER_CMD=""
detect_docker() {
  [ -n "$DOCKER_CMD" ] && return 0
  command -v docker >/dev/null 2>&1 || die "docker CLI not found on PATH."
  if docker info >/dev/null 2>&1; then
    DOCKER_CMD="docker"
  elif sudo -n docker info >/dev/null 2>&1; then
    DOCKER_CMD="sudo -n docker"
  else
    DOCKER_CMD="sudo docker"
  fi
  export DOCKER_CMD
}

# compose <args...> — runs docker compose against the production file + env.
compose() {
  detect_docker
  ( cd "$ROOT_DIR" && $DOCKER_CMD compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@" )
}

require_env() {
  [ -f "$ENV_FILE" ] || die "missing $ENV_FILE — copy deploy/.env.prod.example and fill it."
  [ -f "$DEPLOY_DIR/server.prod.env" ] || die "missing $DEPLOY_DIR/server.prod.env — copy deploy/server.prod.env.example and fill it."
}

# Load a few plain values from the env files for local shell use.
read_env_val() { # file KEY
  grep -E "^$2=" "$1" 2>/dev/null | head -1 | cut -d= -f2- | sed -E "s/^[\x27\x22]+//; s/[\x27\x22]+$//"
}

# --- Audit F03: compose volume naming -----------------------------------------
# Compose prefixes every logical volume with the project name, so the volume
# declared as `lumex_media_public` in compose.prod.yaml actually exists on the
# host as `lumex-prod_lumex_media_public`. Scripts that mount volumes by hand
# must use the prefixed name — mounting the bare logical name silently creates
# an EMPTY volume and backs up nothing.
COMPOSE_PROJECT="${COMPOSE_PROJECT_NAME:-$(grep -E '^name:' "$COMPOSE_FILE" | head -1 | awk '{print $2}' | tr -d '\"' )}"
COMPOSE_PROJECT="${COMPOSE_PROJECT:-lumex-prod}"

resolve_volume() { # logical-volume-name → prefixed full name (fails if absent)
  local logical="$1" full="${COMPOSE_PROJECT}_$1"
  detect_docker
  $DOCKER_CMD volume inspect "$full" >/dev/null 2>&1 \
    || die "volume $full not found — has the stack ever been provisioned? (logical: $logical, project: $COMPOSE_PROJECT)"
  printf '%s\n' "$full"
}

# --- Audit F04: immutable image identity ---------------------------------------
# `latest` tags are mutable; the backup manifest records the actual image IDs
# so a restore can retag the exact release that produced the data.
image_id() { # image-ref → sha256:... digest (empty if the image is absent)
  detect_docker
  $DOCKER_CMD image inspect "$1" --format '{{.Id}}' 2>/dev/null || true
}
