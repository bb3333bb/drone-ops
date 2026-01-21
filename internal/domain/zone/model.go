package zone

import "go.mongodb.org/mongo-driver/bson/primitive"

type Kind string

const (
	KindMonitoring Kind = "monitoring"
	KindCritical   Kind = "critical"
	KindNoFly      Kind = "no_fly"
	KindCorridor   Kind = "corridor"
)

type Zone struct {
	ID       primitive.ObjectID `bson:"_id,omitempty" json:"id"`
	SiteID   string             `bson:"site_id" json:"site_id"`
	Name     string             `bson:"name" json:"name"`
	Kind     Kind               `bson:"kind" json:"kind"`
	Geometry any                `bson:"geometry" json:"geometry"` // GeoJSON Polygon/LineString
	Priority int                `bson:"priority" json:"priority"`
	Tags     []string           `bson:"tags,omitempty" json:"tags,omitempty"`
}
