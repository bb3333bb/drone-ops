package mission

import (
	"errors"
	"net/http"
	"strconv"
	"time"

	"drone-ops/internal/common/httpx"
	"drone-ops/internal/domain/mission"

	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
)

type Handler struct {
	svc *Service
}

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

func (h *Handler) Healthz(w http.ResponseWriter, r *http.Request) {
	httpx.JSON(w, 200, map[string]any{"ok": true})
}

// ── Legacy: Create from tasks ──

type createFromTasksReq struct {
	SiteID      string   `json:"site_id"`
	TaskIDs     []string `json:"task_ids"`
	AssetID     string   `json:"asset_id,omitempty"`
	ScheduledAt string   `json:"scheduled_at,omitempty"` // RFC3339
}

type missionResp struct {
	ID           string                     `json:"id"`
	SiteID       string                     `json:"site_id"`
	TaskIDs      []string                   `json:"task_ids"`
	AssetID      string                     `json:"asset_id,omitempty"`
	ZoneID       string                     `json:"zone_id,omitempty"`
	HubID        string                     `json:"hub_id,omitempty"`
	Status       mission.Status             `json:"status"`
	ScheduledAt  time.Time                  `json:"scheduled_at"`
	CreatedAt    time.Time                  `json:"created_at"`
	UpdatedAt    time.Time                  `json:"updated_at"`
	PlannedRoute *mission.GeoJSONLineString `json:"planned_route,omitempty"`
	Waypoints    []mission.Waypoint         `json:"waypoints,omitempty"`

	FlightID         string                    `json:"flight_id,omitempty"`
	ActualStartedAt  *time.Time                `json:"actual_started_at,omitempty"`
	ActualEndedAt    *time.Time                `json:"actual_ended_at,omitempty"`
	ExecutionSummary *mission.ExecutionSummary `json:"execution_summary,omitempty"`
}

func toMissionResp(m mission.Mission) missionResp {
	return missionResp{
		ID:               m.ID.Hex(),
		SiteID:           m.SiteID,
		TaskIDs:          m.TaskIDs,
		AssetID:          m.AssetID,
		ZoneID:           m.ZoneID,
		HubID:            m.HubID,
		Status:           m.Status,
		ScheduledAt:      m.ScheduledAt,
		CreatedAt:        m.CreatedAt,
		UpdatedAt:        m.UpdatedAt,
		PlannedRoute:     m.PlannedRoute,
		Waypoints:        m.Waypoints,
		FlightID:         m.FlightID,
		ActualStartedAt:  m.ActualStartedAt,
		ActualEndedAt:    m.ActualEndedAt,
		ExecutionSummary: m.ExecutionSummary,
	}
}

func (h *Handler) CreateFromTasks(w http.ResponseWriter, r *http.Request) {
	var req createFromTasksReq
	if err := httpx.DecodeJSON(r, &req); err != nil {
		httpx.Fail(w, 400, "invalid json: "+err.Error())
		return
	}

	var sched *time.Time
	if req.ScheduledAt != "" {
		t, err := time.Parse(time.RFC3339, req.ScheduledAt)
		if err != nil {
			httpx.Fail(w, 400, "scheduled_at must be RFC3339")
			return
		}
		sched = &t
	}

	created, err := h.svc.CreateMissionFromTasks(r.Context(), CreateFromTasksInput{
		SiteID:      req.SiteID,
		TaskIDs:     req.TaskIDs,
		AssetID:     req.AssetID,
		ScheduledAt: sched,
	})
	if err != nil {
		if errors.Is(err, ErrConflictTasks) {
			httpx.Fail(w, 409, err.Error())
			return
		}
		httpx.Fail(w, 400, err.Error())
		return
	}

	httpx.JSON(w, 201, toMissionResp(created))
}

// ── New: Create mission directly ──

type createMissionReq struct {
	SiteID      string `json:"site_id"`
	ZoneID      string `json:"zone_id"`
	HubID       string `json:"hub_id"`
	ScheduledAt string `json:"scheduled_at,omitempty"` // RFC3339
}

func (h *Handler) CreateMission(w http.ResponseWriter, r *http.Request) {
	var req createMissionReq
	if err := httpx.DecodeJSON(r, &req); err != nil {
		httpx.Fail(w, 400, "invalid json: "+err.Error())
		return
	}

	var sched *time.Time
	if req.ScheduledAt != "" {
		t, err := time.Parse(time.RFC3339, req.ScheduledAt)
		if err != nil {
			httpx.Fail(w, 400, "scheduled_at must be RFC3339")
			return
		}
		sched = &t
	}

	created, err := h.svc.CreateMissionDirect(r.Context(), CreateMissionDirectInput{
		SiteID:      req.SiteID,
		ZoneID:      req.ZoneID,
		HubID:       req.HubID,
		ScheduledAt: sched,
	})
	if err != nil {
		httpx.Fail(w, 400, err.Error())
		return
	}

	httpx.JSON(w, 201, toMissionResp(created))
}

// ── Start mission ──

func (h *Handler) StartMission(w http.ResponseWriter, r *http.Request) {
	idStr := r.PathValue("id")
	oid, err := primitive.ObjectIDFromHex(idStr)
	if err != nil {
		httpx.Fail(w, 400, "invalid id")
		return
	}

	item, err := h.svc.StartMission(r.Context(), oid)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			httpx.Fail(w, 404, "not found")
			return
		}
		httpx.Fail(w, 400, err.Error())
		return
	}

	httpx.JSON(w, 200, toMissionResp(*item))
}

// ── Get report ──

func (h *Handler) GetReport(w http.ResponseWriter, r *http.Request) {
	idStr := r.PathValue("id")
	if _, err := primitive.ObjectIDFromHex(idStr); err != nil {
		httpx.Fail(w, 400, "invalid mission id")
		return
	}

	report, err := h.svc.GetReport(r.Context(), idStr)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			httpx.Fail(w, 404, "report not found (mission may still be running)")
			return
		}
		httpx.Fail(w, 500, err.Error())
		return
	}

	httpx.JSON(w, 200, report)
}

// ── Delete mission ──

func (h *Handler) DeleteMission(w http.ResponseWriter, r *http.Request) {
	idStr := r.PathValue("id")
	oid, err := primitive.ObjectIDFromHex(idStr)
	if err != nil {
		httpx.Fail(w, 400, "invalid id")
		return
	}

	if err := h.svc.DeleteMission(r.Context(), oid); err != nil {
		httpx.Fail(w, 500, err.Error())
		return
	}
	w.WriteHeader(204)
}

// ── Existing endpoints ──

func parseTimeRFC3339(s string) (*time.Time, error) {
	if s == "" {
		return nil, nil
	}
	t, err := time.Parse(time.RFC3339, s)
	if err != nil {
		return nil, err
	}
	return &t, nil
}

func (h *Handler) ListMissions(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	siteID := q.Get("site_id")
	status := q.Get("status")
	limit := 100
	if s := q.Get("limit"); s != "" {
		if n, err := strconv.Atoi(s); err == nil {
			limit = n
		}
	}

	from, err := parseTimeRFC3339(q.Get("from"))
	if err != nil {
		httpx.Fail(w, 400, "invalid from (RFC3339)")
		return
	}
	to, err := parseTimeRFC3339(q.Get("to"))
	if err != nil {
		httpx.Fail(w, 400, "invalid to (RFC3339)")
		return
	}

	items, err := h.svc.ListMissions(r.Context(), siteID, status, from, to, limit)
	if err != nil {
		httpx.Fail(w, 500, err.Error())
		return
	}

	out := make([]missionResp, 0, len(items))
	for _, it := range items {
		out = append(out, toMissionResp(it))
	}
	httpx.JSON(w, 200, map[string]any{"items": out})
}

func (h *Handler) GetMission(w http.ResponseWriter, r *http.Request) {
	idStr := r.PathValue("id")
	oid, err := primitive.ObjectIDFromHex(idStr)
	if err != nil {
		httpx.Fail(w, 400, "invalid id")
		return
	}

	item, err := h.svc.GetMission(r.Context(), oid)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			httpx.Fail(w, 404, "not found")
			return
		}
		httpx.Fail(w, 500, err.Error())
		return
	}
	httpx.JSON(w, 200, toMissionResp(*item))
}

type updateStatusReq struct {
	Status mission.Status `json:"status"`
}

func (h *Handler) UpdateStatus(w http.ResponseWriter, r *http.Request) {
	idStr := r.PathValue("id")
	oid, err := primitive.ObjectIDFromHex(idStr)
	if err != nil {
		httpx.Fail(w, 400, "invalid id")
		return
	}

	var req updateStatusReq
	if err := httpx.DecodeJSON(r, &req); err != nil {
		httpx.Fail(w, 400, "invalid json: "+err.Error())
		return
	}
	if req.Status == "" {
		httpx.Fail(w, 400, "status is required")
		return
	}

	item, err := h.svc.UpdateMissionStatus(r.Context(), oid, req.Status)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			httpx.Fail(w, 404, "not found")
			return
		}
		httpx.Fail(w, 500, err.Error())
		return
	}

	httpx.JSON(w, 200, toMissionResp(*item))
}

func (h *Handler) handleGenerateRoute(w http.ResponseWriter, r *http.Request) {
	idStr := r.PathValue("id")
	oid, err := primitive.ObjectIDFromHex(idStr)
	if err != nil {
		httpx.Fail(w, 400, "invalid id")
		return
	}

	m, err := h.svc.RegenerateRoute(r.Context(), oid)
	if err != nil {
		if errors.Is(err, primitive.ErrInvalidHex) {
			httpx.Fail(w, 400, "invalid id")
			return
		}
		if errors.Is(err, mongo.ErrNoDocuments) {
			httpx.Fail(w, 404, "mission not found")
			return
		}
		httpx.Fail(w, 500, err.Error())
		return
	}

	httpx.JSON(w, 200, toMissionResp(*m))
}

func (h *Handler) HandleAddMedia(w http.ResponseWriter, r *http.Request) {
	idStr := r.PathValue("id")
	if _, err := primitive.ObjectIDFromHex(idStr); err != nil {
		httpx.Fail(w, 400, "invalid mission id")
		return
	}

	var req mission.MissionMedia
	if err := httpx.DecodeJSON(r, &req); err != nil {
		httpx.Fail(w, 400, "invalid json: "+err.Error())
		return
	}

	if err := h.svc.AddMedia(r.Context(), idStr, req); err != nil {
		httpx.Fail(w, 500, err.Error())
		return
	}
	httpx.JSON(w, 201, map[string]any{"ok": true})
}

func (h *Handler) HandleListMedia(w http.ResponseWriter, r *http.Request) {
	idStr := r.PathValue("id")
	if _, err := primitive.ObjectIDFromHex(idStr); err != nil {
		httpx.Fail(w, 400, "invalid mission id")
		return
	}

	items, err := h.svc.ListMedia(r.Context(), idStr)
	if err != nil {
		httpx.Fail(w, 500, err.Error())
		return
	}
	httpx.JSON(w, 200, map[string]any{"items": items})
}
