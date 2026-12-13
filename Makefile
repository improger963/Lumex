# LUMEX — local development orchestration
# ---------------------------------------------------------------------------
# Thin wrappers over ./scripts/*.sh . Run `make help` for the command list.
# Services managed:
#   react    Vite dev server            127.0.0.1:3000  (client/)
#   laravel  artisan serve              127.0.0.1:8000  (server/)
#   reverb   Laravel Reverb WS          127.0.0.1:8080  (server/)
#   queue    Redis queue:work (no port)                 (server/)
#   relay    dev-only realtime relay    127.0.0.1:3001  (client/devtools) [opt-in]
#   Docker   MySQL :3306, Redis :6379, Mailpit :1025/:8025 (compose.yaml)
#
# Docker uses sudo automatically when required. Volumes are never deleted.
# ---------------------------------------------------------------------------

SHELL := /usr/bin/env bash
BASH  := bash
SCRIPTS := scripts

.DEFAULT_GOAL := help
.PHONY: help setup dev stop restart status logs relay \
        infra-up infra-down infra-status migrate \
        client-install server-install clean-run

help: ## Show this help
	@echo "LUMEX development commands:"
	@grep -hE '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) \
		| awk 'BEGIN{FS=":.*?## "}{printf "  \033[36m%-14s\033[0m %s\n",$$1,$$2}'

setup: ## Idempotent, non-destructive bootstrap (env files + deps + APP_KEY)
	@$(BASH) $(SCRIPTS)/setup.sh

dev: infra-up ## Start infra + all app services (react, laravel, reverb, queue)
	@$(BASH) $(SCRIPTS)/dev.sh start

stop: ## Gracefully stop all tracked app services (leaves Docker running)
	@$(BASH) $(SCRIPTS)/dev.sh stop

restart: ## Restart the app services
	@$(BASH) $(SCRIPTS)/dev.sh restart

status: ## Show app service + Docker status
	@$(BASH) $(SCRIPTS)/dev.sh status

logs: ## Tail logs (all, or `make logs SERVICE=reverb`)
	@$(BASH) $(SCRIPTS)/dev.sh logs $(if $(SERVICE),$(SERVICE),)

relay: ## Start the optional dev-only realtime relay (:3001)
	@$(BASH) $(SCRIPTS)/dev.sh start relay

infra-up: ## Start Docker MySQL/Redis/Mailpit (preserves volumes)
	@$(BASH) $(SCRIPTS)/infra.sh up

infra-down: ## Stop Docker containers (named volumes are PRESERVED; never -v)
	@$(BASH) $(SCRIPTS)/infra.sh down

infra-status: ## Show Docker container status
	@$(BASH) $(SCRIPTS)/infra.sh status

migrate: ## Run Laravel migrations (never fresh/wipe/reset); pass args via MIGRATE_ARGS
	@$(BASH) $(SCRIPTS)/migrate.sh $(MIGRATE_ARGS)

client-install: ## Install client/ npm dependencies
	@cd client && npm install

server-install: ## Install server/ composer + npm dependencies
	@cd server && composer install --prefer-dist --no-progress && npm install

clean-run: ## Remove local runtime state (.run: pids + logs). Does not touch data/volumes.
	@rm -rf .run && echo "removed .run runtime state"
