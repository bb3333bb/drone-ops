package asset

import "net/http"

func RegisterRoutes(mux *http.ServeMux, h *Handler) {
	mux.HandleFunc("GET /healthz", h.Healthz)

	// Zones
	mux.HandleFunc("POST /zones", h.CreateZone)
	mux.HandleFunc("GET /zones", h.ListZones)
	mux.HandleFunc("GET /zones/{id}", h.GetZone)
	mux.HandleFunc("PUT /zones/{id}", h.UpdateZone)
	mux.HandleFunc("DELETE /zones/{id}", h.DeleteZone)

	// Assets (drone/station)
	mux.HandleFunc("POST /assets", h.CreateAsset)
	mux.HandleFunc("GET /assets", h.ListAssets)
	mux.HandleFunc("GET /assets/{id}", h.GetAsset)
	mux.HandleFunc("PUT /assets/{id}", h.UpdateAsset)
	mux.HandleFunc("DELETE /assets/{id}", h.DeleteAsset)
	mux.HandleFunc("GET /assets/health", h.GetAssetsHealth)
}
