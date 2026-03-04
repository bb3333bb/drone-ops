package zone

import (
	"time"

	"go.mongodb.org/mongo-driver/bson/primitive"
)

type Kind string

const (
	KindMonitoring Kind = "monitoring"
	KindCritical   Kind = "critical"
	KindNoFly      Kind = "no_fly"
	KindCorridor   Kind = "corridor"
)

type MonitorSchedule struct {
	Frequency  string   `bson:"frequency" json:"frequency"`       // "once_daily", "twice_daily"
	TimesOfDay []string `bson:"times_of_day" json:"times_of_day"` // e.g. ["08:00", "14:00"]
}

type Zone struct {
	ID       primitive.ObjectID `bson:"_id,omitempty" json:"id"`
	SiteID   string             `bson:"site_id" json:"site_id"`
	Name     string             `bson:"name" json:"name"`
	Kind     Kind               `bson:"kind" json:"kind"`
	Geometry any                `bson:"geometry" json:"geometry"` // GeoJSON Polygon/LineString
	Priority int                `bson:"priority" json:"priority"`
	Tags     []string           `bson:"tags,omitempty" json:"tags,omitempty"`

	Schedule  *MonitorSchedule `bson:"schedule,omitempty" json:"schedule,omitempty"`
	CreatedAt time.Time        `bson:"created_at" json:"created_at"`
	UpdatedAt time.Time        `bson:"updated_at" json:"updated_at"`
}
