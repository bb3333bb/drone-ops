package planning

import (
	"errors"
	"net/http"
	"strconv"
	"time"

	"drone-ops/internal/common/httpx"
	"drone-ops/internal/domain/inspection"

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

// ---------- Rules ----------

type createRuleReq struct {
	SiteID      string               `json:"site_id"`
	ZoneID      string               `json:"zone_id"`
	Frequency   inspection.Frequency `json:"frequency"`
	Windows     []inspection.Window  `json:"windows"`
	ToleranceHr int                  `json:"tolerance_hr"`
}

type ruleResp struct {
	ID          string               `json:"id"`
	SiteID      string               `json:"site_id"`
	ZoneID      string               `json:"zone_id"`
	Frequency   inspection.Frequency `json:"frequency"`
	Windows     []inspection.Window  `json:"windows"`
	ToleranceHr int                  `json:"tolerance_hr"`
	Enabled     bool                 `json:"enabled"`
	AnchorAt    time.Time            `json:"anchor_at"`
	CreatedAt   time.Time            `json:"created_at"`
	UpdatedAt   time.Time            `json:"updated_at"`
}

func toRuleResp(r inspection.Rule) ruleResp {
	return ruleResp{
		ID:          r.ID.Hex(),
		SiteID:      r.SiteID,
		ZoneID:      r.ZoneID,
		Frequency:   r.Frequency,
		Windows:     r.Windows,
		ToleranceHr: r.ToleranceHr,
		Enabled:     r.Enabled,
		AnchorAt:    r.AnchorAt,
		CreatedAt:   r.CreatedAt,
		UpdatedAt:   r.UpdatedAt,
	}
}

func (h *Handler) CreateRule(w http.ResponseWriter, r *http.Request) {
	var req createRuleReq
	if err := httpx.DecodeJSON(r, &req); err != nil {
		httpx.Fail(w, 400, "invalid json: "+err.Error())
		return
	}

	created, err := h.svc.CreateRule(r.Context(), inspection.Rule{
		SiteID:      req.SiteID,
		ZoneID:      req.ZoneID,
		Frequency:   req.Frequency,
		Windows:     req.Windows,
		ToleranceHr: req.ToleranceHr,
	})
	if err != nil {
		httpx.Fail(w, 400, err.Error())
		return
	}
	httpx.JSON(w, 201, toRuleResp(created))
}

func (h *Handler) ListRules(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	siteID := q.Get("site_id")
	zoneID := q.Get("zone_id")

	var enabled *bool
	if e := q.Get("enabled"); e != "" {
		b := (e == "true" || e == "1")
		enabled = &b
	}

	limit := 100
	if s := q.Get("limit"); s != "" {
		if n, err := strconv.Atoi(s); err == nil {
			limit = n
		}
	}

	items, err := h.svc.ListRules(r.Context(), siteID, zoneID, enabled, limit)
	if err != nil {
		httpx.Fail(w, 500, err.Error())
		return
	}

	out := make([]ruleResp, 0, len(items))
	for _, it := range items {
		out = append(out, toRuleResp(it))
	}
	httpx.JSON(w, 200, map[string]any{"items": out})
}

func (h *Handler) GetRule(w http.ResponseWriter, r *http.Request) {
	idStr := r.PathValue("id")
	oid, err := primitive.ObjectIDFromHex(idStr)
	if err != nil {
		httpx.Fail(w, 400, "invalid id")
		return
	}

	item, err := h.svc.GetRule(r.Context(), oid)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			httpx.Fail(w, 404, "not found")
			return
		}
		httpx.Fail(w, 500, err.Error())
		return
	}

	httpx.JSON(w, 200, toRuleResp(*item))
}

func (h *Handler) UpdateRule(w http.ResponseWriter, r *http.Request) {
	idStr := r.PathValue("id")
	oid, err := primitive.ObjectIDFromHex(idStr)
	if err != nil {
		httpx.Fail(w, 400, "invalid id")
		return
	}

	var upd RuleUpdate
	if err := httpx.DecodeJSON(r, &upd); err != nil {
		httpx.Fail(w, 400, "invalid json: "+err.Error())
		return
	}

	item, err := h.svc.UpdateRule(r.Context(), oid, upd)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			httpx.Fail(w, 404, "not found")
			return
		}
		httpx.Fail(w, 500, err.Error())
		return
	}

	httpx.JSON(w, 200, toRuleResp(*item))
}

func (h *Handler) DeleteRule(w http.ResponseWriter, r *http.Request) {
	idStr := r.PathValue("id")
	oid, err := primitive.ObjectIDFromHex(idStr)
	if err != nil {
		httpx.Fail(w, 400, "invalid id")
		return
	}

	if err := h.svc.DeleteRule(r.Context(), oid); err != nil {
		httpx.Fail(w, 500, err.Error())
		return
	}
	w.WriteHeader(204)
}

// ---------- Tasks ----------

type taskResp struct {
	ID        string                `json:"id"`
	SiteID    string                `json:"site_id"`
	ZoneID    string                `json:"zone_id"`
	RuleID    string                `json:"rule_id"`
	DueAt     time.Time             `json:"due_at"`
	Window    inspection.Window     `json:"window"`
	Status    inspection.TaskStatus `json:"status"`
	MissionID string                `json:"mission_id,omitempty"`
	CreatedAt time.Time             `json:"created_at"`
}

func toTaskResp(t inspection.Task) taskResp {
	return taskResp{
		ID:        t.ID.Hex(),
		SiteID:    t.SiteID,
		ZoneID:    t.ZoneID,
		RuleID:    t.RuleID,
		DueAt:     t.DueAt,
		Window:    t.Window,
		Status:    t.Status,
		MissionID: t.MissionID,
		CreatedAt: t.CreatedAt,
	}
}

func (h *Handler) GenerateTasks(w http.ResponseWriter, r *http.Request) {
	days := 7
	if s := r.URL.Query().Get("days"); s != "" {
		if n, err := strconv.Atoi(s); err == nil {
			days = n
		}
	}

	created, err := h.svc.GenerateTasks(r.Context(), time.Now(), days)
	if err != nil {
		httpx.Fail(w, 500, err.Error())
		return
	}
	httpx.JSON(w, 200, map[string]any{"created": created})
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

func (h *Handler) ListTasks(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	siteID := q.Get("site_id")
	status := q.Get("status")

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

	limit := 200
	if s := q.Get("limit"); s != "" {
		if n, err := strconv.Atoi(s); err == nil {
			limit = n
		}
	}

	items, err := h.svc.ListTasks(r.Context(), siteID, status, from, to, limit)
	if err != nil {
		httpx.Fail(w, 500, err.Error())
		return
	}

	out := make([]taskResp, 0, len(items))
	for _, it := range items {
		out = append(out, toTaskResp(it))
	}
	httpx.JSON(w, 200, map[string]any{"items": out})
}
