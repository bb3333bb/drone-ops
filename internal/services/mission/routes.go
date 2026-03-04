package mission

import "net/http"

func RegisterRoutes(mux *http.ServeMux, h *Handler) {
	mux.HandleFunc("GET /healthz", h.Healthz)

	// Specific literal routes MUST be registered before {id} wildcard routes
	mux.HandleFunc("POST /missions/from-tasks", h.CreateFromTasks)

	// Mission CRUD
	mux.HandleFunc("POST /missions", h.CreateMission)
	mux.HandleFunc("GET /missions", h.ListMissions)
	mux.HandleFunc("GET /missions/{id}", h.GetMission)
	mux.HandleFunc("DELETE /missions/{id}", h.DeleteMission)
	mux.HandleFunc("PUT /missions/{id}/status", h.UpdateStatus)
	mux.HandleFunc("POST /missions/{id}/start", h.StartMission)
	mux.HandleFunc("GET /missions/{id}/report", h.GetReport)
	mux.HandleFunc("POST /missions/{id}/generate-route", h.handleGenerateRoute)

	// Media
	mux.HandleFunc("POST /missions/{id}/media", h.HandleAddMedia)
	mux.HandleFunc("GET /missions/{id}/media", h.HandleListMedia)
}
