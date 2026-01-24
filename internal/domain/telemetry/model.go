package telemetry

import (
	"time"

	"go.mongodb.org/mongo-driver/bson/primitive"
)

type FlightTrack struct {
	Type        string      `bson:"type" json:"type"` // "LineString"
	Coordinates [][]float64 `bson:"coordinates" json:"coordinates"`
}

type Flight struct {
	ID                    primitive.ObjectID `bson:"_id,omitempty" json:"id"`
	SiteID                string             `bson:"site_id" json:"site_id"`
	AssetID               string             `bson:"asset_id" json:"asset_id"`
	MissionID             string             `bson:"mission_id,omitempty" json:"mission_id,omitempty"`
	MissionStatusAtAttach string             `bson:"mission_status_at_attach,omitempty" json:"mission_status_at_attach,omitempty"`
	StartedAt             time.Time          `bson:"started_at" json:"started_at"`
	EndedAt               *time.Time         `bson:"ended_at,omitempty" json:"ended_at,omitempty"`
	LastSeenAt            time.Time          `bson:"last_seen_at" json:"last_seen_at"`
	Track                 FlightTrack        `bson:"track" json:"track"`
}
