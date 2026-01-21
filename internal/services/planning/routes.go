package planning

import "net/http"

func RegisterRoutes(mux *http.ServeMux, h *Handler) {
	mux.HandleFunc("GET /healthz", h.Healthz)

	// Rules CRUD
	mux.HandleFunc("POST /rules", h.CreateRule)
	mux.HandleFunc("GET /rules", h.ListRules)
	mux.HandleFunc("GET /rules/{id}", h.GetRule)
	mux.HandleFunc("PUT /rules/{id}", h.UpdateRule)
	mux.HandleFunc("DELETE /rules/{id}", h.DeleteRule)

	// Tasks
	mux.HandleFunc("POST /tasks/generate", h.GenerateTasks)
	mux.HandleFunc("GET /tasks", h.ListTasks)
}
