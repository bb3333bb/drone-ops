package alert

import (
	"net/http"
	"strconv"

	"drone-ops/internal/common/httpx"
)

type Handler struct {
	svc *Service
}

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

func (h *Handler) Healthz(w http.ResponseWriter, r *http.Request) {
	httpx.JSON(w, 200, map[string]any{"ok": true})
}

func (h *Handler) List(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	siteID := q.Get("site_id")
	status := q.Get("status")

	limit := 100
	if s := q.Get("limit"); s != "" {
		if n, err := strconv.Atoi(s); err == nil {
			limit = n
		}
	}

	items, err := h.svc.List(r.Context(), siteID, status, limit)
	if err != nil {
		httpx.Fail(w, 500, err.Error())
		return
	}
	httpx.JSON(w, 200, map[string]any{"items": items})
}

type ackReq struct {
	AckBy string `json:"ack_by"`
}

func (h *Handler) Ack(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")

	var req ackReq
	if err := httpx.DecodeJSON(r, &req); err != nil {
		httpx.Fail(w, 400, "invalid json: "+err.Error())
		return
	}

	item, err := h.svc.Ack(r.Context(), id, req.AckBy)
	if err != nil {
		httpx.Fail(w, 400, err.Error())
		return
	}
	httpx.JSON(w, 200, item)
}
