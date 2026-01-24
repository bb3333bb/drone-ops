package telemetry

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"drone-ops/internal/common/httpx"
	domain "drone-ops/internal/domain/telemetry"
	"drone-ops/internal/events"
)

type Service interface {
	IngestTelemetry(r IngestRequest) (IngestResult, error)
	ListFlights(ctx context.Context, siteID, assetID string, limit int) ([]domain.Flight, error)
}

type Handler struct {
	svc Service
}

func NewHandler(svc Service) *Handler { return &Handler{svc: svc} }

func (h *Handler) Healthz(w http.ResponseWriter, r *http.Request) {
	httpx.JSON(w, 200, map[string]any{"ok": true})
}

type IngestRequest struct {
	SiteID  string `json:"site_id"`
	AssetID string `json:"asset_id"`

	// WGS84
	Lat float64 `json:"lat"`
	Lng float64 `json:"lng"`
	Alt float64 `json:"alt,omitempty"`

	Speed float64 `json:"speed,omitempty"`
	Yaw   float64 `json:"yaw,omitempty"`

	Ts string `json:"ts,omitempty"` // RFC3339 optional
}

type IngestResult struct {
	UpdatedAsset bool                 `json:"updated_asset"`
	Alerts       []events.AlertRaised `json:"alerts,omitempty"`
}

func (h *Handler) Ingest(w http.ResponseWriter, r *http.Request) {
	var req IngestRequest
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(&req); err != nil {
		httpx.Fail(w, 400, "invalid json: "+err.Error())
		return
	}

	// default timestamp = now
	if req.Ts == "" {
		req.Ts = time.Now().UTC().Format(time.RFC3339)
	}

	res, err := h.svc.IngestTelemetry(req)
	if err != nil {
		httpx.Fail(w, 400, err.Error())
		return
	}
	httpx.JSON(w, 200, res)
	httpx.JSON(w, 200, res)
}

func (h *Handler) ListFlights(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	siteID := q.Get("site_id")
	assetID := q.Get("asset_id")
	limit := 20
	if l := q.Get("limit"); l != "" {
		fmt.Sscanf(l, "%d", &limit)
	}

	flights, err := h.svc.ListFlights(r.Context(), siteID, assetID, limit)
	if err != nil {
		httpx.Fail(w, 500, err.Error())
		return
	}
	httpx.JSON(w, 200, flights)
}
