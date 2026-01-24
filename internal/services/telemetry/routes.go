package telemetry

import "net/http"

func RegisterRoutes(mux *http.ServeMux, h *Handler) {
	mux.HandleFunc("GET /healthz", h.Healthz)
	mux.HandleFunc("POST /telemetry", h.Ingest)
	mux.HandleFunc("GET /flights", h.ListFlights)
}
