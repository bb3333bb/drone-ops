# =========================
# Drone Ops MVP - Makefile
# =========================

SHELL := /bin/bash

# ---- Common env (override when needed) ----
MONGO_URI ?= mongodb://localhost:27017
MONGO_DB  ?= droneops
NATS_URL  ?= nats://localhost:4222
TZ        ?= Asia/Bangkok

ASSET_ADDR   ?= :8081
PLANNING_ADDR?= :8082
MISSION_ADDR ?= :8083
ALERT_ADDR   ?= :8084
TELEMETRY_ADDR ?= :8085

# ---- Go ----
GO ?= go
GOTEST_PKGS := ./...

# ---- Web ----
WEB_DIR := web

# ---- PID files directory ----
PID_DIR := .pids
LOG_DIR := .logs

.PHONY: help
help:
	@echo "Targets:"
	@echo "  make up            - docker compose up (mongo + nats)"
	@echo "  make down          - docker compose down"
	@echo "  make logs          - docker compose logs -f"
	@echo "  make deps          - go mod tidy + web npm i"
	@echo "  make test          - go test ./..."
	@echo ""
	@echo "  make start         - start all services in background (single command)"
	@echo "  make stop          - stop all running services"
	@echo "  make restart       - restart all services"
	@echo "  make status        - show status of all services"
	@echo ""
	@echo "  make run-asset     - run asset-service on $(ASSET_ADDR) (foreground)"
	@echo "  make run-planning  - run planning-service on $(PLANNING_ADDR) (foreground)"
	@echo "  make run-mission   - run mission-service on $(MISSION_ADDR) (foreground)"
	@echo "  make run-alert     - run alert-service on $(ALERT_ADDR) (foreground)"
	@echo "  make run-telemetry - run telemetry-service on $(TELEMETRY_ADDR) (foreground)"
	@echo "  make run-mock      - run mock-adapter (NATS) (foreground)"
	@echo "  make run-web       - run React dev server"
	@echo ""
	@echo "Examples:"
	@echo "  make up && make start   # start infra + all services"
	@echo "  make stop               # stop all services"
	@echo "  make status             # check running services"

# -------------------------
# Infra
# -------------------------
.PHONY: up down logs
up:
	docker compose up -d

down:
	docker compose down

logs:
	docker compose logs -f

# -------------------------
# Dependencies / tests
# -------------------------
.PHONY: deps tidy test
tidy:
	$(GO) mod tidy

deps: tidy
	@if [ -d "$(WEB_DIR)" ]; then (cd $(WEB_DIR) && npm i); else echo "No web/ directory found"; fi

test:
	$(GO) test $(GOTEST_PKGS)

# -------------------------
# Run services (single)
# -------------------------
.PHONY: run-asset run-planning run-mission run-alert run-mock
run-asset:
	HTTP_ADDR="$(ASSET_ADDR)" \
	MONGO_URI="$(MONGO_URI)" \
	MONGO_DB="$(MONGO_DB)" \
	$(GO) run ./cmd/asset-service

run-planning:
	HTTP_ADDR="$(PLANNING_ADDR)" \
	MONGO_URI="$(MONGO_URI)" \
	MONGO_DB="$(MONGO_DB)" \
	NATS_URL="$(NATS_URL)" \
	TZ="$(TZ)" \
	$(GO) run ./cmd/planning-service

run-mission:
	HTTP_ADDR="$(MISSION_ADDR)" \
	MONGO_URI="$(MONGO_URI)" \
	MONGO_DB="$(MONGO_DB)" \
	NATS_URL="$(NATS_URL)" \
	$(GO) run ./cmd/mission-service

run-alert:
	HTTP_ADDR="$(ALERT_ADDR)" \
	MONGO_URI="$(MONGO_URI)" \
	MONGO_DB="$(MONGO_DB)" \
	NATS_URL="$(NATS_URL)" \
	$(GO) run ./cmd/alert-service

run-telemetry:
	HTTP_ADDR="$(TELEMETRY_ADDR)" \
	MONGO_URI="$(MONGO_URI)" \
	MONGO_DB="$(MONGO_DB)" \
	NATS_URL="$(NATS_URL)" \
	$(GO) run ./cmd/telemetry-service

run-mock:
	NATS_URL="$(NATS_URL)" \
	$(GO) run ./cmd/mock-adapter

# -------------------------
# Run web
# -------------------------
.PHONY: run-web
run-web:
	@if [ ! -d "$(WEB_DIR)" ]; then echo "Missing web/ directory"; exit 1; fi
	@echo "Starting web dev server..."
	@echo "NOTE: Ensure $(WEB_DIR)/.env has VITE_*_API base URLs (8081..8084)."
	cd $(WEB_DIR) && npm run dev

# -------------------------
# Dev bundles
# -------------------------
# Runs 4 Go services in parallel ONLY if you call with -j.
# Example: make dev-services -j4
.PHONY: dev-services
dev-services:
	@echo "Run with: make dev-services -j4"
	@echo "Starting services..."
	@$(MAKE) run-asset
	@$(MAKE) run-planning
	@$(MAKE) run-mission
	@$(MAKE) run-alert

# Full dev: up + 4 services + mock adapter (parallel with -j)
# Example: make dev -j5
.PHONY: dev
dev: up
	@echo "Run with: make dev -j5"
	@$(MAKE) run-asset
	@$(MAKE) run-planning
	@$(MAKE) run-mission
	@$(MAKE) run-alert
	@$(MAKE) run-telemetry
	@$(MAKE) run-mock

# Quick health check (optional)
.PHONY: health
health:
	@echo "asset   : http://localhost$(ASSET_ADDR)/healthz"
	@echo "planning: http://localhost$(PLANNING_ADDR)/healthz"
	@echo "mission : http://localhost$(MISSION_ADDR)/healthz"
	@echo "alert   : http://localhost$(ALERT_ADDR)/healthz"
	@echo "telemetry: http://localhost$(TELEMETRY_ADDR)/healthz"

# -------------------------
# Start/Stop All Services
# -------------------------
.PHONY: start stop restart status

# Start all services in background
start:
	@mkdir -p $(PID_DIR) $(LOG_DIR)
	@echo "Starting all services..."
	@# Asset service
	@HTTP_ADDR="$(ASSET_ADDR)" MONGO_URI="$(MONGO_URI)" MONGO_DB="$(MONGO_DB)" \
		$(GO) run ./cmd/asset-service > $(LOG_DIR)/asset.log 2>&1 & echo $$! > $(PID_DIR)/asset.pid
	@echo "  ✓ asset-service started on $(ASSET_ADDR)"
	@# Planning service
	@HTTP_ADDR="$(PLANNING_ADDR)" MONGO_URI="$(MONGO_URI)" MONGO_DB="$(MONGO_DB)" NATS_URL="$(NATS_URL)" TZ="$(TZ)" \
		$(GO) run ./cmd/planning-service > $(LOG_DIR)/planning.log 2>&1 & echo $$! > $(PID_DIR)/planning.pid
	@echo "  ✓ planning-service started on $(PLANNING_ADDR)"
	@# Mission service
	@HTTP_ADDR="$(MISSION_ADDR)" MONGO_URI="$(MONGO_URI)" MONGO_DB="$(MONGO_DB)" NATS_URL="$(NATS_URL)" \
		$(GO) run ./cmd/mission-service > $(LOG_DIR)/mission.log 2>&1 & echo $$! > $(PID_DIR)/mission.pid
	@echo "  ✓ mission-service started on $(MISSION_ADDR)"
	@# Alert service
	@HTTP_ADDR="$(ALERT_ADDR)" MONGO_URI="$(MONGO_URI)" MONGO_DB="$(MONGO_DB)" NATS_URL="$(NATS_URL)" \
		$(GO) run ./cmd/alert-service > $(LOG_DIR)/alert.log 2>&1 & echo $$! > $(PID_DIR)/alert.pid
	@echo "  ✓ alert-service started on $(ALERT_ADDR)"
	@# Telemetry service
	@HTTP_ADDR="$(TELEMETRY_ADDR)" MONGO_URI="$(MONGO_URI)" MONGO_DB="$(MONGO_DB)" NATS_URL="$(NATS_URL)" \
		$(GO) run ./cmd/telemetry-service > $(LOG_DIR)/telemetry.log 2>&1 & echo $$! > $(PID_DIR)/telemetry.pid
	@echo "  ✓ telemetry-service started on $(TELEMETRY_ADDR)"
	@# Mock adapter
	@NATS_URL="$(NATS_URL)" \
		$(GO) run ./cmd/mock-adapter > $(LOG_DIR)/mock.log 2>&1 & echo $$! > $(PID_DIR)/mock.pid
	@echo "  ✓ mock-adapter started"
	@echo ""
	@echo "All services started! Logs are in $(LOG_DIR)/"
	@echo "Use 'make status' to check, 'make stop' to stop all."

# Stop all services
stop:
	@echo "Stopping all services..."
	@for svc in asset planning mission alert telemetry mock; do \
		if [ -f $(PID_DIR)/$$svc.pid ]; then \
			pid=$$(cat $(PID_DIR)/$$svc.pid); \
			if ps -p $$pid > /dev/null 2>&1; then \
				kill $$pid 2>/dev/null && echo "  ✓ Stopped $$svc (PID $$pid)"; \
			else \
				echo "  - $$svc not running (stale PID)"; \
			fi; \
			rm -f $(PID_DIR)/$$svc.pid; \
		else \
			echo "  - $$svc: no PID file"; \
		fi; \
	done
	@echo "All services stopped."

# Restart all services
restart: stop
	@sleep 1
	@$(MAKE) start

# Show status of all services
status:
	@echo "Service Status:"
	@echo "---------------"
	@for svc in asset planning mission alert telemetry mock; do \
		if [ -f $(PID_DIR)/$$svc.pid ]; then \
			pid=$$(cat $(PID_DIR)/$$svc.pid); \
			if ps -p $$pid > /dev/null 2>&1; then \
				echo "  ✓ $$svc: running (PID $$pid)"; \
			else \
				echo "  ✗ $$svc: stopped (stale PID $$pid)"; \
			fi; \
		else \
			echo "  - $$svc: not started"; \
		fi; \
	done

# View logs for a specific service (usage: make logs-asset, make logs-mission, etc.)
.PHONY: logs-asset logs-planning logs-mission logs-alert logs-telemetry logs-mock
logs-asset:
	@tail -f $(LOG_DIR)/asset.log
logs-planning:
	@tail -f $(LOG_DIR)/planning.log
logs-mission:
	@tail -f $(LOG_DIR)/mission.log
logs-alert:
	@tail -f $(LOG_DIR)/alert.log
logs-telemetry:
	@tail -f $(LOG_DIR)/telemetry.log
logs-mock:
	@tail -f $(LOG_DIR)/mock.log

# View all service logs
.PHONY: logs-all
logs-all:
	@tail -f $(LOG_DIR)/*.log
