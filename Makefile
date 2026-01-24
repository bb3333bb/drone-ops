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

.PHONY: help
help:
	@echo "Targets:"
	@echo "  make up            - docker compose up (mongo + nats)"
	@echo "  make down          - docker compose down"
	@echo "  make logs          - docker compose logs -f"
	@echo "  make deps          - go mod tidy + web npm i"
	@echo "  make test          - go test ./..."
	@echo "  make run-asset     - run asset-service on $(ASSET_ADDR)"
	@echo "  make run-planning  - run planning-service on $(PLANNING_ADDR)"
	@echo "  make run-mission   - run mission-service on $(MISSION_ADDR)"
	@echo "  make run-alert     - run alert-service on $(ALERT_ADDR)"
	@echo "  make run-telemetry - run telemetry-service on $(TELEMETRY_ADDR)"
	@echo "  make run-mock      - run mock-adapter (NATS)"
	@echo "  make run-web       - run React dev server"
	@echo "  make dev-services  - run 4 Go services in parallel (needs -j)"
	@echo "  make dev           - up + dev-services + run-mock (parallel; needs -j)"
	@echo ""
	@echo "Examples:"
	@echo "  make up"
	@echo "  make run-asset"
	@echo "  make dev -j5"
	@echo "  make run-web"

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
