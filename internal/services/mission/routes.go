package mission

import "net/http"

func RegisterRoutes(mux *http.ServeMux, h *Handler) {
	mux.HandleFunc("GET /healthz", h.Healthz)

	mux.HandleFunc("POST /missions/from-tasks", h.CreateFromTasks)
	mux.HandleFunc("GET /missions", h.ListMissions)
	mux.HandleFunc("GET /missions/{id}", h.GetMission)
	mux.HandleFunc("PUT /missions/{id}/status", h.UpdateStatus)
}
