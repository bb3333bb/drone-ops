package inspection

import (
	"time"

	"go.mongodb.org/mongo-driver/bson/primitive"
)

type Frequency string

const (
	FreqDaily  Frequency = "daily"
	Freq3Days  Frequency = "3days"
	FreqWeekly Frequency = "weekly"
)

type Window string

const (
	WindowMorning    Window = "MORNING"
	WindowAfternoon  Window = "AFTERNOON"
	WindowShiftStart Window = "SHIFT_START"
)

type Rule struct {
	ID          primitive.ObjectID `bson:"_id,omitempty" json:"id"`
	SiteID      string             `bson:"site_id" json:"site_id"`
	ZoneID      string             `bson:"zone_id" json:"zone_id"`
	Frequency   Frequency          `bson:"frequency" json:"frequency"`
	Windows     []Window           `bson:"windows" json:"windows"`
	ToleranceHr int                `bson:"tolerance_hr" json:"tolerance_hr"`
	Enabled     bool               `bson:"enabled" json:"enabled"`

	// AnchorAt dùng để tính chu kỳ 3days/weekly (mặc định = CreatedAt)
	AnchorAt  time.Time `bson:"anchor_at" json:"anchor_at"`
	CreatedAt time.Time `bson:"created_at" json:"created_at"`
	UpdatedAt time.Time `bson:"updated_at" json:"updated_at"`
}

type TaskStatus string

const (
	TaskPending   TaskStatus = "pending"
	TaskScheduled TaskStatus = "scheduled"
	TaskDone      TaskStatus = "done"
	TaskOverdue   TaskStatus = "overdue"
)

type Task struct {
	ID        primitive.ObjectID `bson:"_id,omitempty" json:"id"`
	SiteID    string             `bson:"site_id" json:"site_id"`
	ZoneID    string             `bson:"zone_id" json:"zone_id"`
	RuleID    string             `bson:"rule_id" json:"rule_id"` // hex string
	DueAt     time.Time          `bson:"due_at" json:"due_at"`
	Window    Window             `bson:"window" json:"window"`
	Status    TaskStatus         `bson:"status" json:"status"`
	MissionID string             `bson:"mission_id,omitempty" json:"mission_id,omitempty"`
	CreatedAt time.Time          `bson:"created_at" json:"created_at"`
}
