#!/usr/bin/env bash
# LUMEX app-service controller: start | stop | restart | status | logs [name].
# Tracks only the processes it starts (PID files under .run/pids) and never
# signals unrelated system processes.
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_common.sh"

START_TIMEOUT="${LUMEX_START_TIMEOUT:-6}"   # seconds to confirm a service came up
STOP_TIMEOUT="${LUMEX_STOP_TIMEOUT:-8}"     # seconds after SIGTERM before SIGKILL

start_service() {
  local name="$1"
  local dir port cmd pf lf
  dir="$(svc_dir "$name")"; port="$(svc_port "$name")"; cmd="$(svc_cmd "$name")"
  { [ -z "$dir" ] || [ ! -d "$dir" ]; } && { err "$name: no such working dir ('$dir')"; return 2; }

  # Duplicate-process prevention.
  if is_running "$name"; then
    ok "$name already running (pid $(cat "$(pid_file "$name")")); skipping"
    return 0
  fi
  rm -f "$(pid_file "$name")"   # clear a stale pidfile

  # Port-conflict detection (report only, never kill the foreign listener).
  if [ "$port" != "0" ] && port_listening "$port"; then
    local owner; owner="$(port_owner "$port")"
    warn "$name NOT started — port $port is already in use${owner:+ by pid $owner}"
    warn "  This tool will not terminate a process it did not start. Free the port or adjust it."
    return 1
  fi

  ensure_dirs
  pf="$(pid_file "$name")"; lf="$(log_file "$name")"
  # New session => independent process group; $$ is written before exec so the
  # recorded PID is the group leader and children (npm/vite/artisan) die with it.
  setsid bash -c "cd '$dir' && echo \$\$ > '$pf' && exec $cmd" >"$lf" 2>&1 </dev/null &
  disown 2>/dev/null || true

  # Readiness check: poll for the recorded PID and (if applicable) its port.
  local waited=0 pid=""
  while [ "$waited" -lt "$START_TIMEOUT" ]; do
    [ -f "$pf" ] && pid="$(cat "$pf" 2>/dev/null || true)"
    if [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; then
      break   # died shortly after launch
    fi
    if [ -n "$pid" ] && { [ "$port" = "0" ] || port_listening "$port"; }; then
      ok "$name started (pid $pid) ${port:+→ :$port}"
      return 0
    fi
    sleep 1; waited=$((waited + 1))
  done

  # Grace window: some services bind their port a moment after start.
  sleep 1
  [ -f "$pf" ] && pid="$(cat "$pf" 2>/dev/null || true)"
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
    ok "$name launched (pid $pid) — log: ${lf#$ROOT_DIR/}"
    return 0
  else
    err "$name failed to stay up. Last log lines:"
    tail -n 15 "$lf" 2>/dev/null | sed 's/^/    /' >&2
    rm -f "$pf"
    return 1
  fi
}

stop_service() {
  local name="$1"
  if ! is_running "$name"; then
    info "$name not running"
    rm -f "$(pid_file "$name")"
    return 0
  fi
  local pid; pid="$(cat "$(pid_file "$name")")"
  info "stopping $name (pid $pid, process group)"
  kill -TERM -"$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
  local waited=0
  while [ "$waited" -lt "$STOP_TIMEOUT" ] && kill -0 "$pid" 2>/dev/null; do
    sleep 1; waited=$((waited + 1))
  done
  if kill -0 "$pid" 2>/dev/null; then
    warn "$name ignored SIGTERM; sending SIGKILL"
    kill -KILL -"$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null || true
  fi
  rm -f "$(pid_file "$name")"
  ok "$name stopped"
}

# BUG-016 guard: an additive migration that is committed but never applied is
# invisible to the sqlite test suite while every read of the new column raises a
# 500 against live MySQL (Model::shouldBeStrict() refuses attributes the schema
# never gained). Warn before the API starts so the operator runs 'make migrate'
# instead of chasing stack traces. Never runs a migration itself.
warn_on_pending_migrations() {
  [ -f "$SERVER_DIR/artisan" ] || return 0
  port_listening 3306 || return 0   # nothing live to be stale against
  command -v timeout >/dev/null 2>&1 || return 0
  local status
  status="$(cd "$SERVER_DIR" && timeout 20 php artisan migrate:status 2>/dev/null)" || return 0
  if printf '%s' "$status" | grep -Eiq 'pending'; then
    warn "PENDING migrations in the live database — new columns will 500 on read."
    warn "  Run 'make migrate' (additive only, never fresh/wipe) before debugging the API."
  fi
}

cmd_start() {
  local list="${*:-$LUMEX_APP_SERVICES}"
  local rc=0
  case " $list " in *" laravel "*) warn_on_pending_migrations ;; esac
  for s in $list; do start_service "$s" || rc=1; done
  return $rc
}

cmd_stop() {
  local list="${*:-$LUMEX_SERVICES}"
  for s in $list; do stop_service "$s"; done
}

cmd_restart() {
  local list="${*:-$LUMEX_APP_SERVICES}"
  cmd_stop "$list"
  cmd_start "$list"
}

print_status_row() {
  local name="$1" dir port pid state port_state=""
  port="$(svc_port "$name")"
  if is_running "$name"; then
    state="${C_GREEN}running${C_RESET}"; pid="$(cat "$(pid_file "$name")")"
  else
    state="${C_DIM}stopped${C_RESET}"; pid="-"
  fi
  if [ "$port" != "0" ]; then
    if port_listening "$port"; then port_state="${C_GREEN}:$port up${C_RESET}"; else port_state="${C_DIM}:$port down${C_RESET}"; fi
  else
    port_state="no port"
  fi
  printf '  %-9s %-22s %-14s %s\n' "$name" "$state" "$port_state" \
    "${dir:+$(svc_dir "$name" | sed "s#$ROOT_DIR/##")}"
}

cmd_status() {
  info "LUMEX app services (root: $ROOT_DIR)"
  for s in $LUMEX_SERVICES; do print_status_row "$s"; done
  # Docker infrastructure (best-effort, never fatal, never prompts).
  if command -v docker >/dev/null 2>&1; then
    local dc; dc="$(docker_probe)"
    if [ -n "$dc" ]; then
      info "Docker infrastructure:"
      ( cd "$ROOT_DIR" && $dc compose -f "$ROOT_DIR/compose.yaml" ps ) 2>/dev/null \
        || warn "could not query docker compose status"
    else
      info "Docker needs a sudo password — run 'make infra-status' to inspect containers"
    fi
  fi
}

cmd_logs() {
  ensure_dirs
  local name="${1:-}"
  if [ -n "$name" ]; then
    [ -f "$(log_file "$name")" ] || die "no log for '$name' ($(log_file "$name"))"
    tail -n 100 -f "$(log_file "$name")"
  else
    tail -n 50 -F "$LOG_DIR"/*.log 2>/dev/null || warn "no logs yet in $LOG_DIR"
  fi
}

usage() {
  cat <<'USAGE'
Usage: dev.sh <command> [service...]
Commands:
  start [svc...]     Start app services (default: react laravel reverb queue)
  stop [svc...]      Stop tracked services (default: all)
  restart [svc...]   Stop then start app services
  status             Show service + Docker status
  logs [svc]         Tail logs (all, or one service)
Services: react laravel reverb queue
USAGE
}

case "${1:-}" in
  start)   shift; cmd_start "$@" ;;
  stop)    shift; cmd_stop "$@" ;;
  restart) shift; cmd_restart "$@" ;;
  status)  cmd_status ;;
  logs)    shift; cmd_logs "$@" ;;
  ""|-h|--help|help) usage ;;
  *) usage; exit 2 ;;
esac
