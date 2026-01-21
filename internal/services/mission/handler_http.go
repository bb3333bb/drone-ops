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

type createFromTasksReq struct {
	SiteID      string   `json:"site_id"`
	TaskIDs     []string `json:"task_ids"`
	AssetID     string   `json:"asset_id,omitempty"`
	ScheduledAt string   `json:"scheduled_at,omitempty"` // RFC3339
}

type missionResp struct {
	ID          string         `json:"id"`
	SiteID      string         `json:"site_id"`
	TaskIDs     []string       `json:"task_ids"`
	AssetID     string         `json:"asset_id,omitempty"`
	Status      mission.Status `json:"status"`
	ScheduledAt time.Time      `json:"scheduled_at"`
	CreatedAt   time.Time      `json:"created_at"`
	UpdatedAt   time.Time      `json:"updated_at"`
}

func toMissionResp(m mission.Mission) missionResp {
	return missionResp{
		ID:          m.ID.Hex(),
		SiteID:      m.SiteID,
		TaskIDs:     m.TaskIDs,
		AssetID:     m.AssetID,
		Status:      m.Status,
		ScheduledAt: m.ScheduledAt,
		CreatedAt:   m.CreatedAt,
		UpdatedAt:   m.UpdatedAt,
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
