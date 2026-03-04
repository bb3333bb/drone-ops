package asset

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"time"

	"drone-ops/internal/common/httpx"
	"drone-ops/internal/domain/zone"

	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
)

type Handler struct {
	svc *Service
}

func NewHandler(svc *Service) *Handler {
	return &Handler{svc: svc}
}

func (h *Handler) Healthz(w http.ResponseWriter, r *http.Request) {
	httpx.JSON(w, 200, map[string]any{"ok": true})
}

type createZoneReq struct {
	SiteID   string                `json:"site_id"`
	Name     string                `json:"name"`
	Kind     zone.Kind             `json:"kind"`
	Geometry any                   `json:"geometry"`
	Priority int                   `json:"priority"`
	Tags     []string              `json:"tags,omitempty"`
	Schedule *zone.MonitorSchedule `json:"schedule,omitempty"`
}

type zoneResp struct {
	ID        string                `json:"id"`
	SiteID    string                `json:"site_id"`
	Name      string                `json:"name"`
	Kind      zone.Kind             `json:"kind"`
	Geometry  any                   `json:"geometry"`
	Priority  int                   `json:"priority"`
	Tags      []string              `json:"tags,omitempty"`
	Schedule  *zone.MonitorSchedule `json:"schedule,omitempty"`
	CreatedAt time.Time             `json:"created_at"`
	UpdatedAt time.Time             `json:"updated_at"`
}

func toZoneResp(z zone.Zone) zoneResp {
	return zoneResp{
		ID:        z.ID.Hex(),
		SiteID:    z.SiteID,
		Name:      z.Name,
		Kind:      z.Kind,
		Geometry:  z.Geometry,
		Priority:  z.Priority,
		Tags:      z.Tags,
		Schedule:  z.Schedule,
		CreatedAt: z.CreatedAt,
		UpdatedAt: z.UpdatedAt,
	}
}

func parseOID(param string) (primitive.ObjectID, error) {
	return primitive.ObjectIDFromHex(param)
}

func (h *Handler) CreateZone(w http.ResponseWriter, r *http.Request) {
	var req createZoneReq
	if err := httpx.DecodeJSON(r, &req); err != nil {
		httpx.Fail(w, 400, "invalid json: "+err.Error())
		return
	}

	now := time.Now().UTC()
	created, err := h.svc.CreateZone(r.Context(), zone.Zone{
		SiteID:    req.SiteID,
		Name:      req.Name,
		Kind:      req.Kind,
		Geometry:  req.Geometry,
		Priority:  req.Priority,
		Tags:      req.Tags,
		Schedule:  req.Schedule,
		CreatedAt: now,
		UpdatedAt: now,
	})
	if err != nil {
		httpx.Fail(w, 400, err.Error())
		return
	}
	httpx.JSON(w, 201, toZoneResp(created))
}

func (h *Handler) ListZones(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	siteID := q.Get("site_id")
	kind := q.Get("kind")

	limit := 100
	if s := q.Get("limit"); s != "" {
		if n, err := strconv.Atoi(s); err == nil {
			limit = n
		}
	}

	items, err := h.svc.ListZones(r.Context(), siteID, kind, limit)
	if err != nil {
		httpx.Fail(w, 500, err.Error())
		return
	}

	out := make([]zoneResp, 0, len(items))
	for _, it := range items {
		out = append(out, toZoneResp(it))
	}
	httpx.JSON(w, 200, map[string]any{"items": out})
}

func (h *Handler) GetZone(w http.ResponseWriter, r *http.Request) {
	idStr := r.PathValue("id")
	oid, err := parseOID(idStr)
	if err != nil {
		httpx.Fail(w, 400, "invalid id")
		return
	}

	z, err := h.svc.GetZone(r.Context(), oid)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			httpx.Fail(w, 404, "not found")
			return
		}
		httpx.Fail(w, 500, err.Error())
		return
	}
	httpx.JSON(w, 200, toZoneResp(*z))
}

func (h *Handler) UpdateZone(w http.ResponseWriter, r *http.Request) {
	idStr := r.PathValue("id")
	oid, err := parseOID(idStr)
	if err != nil {
		httpx.Fail(w, 400, "invalid id")
		return
	}

	var upd ZoneUpdate
	if err := httpx.DecodeJSON(r, &upd); err != nil {
		httpx.Fail(w, 400, "invalid json: "+err.Error())
		return
	}

	z, err := h.svc.UpdateZone(r.Context(), oid, upd)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			httpx.Fail(w, 404, "not found")
			return
		}
		httpx.Fail(w, 500, err.Error())
		return
	}
	httpx.JSON(w, 200, toZoneResp(*z))
}

func (h *Handler) DeleteZone(w http.ResponseWriter, r *http.Request) {
	idStr := r.PathValue("id")
	oid, err := parseOID(idStr)
	if err != nil {
		httpx.Fail(w, 400, "invalid id")
		return
	}

	if err := h.svc.DeleteZone(context.Background(), oid); err != nil {
		httpx.Fail(w, 500, err.Error())
		return
	}
	w.WriteHeader(204)
}
