package asset

import (
	"context"
	"errors"
	"time"

	"drone-ops/internal/domain/zone"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
	mopts "go.mongodb.org/mongo-driver/mongo/options"
)

type ZoneRepo interface {
	EnsureIndexes(ctx context.Context) error

	CreateZone(ctx context.Context, z zone.Zone) (primitive.ObjectID, error)
	GetZone(ctx context.Context, id primitive.ObjectID) (*zone.Zone, error)
	ListZones(ctx context.Context, siteID string, kind string, limit int) ([]zone.Zone, error)
	UpdateZone(ctx context.Context, id primitive.ObjectID, upd ZoneUpdate) (*zone.Zone, error)
	DeleteZone(ctx context.Context, id primitive.ObjectID) error
}

type mongoZoneRepo struct {
	coll *mongo.Collection
}

func NewMongoZoneRepo(db *mongo.Database) ZoneRepo {
	return &mongoZoneRepo{coll: db.Collection("zones")}
}

func (r *mongoZoneRepo) EnsureIndexes(ctx context.Context) error {
	// 2dsphere index for GeoJSON queries
	_, err := r.coll.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.D{{Key: "geometry", Value: "2dsphere"}},
	})
	if err != nil {
		return err
	}
	// Helpful filtering indexes
	_, err = r.coll.Indexes().CreateMany(ctx, []mongo.IndexModel{
		{Keys: bson.D{{Key: "site_id", Value: 1}}},
		{Keys: bson.D{{Key: "kind", Value: 1}}},
		{Keys: bson.D{{Key: "priority", Value: -1}}},
	})
	return err
}

func (r *mongoZoneRepo) CreateZone(ctx context.Context, z zone.Zone) (primitive.ObjectID, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	res, err := r.coll.InsertOne(ctx, z)
	if err != nil {
		return primitive.NilObjectID, err
	}
	oid, ok := res.InsertedID.(primitive.ObjectID)
	if !ok {
		return primitive.NilObjectID, errors.New("invalid inserted id type")
	}
	return oid, nil
}

func (r *mongoZoneRepo) GetZone(ctx context.Context, id primitive.ObjectID) (*zone.Zone, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	var out zone.Zone
	err := r.coll.FindOne(ctx, bson.M{"_id": id}).Decode(&out)
	if err != nil {
		return nil, err
	}
	return &out, nil
}

func (r *mongoZoneRepo) ListZones(ctx context.Context, siteID string, kind string, limit int) ([]zone.Zone, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	filter := bson.M{}
	if siteID != "" {
		filter["site_id"] = siteID
	}
	if kind != "" {
		filter["kind"] = kind
	}

	if limit <= 0 || limit > 500 {
		limit = 100
	}

	cur, err := r.coll.Find(
		ctx,
		filter,
		mopts.Find().SetLimit(int64(limit)).SetSort(bson.D{{Key: "priority", Value: -1}, {Key: "_id", Value: -1}}),
	)
	if err != nil {
		return nil, err
	}
	defer cur.Close(ctx)

	var items []zone.Zone
	if err := cur.All(ctx, &items); err != nil {
		return nil, err
	}
	return items, nil
}

type ZoneUpdate struct {
	SiteID   *string               `json:"site_id,omitempty"`
	Name     *string               `json:"name,omitempty"`
	Kind     *zone.Kind            `json:"kind,omitempty"`
	Geometry *any                  `json:"geometry,omitempty"`
	Priority *int                  `json:"priority,omitempty"`
	Tags     *[]string             `json:"tags,omitempty"`
	Schedule *zone.MonitorSchedule `json:"schedule,omitempty"`
}

func (r *mongoZoneRepo) UpdateZone(ctx context.Context, id primitive.ObjectID, upd ZoneUpdate) (*zone.Zone, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	set := bson.M{"updated_at": time.Now().UTC()}
	if upd.SiteID != nil {
		set["site_id"] = *upd.SiteID
	}
	if upd.Name != nil {
		set["name"] = *upd.Name
	}
	if upd.Kind != nil {
		set["kind"] = *upd.Kind
	}
	if upd.Geometry != nil {
		set["geometry"] = *upd.Geometry
	}
	if upd.Priority != nil {
		set["priority"] = *upd.Priority
	}
	if upd.Tags != nil {
		set["tags"] = *upd.Tags
	}
	if upd.Schedule != nil {
		set["schedule"] = upd.Schedule
	}

	_, err := r.coll.UpdateOne(ctx, bson.M{"_id": id}, bson.M{"$set": set})
	if err != nil {
		return nil, err
	}
	return r.GetZone(ctx, id)
}

func (r *mongoZoneRepo) DeleteZone(ctx context.Context, id primitive.ObjectID) error {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	_, err := r.coll.DeleteOne(ctx, bson.M{"_id": id})
	return err
}
