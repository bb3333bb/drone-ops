package asset

import (
	"errors"
	"net/http"
	"strconv"
	"time"

	"drone-ops/internal/common/httpx"
	ad "drone-ops/internal/domain/asset"

	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
)

type createAssetReq struct {
	SiteID string    `json:"site_id"`
	Type   ad.Type   `json:"type"`
	Name   string    `json:"name"`
	Serial string    `json:"serial"`
	Status ad.Status `json:"status,omitempty"`
	Tags   []string  `json:"tags,omitempty"`

	Location  any                   `json:"location,omitempty"` // station
	Station   *ad.StationSpec       `json:"station,omitempty"`
	Drone     *ad.DroneCapabilities `json:"drone,omitempty"`
	StreamURL string                `json:"stream_url,omitempty"`
}

type assetResp struct {
	ID     string    `json:"id"`
	SiteID string    `json:"site_id"`
	Type   ad.Type   `json:"type"`
	Name   string    `json:"name"`
	Serial string    `json:"serial"`
	Status ad.Status `json:"status"`
	Tags   []string  `json:"tags,omitempty"`

	LastSeenAt *time.Time `json:"last_seen_at,omitempty"`

	Location  any                   `json:"location,omitempty"`
	Station   *ad.StationSpec       `json:"station,omitempty"`
	Drone     *ad.DroneCapabilities `json:"drone,omitempty"`
	StreamURL string                `json:"stream_url,omitempty"`

	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

// bsonToJSON converts BSON types (primitive.D, primitive.A) to
// JSON-friendly types (map[string]any, []any) so encoding/json
// serializes them as proper objects/arrays instead of [{Key,Value}] pairs.
func bsonToJSON(v any) any {
	switch x := v.(type) {
	case primitive.D:
		m := make(map[string]any, len(x))
		for _, e := range x {
			m[e.Key] = bsonToJSON(e.Value)
		}
		return m
	case primitive.A:
		out := make([]any, len(x))
		for i, e := range x {
			out[i] = bsonToJSON(e)
		}
		return out
	case []any:
		out := make([]any, len(x))
		for i, e := range x {
			out[i] = bsonToJSON(e)
		}
		return out
	default:
		return v
	}
}

func toAssetResp(a ad.Asset) assetResp {
	var last *time.Time
	if !a.LastSeenAt.IsZero() {
		t := a.LastSeenAt
		last = &t
	}
	return assetResp{
		ID:     a.ID.Hex(),
		SiteID: a.SiteID,
		Type:   a.Type,
		Name:   a.Name,
		Serial: a.Serial,
		Status: a.Status,
		Tags:   a.Tags,

		LastSeenAt: last,

		Location:  bsonToJSON(a.Location),
		Station:   a.Station,
		Drone:     a.Drone,
		StreamURL: a.StreamURL,

		CreatedAt: a.CreatedAt,
		UpdatedAt: a.UpdatedAt,
	}
}

func (h *Handler) CreateAsset(w http.ResponseWriter, r *http.Request) {
	var req createAssetReq
	if err := httpx.DecodeJSON(r, &req); err != nil {
		httpx.Fail(w, 400, "invalid json: "+err.Error())
		return
	}

	created, err := h.svc.CreateAsset(r.Context(), ad.Asset{
		SiteID:    req.SiteID,
		Type:      req.Type,
		Name:      req.Name,
		Serial:    req.Serial,
		Status:    req.Status,
		Tags:      req.Tags,
		Location:  req.Location,
		Station:   req.Station,
		Drone:     req.Drone,
		StreamURL: req.StreamURL,
	})
	if err != nil {
		httpx.Fail(w, 400, err.Error())
		return
	}

	httpx.JSON(w, 201, toAssetResp(created))
}

func (h *Handler) ListAssets(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	siteID := q.Get("site_id")
	typ := q.Get("type")      // drone|station
	status := q.Get("status") // active|inactive|repair
	limit := 100
	if s := q.Get("limit"); s != "" {
		if n, err := strconv.Atoi(s); err == nil {
			limit = n
		}
	}

	items, err := h.svc.ListAssets(r.Context(), siteID, typ, status, limit)
	if err != nil {
		httpx.Fail(w, 500, err.Error())
		return
	}

	out := make([]assetResp, 0, len(items))
	for _, it := range items {
		out = append(out, toAssetResp(it))
	}
	httpx.JSON(w, 200, map[string]any{"items": out})
}

func (h *Handler) GetAsset(w http.ResponseWriter, r *http.Request) {
	idStr := r.PathValue("id")
	oid, err := primitive.ObjectIDFromHex(idStr)
	if err != nil {
		httpx.Fail(w, 400, "invalid id")
		return
	}

	a, err := h.svc.GetAsset(r.Context(), oid)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			httpx.Fail(w, 404, "not found")
			return
		}
		httpx.Fail(w, 500, err.Error())
		return
	}

	httpx.JSON(w, 200, toAssetResp(*a))
}

func (h *Handler) UpdateAsset(w http.ResponseWriter, r *http.Request) {
	idStr := r.PathValue("id")
	oid, err := primitive.ObjectIDFromHex(idStr)
	if err != nil {
		httpx.Fail(w, 400, "invalid id")
		return
	}

	var upd AssetUpdate
	if err := httpx.DecodeJSON(r, &upd); err != nil {
		httpx.Fail(w, 400, "invalid json: "+err.Error())
		return
	}

	a, err := h.svc.UpdateAsset(r.Context(), oid, upd)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			httpx.Fail(w, 404, "not found")
			return
		}
		httpx.Fail(w, 500, err.Error())
		return
	}

	httpx.JSON(w, 200, toAssetResp(*a))
}

func (h *Handler) DeleteAsset(w http.ResponseWriter, r *http.Request) {
	idStr := r.PathValue("id")
	oid, err := primitive.ObjectIDFromHex(idStr)
	if err != nil {
		httpx.Fail(w, 400, "invalid id")
		return
	}

	if err := h.svc.DeleteAsset(r.Context(), oid); err != nil {
		httpx.Fail(w, 500, err.Error())
		return
	}
	w.WriteHeader(204)
}

type assetHealthResp struct {
	assetResp
	Online             bool    `json:"online"`
	LastSeenAgoSeconds float64 `json:"last_seen_ago_seconds"`
}

func (h *Handler) GetAssetsHealth(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	siteID := q.Get("site_id")
	typ := q.Get("type")
	limit := 100
	if s := q.Get("limit"); s != "" {
		if n, err := strconv.Atoi(s); err == nil {
			limit = n
		}
	}

	threshold := 180.0 // default 3 minutes
	if s := q.Get("threshold_seconds"); s != "" {
		if v, err := strconv.ParseFloat(s, 64); err == nil {
			threshold = v
		}
	}

	// Reuse ListAssets logic from service
	// We don't filter by status or site_id strictly here unless requested,
	// but the requirement says "add endpoint: GET /assets/health?site_id=...&type=drone&limit=..."
	// so we pass them through.
	items, err := h.svc.ListAssets(r.Context(), siteID, typ, "", limit)
	if err != nil {
		httpx.Fail(w, 500, err.Error())
		return
	}

	now := time.Now().UTC()
	out := make([]assetHealthResp, 0, len(items))

	for _, it := range items {
		base := toAssetResp(it)
		online := false
		lastSeenAgo := 0.0

		if !it.LastSeenAt.IsZero() {
			diff := now.Sub(it.LastSeenAt).Seconds()
			lastSeenAgo = diff
			if diff <= threshold {
				online = true
			}
		} else {
			// Never seen -> offline.
			// lastSeenAgo logic: if never seen, maybe -1 or 0?
			// Requirement says "last_seen_ago_seconds (number)".
			// If missing, arguably it's efficient to just say 0 or omit, but struct value is number.
			// Let's leave it as 0.0 (or we could use pointer).
			// But usually "Never" is handled by the UI if last_seen_ats is null.
			// Let's just keep lastSeenAgo = 0.0 if never seen, or maybe a large number?
			// Actually, if LastSeenAt is niL (well, it's a struct in domain, but pointer in resp),
			// the domain `it.LastSeenAt` is `time.Time`. Zero value means never seen.
			// Logic: OFFLINE if last_seen_at is missing (Zero).
			lastSeenAgo = -1 // Indication of "never" or just rely on LastSeenAt being null in base?
			// Let's stick to positive number if valid.
		}

		out = append(out, assetHealthResp{
			assetResp:          base,
			Online:             online,
			LastSeenAgoSeconds: lastSeenAgo,
		})
	}

	httpx.JSON(w, 200, map[string]any{"items": out})
}
