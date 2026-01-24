package alert

import (
	"time"

	"go.mongodb.org/mongo-driver/bson/primitive"
)

type Severity string

const (
	SeverityLow  Severity = "low"
	SeverityMed  Severity = "medium"
	SeverityHigh Severity = "high"
)

type Status string

const (
	StatusOpen   Status = "open"
	StatusAck    Status = "ack"
	StatusClosed Status = "closed"
)

type Alert struct {
	ID        primitive.ObjectID `bson:"_id,omitempty" json:"id"`
	SiteID    string             `bson:"site_id" json:"site_id"`
	Type      string             `bson:"type" json:"type"`
	Severity  Severity           `bson:"severity" json:"severity"`
	Status    Status             `bson:"status" json:"status"`

	EntityType string `bson:"entity_type,omitempty" json:"entity_type,omitempty"` // mission/task/asset/zone
	EntityID   string `bson:"entity_id,omitempty" json:"entity_id,omitempty"`
	ZoneID     string `bson:"zone_id,omitempty" json:"zone_id,omitempty"`

	Message   string    `bson:"message" json:"message"`
	CreatedAt time.Time `bson:"created_at" json:"created_at"`

	AckBy string     `bson:"ack_by,omitempty" json:"ack_by,omitempty"`
	AckAt *time.Time `bson:"ack_at,omitempty" json:"ack_at,omitempty"`
}
