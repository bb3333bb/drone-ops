package mission

import (
	"time"

	"go.mongodb.org/mongo-driver/bson/primitive"
)

type Status string

const (
	StatusPlanned    Status = "planned"
	StatusDispatched Status = "dispatched"
	StatusRunning    Status = "running"
	StatusCompleted  Status = "completed"
	StatusFailed     Status = "failed"
)

type Mission struct {
	ID          primitive.ObjectID `bson:"_id,omitempty" json:"id"`
	SiteID      string             `bson:"site_id" json:"site_id"`
	TaskIDs     []string           `bson:"task_ids" json:"task_ids"`
	AssetID     string             `bson:"asset_id,omitempty" json:"asset_id,omitempty"`
	Status      Status             `bson:"status" json:"status"`
	ScheduledAt time.Time          `bson:"scheduled_at" json:"scheduled_at"`
	CreatedAt   time.Time          `bson:"created_at" json:"created_at"`
	UpdatedAt   time.Time          `bson:"updated_at" json:"updated_at"` // ✅ ADD THIS
}
