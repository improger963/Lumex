#!/usr/bin/env bash
# LUMEX development orchestration — shared helpers.
# Sourced by the other scripts in this directory. Not meant to be run directly.
#
# Design goals (see root README):
#   * Reliable process tracking via PID files + independent process groups.
#   * Graceful shutdown (SIGTERM, then SIGKILL after a timeout).
#   * Port-conflict detection before starting anything.
#   * Duplicate-process prevention (a service already tracked is skipped).
#   * Never touches processes it did not start; never deletes Docker volumes.
#   * Supports the local sudo-based Docker configuration transparently.

set -uo pipefail

# --- Paths -------------------------------------------------------------------
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
RUN_DIR="${LUMEX_RUN_DIR:-$ROOT_DIR/.run}"
PID_DIR="$RUN_DIR/pids"
LOG_DIR="$RUN_DIR/logs"

CLIENT_DIR="$ROOT_DIR/client"
SERVER_DIR="$ROOT_DIR/server"

# --- Service registry --------------------------------------------------------
# name | working-dir | port-to-guard (0 = none) | start command
LUMEX_SERVICES="react laravel reverb queue"

svc_dir() {
  case "$1" in
    react) echo "$CLIENT_DIR" ;;
    laravel|reverb|queue) echo "$SERVER_DIR" ;;
    *) echo "" ;;
  esac
}

svc_port() {
  case "$1" in
    react)  echo 3000 ;;
    laravel) echo 8000 ;;
    reverb) echo 8080 ;;
    queue)  echo 0 ;;   # no listening port
    *) echo "" ;;
  esac
}

svc_cmd() {
  case "$1" in
    react)   echo "npm run dev" ;;
    laravel) echo "php artisan serve --host=127.0.0.1 --port=8000" ;;
    reverb)  echo "php artisan reverb:start" ;;
    # The worker MUST consume every queue the application dispatches to:
    # `default` (expiry sweeps), `finance` (journal postings + receivable
    # integrations), `imports` (product/price/inventory imports) and
    # `notifications` (outbox delivery). Without the explicit list the worker
    # only consumes `default` and every other queue piles up forever.
    queue)   echo "php artisan queue:work --tries=3 --sleep=1 --queue=default,finance,imports,notifications" ;;
    *) echo "" ;;
  esac
}

# App services started by `make dev`.
LUMEX_APP_SERVICES="react laravel reverb queue"

# --- Logging -----------------------------------------------------------------
if [ -t 1 ] && [ "${NO_COLOR:-}" = "" ]; then
  C_RESET=$'\033[0m'; C_DIM=$'\033[2m'; C_RED=$'\033[31m'
  C_GREEN=$'\033[32m'; C_YELLOW=$'\033[33m'; C_BLUE=$'\033[34m'
else
  C_RESET=""; C_DIM=""; C_RED=""; C_GREEN=""; C_YELLOW=""; C_BLUE=""
fi

info() { printf '%s[lumex]%s %s\n' "$C_BLUE" "$C_RESET" "$*"; }
ok()   { printf '%s[  ok  ]%s %s\n' "$C_GREEN" "$C_RESET" "$*"; }
warn() { printf '%s[ warn ]%s %s\n' "$C_YELLOW" "$C_RESET" "$*"; }
err()  { printf '%s[ fail ]%s %s\n' "$C_RED" "$C_RESET" "$*" >&2; }
die()  { err "$*"; exit 1; }

# --- Docker (sudo-aware) -----------------------------------------------------
# Resolves a usable docker command. Prefers passwordless access and falls back
# to sudo when the current user is not in the docker group.
DOCKER_CMD=""
detect_docker() {
  [ -n "$DOCKER_CMD" ] && return 0
  if command -v docker >/dev/null 2>&1; then :; else
    die "docker CLI not found on PATH."
  fi
  if docker info >/dev/null 2>&1; then
    DOCKER_CMD="docker"
  elif sudo -n docker info >/dev/null 2>&1; then
    DOCKER_CMD="sudo -n docker"
  else
    DOCKER_CMD="sudo docker"
  fi
  export DOCKER_CMD
}

compose() {
  detect_docker
  ( cd "$ROOT_DIR" && $DOCKER_CMD compose -f "$ROOT_DIR/compose.yaml" "$@" )
}

# Non-interactive docker probe for read-only commands (status). Returns a usable
# docker command string, or empty when a sudo password would be required.
docker_probe() {
  if docker info >/dev/null 2>&1; then echo "docker"; return; fi
  if sudo -n docker info >/dev/null 2>&1; then echo "sudo -n docker"; return; fi
  echo ""
}

# --- Process helpers ---------------------------------------------------------
pid_file() { echo "$PID_DIR/$1.pid"; }
log_file() { echo "$LOG_DIR/$1.log"; }

# Returns 0 if a service we started is alive.
is_running() {
  local pid
  pid="$(cat "$(pid_file "$1")" 2>/dev/null || true)"
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null
}

# Returns 0 if a TCP port has any listener.
port_listening() {
  local port="$1"
  [ "$port" = "0" ] && return 1
  if command -v ss >/dev/null 2>&1; then
    ss -ltn 2>/dev/null | grep -Eq "[:.]${port}[[:space:]]"
  elif command -v lsof >/dev/null 2>&1; then
    lsof -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1
  elif command -v nc >/dev/null 2>&1; then
    nc -z 127.0.0.1 "$port" >/dev/null 2>&1
  else
    return 1
  fi
}

# The PID currently listening on a port, if discoverable (informational only).
port_owner() {
  local port="$1"
  if command -v ss >/dev/null 2>&1; then
    ss -ltnp 2>/dev/null | grep -E "[:.]${port}[[:space:]]" \
      | grep -oE 'pid=[0-9]+' | head -1 | cut -d= -f2
  fi
}

ensure_dirs() { mkdir -p "$PID_DIR" "$LOG_DIR"; }
