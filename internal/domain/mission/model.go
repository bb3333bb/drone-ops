package mission

import (
	"time"

	"go.mongodb.org/mongo-driver/bson/primitive"
)

type MediaType string

const (
	MediaTypeVideo MediaType = "video"
	MediaTypePhoto MediaType = "photo"
)

type MissionMedia struct {
	ID              primitive.ObjectID `bson:"_id,omitempty" json:"id"`
	MissionID       string             `bson:"mission_id" json:"mission_id"`
	FlightID        string             `bson:"flight_id,omitempty" json:"flight_id,omitempty"`
	Type            MediaType          `bson:"type" json:"type"`
	URL             string             `bson:"url" json:"url"`
	CapturedAtStart time.Time          `bson:"captured_at_start" json:"captured_at_start"`
	CapturedAtEnd   time.Time          `bson:"captured_at_end,omitempty" json:"captured_at_end,omitempty"`

	// GeoJSON Point
	Location *GeoJSONPoint `bson:"location,omitempty" json:"location,omitempty"`

	// GeoJSON Polygon
	Footprint *GeoJSONPolygon `bson:"footprint,omitempty" json:"footprint,omitempty"`

	// Optional camera metadata
	Heading float64 `bson:"heading,omitempty" json:"heading,omitempty"`
	FOVDeg  float64 `bson:"fov_deg,omitempty" json:"fov_deg,omitempty"`
	AltM    float64 `bson:"alt_m,omitempty" json:"alt_m,omitempty"`
}

type GeoJSONPoint struct {
	Type        string    `bson:"type" json:"type"`               // "Point"
	Coordinates []float64 `bson:"coordinates" json:"coordinates"` // [lng, lat]
}

type GeoJSONPolygon struct {
	Type        string        `bson:"type" json:"type"`               // "Polygon"
	Coordinates [][][]float64 `bson:"coordinates" json:"coordinates"` // [[[lng, lat], ...]]
}

type Status string

const (
	StatusPlanned    Status = "planned"
	StatusDispatched Status = "dispatched"
	StatusRunning    Status = "running"
	StatusCompleted  Status = "completed"
	StatusFailed     Status = "failed"
)

type Mission struct {
	ID               primitive.ObjectID `bson:"_id,omitempty" json:"id"`
	SiteID           string             `bson:"site_id" json:"site_id"`
	TaskIDs          []string           `bson:"task_ids" json:"task_ids"`
	AssetID          string             `bson:"asset_id,omitempty" json:"asset_id,omitempty"`
	Status           Status             `bson:"status" json:"status"`
	ScheduledAt      time.Time          `bson:"scheduled_at" json:"scheduled_at"`
	CreatedAt        time.Time          `bson:"created_at" json:"created_at"`
	UpdatedAt        time.Time          `bson:"updated_at" json:"updated_at"`
	FlightID         string             `bson:"flight_id,omitempty" json:"flight_id,omitempty"`
	ActualStartedAt  *time.Time         `bson:"actual_started_at,omitempty" json:"actual_started_at,omitempty"`
	ActualEndedAt    *time.Time         `bson:"actual_ended_at,omitempty" json:"actual_ended_at,omitempty"`
	ExecutionSummary *ExecutionSummary  `bson:"execution_summary,omitempty" json:"execution_summary,omitempty"`

	// Planned Route
	PlannedRoute *GeoJSONLineString `bson:"planned_route,omitempty" json:"planned_route,omitempty"`
	Waypoints    []Waypoint         `bson:"waypoints,omitempty" json:"waypoints,omitempty"`

	// Direct linkage (new simplified flow)
	ZoneID string `bson:"zone_id,omitempty" json:"zone_id,omitempty"`
	HubID  string `bson:"hub_id,omitempty" json:"hub_id,omitempty"`
}

type GeoJSONLineString struct {
	Type        string      `bson:"type" json:"type"`               // "LineString"
	Coordinates [][]float64 `bson:"coordinates" json:"coordinates"` // [[lng, lat], ...]
}

type Waypoint struct {
	Lat      float64 `bson:"lat" json:"lat"`
	Lng      float64 `bson:"lng" json:"lng"`
	AltM     float64 `bson:"alt_m" json:"alt_m"`
	Action   string  `bson:"action,omitempty" json:"action,omitempty"`     // e.g. "takeoff", "land", "waypoint", "photo"
	Metadata any     `bson:"metadata,omitempty" json:"metadata,omitempty"` // for future use
}

type ExecutionSummary struct {
	DurationSeconds int     `bson:"duration_seconds" json:"duration_seconds"`
	PointsCount     int     `bson:"points_count" json:"points_count"`
	DistanceMeters  float64 `bson:"distance_meters,omitempty" json:"distance_meters,omitempty"`
}

// ── Mission Report ──

type MissionReport struct {
	ID               primitive.ObjectID `bson:"_id,omitempty" json:"id"`
	MissionID        string             `bson:"mission_id" json:"mission_id"`
	StartTime        time.Time          `bson:"start_time" json:"start_time"`
	EndTime          time.Time          `bson:"end_time" json:"end_time"`
	ExecutionTimeSec float64            `bson:"execution_time_sec" json:"execution_time_sec"`
	DistanceMeters   float64            `bson:"distance_meters" json:"distance_meters"`
	Images           []ReportImage      `bson:"images" json:"images"`
	Events           []ReportEvent      `bson:"events" json:"events"`
	Status           string             `bson:"status" json:"status"` // "success", "failed"
	CreatedAt        time.Time          `bson:"created_at" json:"created_at"`
}

type ReportImage struct {
	URL       string    `bson:"url" json:"url"`
	Label     string    `bson:"label" json:"label"`
	Location  []float64 `bson:"location" json:"location"` // [lng, lat]
	Timestamp time.Time `bson:"timestamp" json:"timestamp"`
}

type ReportEvent struct {
	Type      string    `bson:"type" json:"type"` // "takeoff", "enter_zone", "waypoint", "photo", "exit_zone", "land"
	Message   string    `bson:"message" json:"message"`
	Timestamp time.Time `bson:"timestamp" json:"timestamp"`
	Location  []float64 `bson:"location,omitempty" json:"location,omitempty"`
}
