# Drone Operations System (Drone Ops)

A comprehensive management system for drone operations, providing real-time telemetry, mission planning, and alert management.

## Architecture

The system is built using a microservices architecture with a Go backend and a React frontend.

### Backend Services (`cmd/`)
- **`api-gateway`**: Entry point for frontend requests.
- **`asset-service`**: Manages drone assets and configurations.
- **`planning-service`**: Handles mission planning and no-fly zone checks.
- **`mission-service`**: Manages active missions and their states.
- **`alert-service`**: Processes and tracks system alerts.
- **`telemetry-service`**: Handles real-time drone telemetry data.
- **`mock-adapter`**: Simulator for drone telemetry and state updates.

### Frontend (`web/`)
- A modern React application built with TypeScript and Vite.
- Uses **MapLibre GL** for interactive map displays and flight zone visualization.
- Real-time video streaming support via **mpegts.js**.

## Core Features
- **Real-time Map**: Live tracking of drones and flight zones (No-Fly and Restricted).
- **Mission Management**: Create, edit, and monitor drone missions.
- **Alert System**: Real-time notifications for boundary violations or system issues.
- **Telemetry Dashboard**: Detailed view of drone status, position, and battery.
- **Video Streaming**: Live video feed from drones (supports RTMP/FLV).

## Tech Stack
- **Backend**: Go (Golang), MongoDB (Database), NATS (Messaging), Docker.
- **Frontend**: React 19, TypeScript, Vite, MapLibre GL, Leaflet.

## Getting Started

### Prerequisites
- Docker and Docker Compose
- Go 1.22+
- Node.js & npm

### Setup & Run
1.  **Start Infrastructure**:
    ```bash
    make up
    ```
    *This starts MongoDB and NATS.*

2.  **Install Dependencies**:
    ```bash
    make deps
    ```

3.  **Start All Backend Services**:
    ```bash
    make start
    ```
    *Check status with `make status`. Logs are in `.logs/`.*

4.  **Run Frontend**:
    ```bash
    make run-web
    ```
    *Access the UI at `http://localhost:5173`.*

## Makefile Commands
- `make status`: Show status of all running services.
- `make stop`: Stop all background services.
- `make logs-all`: Stream logs from all services.
- `make test`: Run backend tests.
