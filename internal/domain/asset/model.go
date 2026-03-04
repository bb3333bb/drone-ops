package asset

import (
	"time"

	"go.mongodb.org/mongo-driver/bson/primitive"
)

type Type string

const (
	TypeDrone   Type = "drone"
	TypeStation Type = "station"
)

type Status string

const (
	StatusActive   Status = "active"
	StatusInactive Status = "inactive"
	StatusRepair   Status = "repair"
)

type DroneCapabilities struct {
	EnduranceMin int      `bson:"endurance_min,omitempty" json:"endurance_min,omitempty"`
	MaxRangeKm   int      `bson:"max_range_km,omitempty" json:"max_range_km,omitempty"`
	Payloads     []string `bson:"payloads,omitempty" json:"payloads,omitempty"` // rgb/thermal/zoom/lidar...
	RTK          bool     `bson:"rtk,omitempty" json:"rtk,omitempty"`
}

type StationSpec struct {
	CapacityBays int  `bson:"capacity_bays,omitempty" json:"capacity_bays,omitempty"`
	HasRTKBase   bool `bson:"has_rtk_base,omitempty" json:"has_rtk_base,omitempty"`
	HasCharging  bool `bson:"has_charging,omitempty" json:"has_charging,omitempty"`
}

type Asset struct {
	ID     primitive.ObjectID `bson:"_id,omitempty" json:"id"`
	SiteID string             `bson:"site_id" json:"site_id"`

	Type   Type   `bson:"type" json:"type"`
	Name   string `bson:"name" json:"name"`
	Serial string `bson:"serial" json:"serial"` // unique (practical)
	Status Status `bson:"status" json:"status"`

	// Common
	Tags       []string  `bson:"tags,omitempty" json:"tags,omitempty"`
	LastSeenAt time.Time `bson:"last_seen_at,omitempty" json:"last_seen_at,omitempty"`

	// Station-only (location required for station)
	Location any          `bson:"location,omitempty" json:"location,omitempty"` // GeoJSON Point
	Station  *StationSpec `bson:"station,omitempty" json:"station,omitempty"`

	// Drone-only
	Drone *DroneCapabilities `bson:"drone,omitempty" json:"drone,omitempty"`

	StreamURL string `bson:"stream_url,omitempty" json:"stream_url,omitempty"`

	CreatedAt time.Time `bson:"created_at" json:"created_at"`
	UpdatedAt time.Time `bson:"updated_at" json:"updated_at"`
}
