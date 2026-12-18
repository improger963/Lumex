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
  grep -E "^$2=" "$1" 2>/dev/null | head -1 | cut -d= -f2- | sed 's/^["'"'"']//; s/["'"'"']$//'
}
