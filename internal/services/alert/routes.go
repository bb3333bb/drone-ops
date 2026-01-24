package alert

import "net/http"

func RegisterRoutes(mux *http.ServeMux, h *Handler) {
	mux.HandleFunc("GET /healthz", h.Healthz)
	mux.HandleFunc("GET /alerts", h.List)
	mux.HandleFunc("POST /alerts/{id}/ack", h.Ack)
}
