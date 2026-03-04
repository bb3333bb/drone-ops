package asset

import (
	"context"
	"errors"
	"time"

	ad "drone-ops/internal/domain/asset"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
	mopts "go.mongodb.org/mongo-driver/mongo/options"
)

type AssetUpdate struct {
	SiteID     *string               `json:"site_id,omitempty"`
	Type       *ad.Type              `json:"type,omitempty"`
	Name       *string               `json:"name,omitempty"`
	Serial     *string               `json:"serial,omitempty"`
	Status     *ad.Status            `json:"status,omitempty"`
	Tags       *[]string             `json:"tags,omitempty"`
	Location   *any                  `json:"location,omitempty"`
	Drone      *ad.DroneCapabilities `json:"drone,omitempty"`
	Station    *ad.StationSpec       `json:"station,omitempty"`
	StreamURL  *string               `json:"stream_url,omitempty"`
	LastSeenAt *time.Time            `json:"last_seen_at,omitempty"`
}

type AssetRepo interface {
	EnsureIndexes(ctx context.Context) error

	Create(ctx context.Context, a ad.Asset) (primitive.ObjectID, error)
	Get(ctx context.Context, id primitive.ObjectID) (*ad.Asset, error)
	List(ctx context.Context, siteID string, typ string, status string, limit int) ([]ad.Asset, error)
	Update(ctx context.Context, id primitive.ObjectID, upd AssetUpdate) (*ad.Asset, error)
	Delete(ctx context.Context, id primitive.ObjectID) error
}

type mongoAssetRepo struct {
	coll *mongo.Collection
}

func NewMongoAssetRepo(db *mongo.Database) AssetRepo {
	return &mongoAssetRepo{coll: db.Collection("assets")}
}

func (r *mongoAssetRepo) EnsureIndexes(ctx context.Context) error {
	// Unique serial
	_, err := r.coll.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys:    bson.D{{Key: "serial", Value: 1}},
		Options: mopts.Index().SetUnique(true).SetSparse(true),
	})
	if err != nil {
		return err
	}

	// Filters
	_, err = r.coll.Indexes().CreateMany(ctx, []mongo.IndexModel{
		{Keys: bson.D{{Key: "site_id", Value: 1}}},
		{Keys: bson.D{{Key: "type", Value: 1}}},
		{Keys: bson.D{{Key: "status", Value: 1}}},
		{Keys: bson.D{{Key: "last_seen_at", Value: -1}}},
	})
	if err != nil {
		return err
	}

	// Station location geo index (sparse so drones without location won't break)
	_, err = r.coll.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys:    bson.D{{Key: "location", Value: "2dsphere"}},
		Options: mopts.Index().SetSparse(true),
	})
	return err
}

func (r *mongoAssetRepo) Create(ctx context.Context, a ad.Asset) (primitive.ObjectID, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	res, err := r.coll.InsertOne(ctx, a)
	if err != nil {
		return primitive.NilObjectID, err
	}
	oid, ok := res.InsertedID.(primitive.ObjectID)
	if !ok {
		return primitive.NilObjectID, errors.New("invalid inserted id type")
	}
	return oid, nil
}

func (r *mongoAssetRepo) Get(ctx context.Context, id primitive.ObjectID) (*ad.Asset, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	var out ad.Asset
	if err := r.coll.FindOne(ctx, bson.M{"_id": id}).Decode(&out); err != nil {
		return nil, err
	}
	return &out, nil
}

func (r *mongoAssetRepo) List(ctx context.Context, siteID string, typ string, status string, limit int) ([]ad.Asset, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	filter := bson.M{}
	if siteID != "" {
		filter["site_id"] = siteID
	}
	if typ != "" {
		filter["type"] = typ
	}
	if status != "" {
		filter["status"] = status
	}

	if limit <= 0 || limit > 500 {
		limit = 100
	}

	cur, err := r.coll.Find(ctx, filter, mopts.Find().
		SetLimit(int64(limit)).
		SetSort(bson.D{{Key: "updated_at", Value: -1}, {Key: "_id", Value: -1}}),
	)
	if err != nil {
		return nil, err
	}
	defer cur.Close(ctx)

	var items []ad.Asset
	if err := cur.All(ctx, &items); err != nil {
		return nil, err
	}
	return items, nil
}

func (r *mongoAssetRepo) Update(ctx context.Context, id primitive.ObjectID, upd AssetUpdate) (*ad.Asset, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	set := bson.M{}
	if upd.SiteID != nil {
		set["site_id"] = *upd.SiteID
	}
	if upd.Type != nil {
		set["type"] = *upd.Type
	}
	if upd.Name != nil {
		set["name"] = *upd.Name
	}
	if upd.Serial != nil {
		set["serial"] = *upd.Serial
	}
	if upd.Status != nil {
		set["status"] = *upd.Status
	}
	if upd.Tags != nil {
		set["tags"] = *upd.Tags
	}
	if upd.Location != nil {
		set["location"] = *upd.Location
	}
	if upd.Drone != nil {
		set["drone"] = upd.Drone
	}
	if upd.Station != nil {
		set["station"] = upd.Station
	}
	if upd.StreamURL != nil {
		set["stream_url"] = *upd.StreamURL
	}
	if upd.LastSeenAt != nil {
		set["last_seen_at"] = *upd.LastSeenAt
	}
	set["updated_at"] = time.Now().UTC()

	if len(set) == 1 { // only updated_at
		return r.Get(ctx, id)
	}

	_, err := r.coll.UpdateOne(ctx, bson.M{"_id": id}, bson.M{"$set": set})
	if err != nil {
		return nil, err
	}
	return r.Get(ctx, id)
}

func (r *mongoAssetRepo) Delete(ctx context.Context, id primitive.ObjectID) error {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	_, err := r.coll.DeleteOne(ctx, bson.M{"_id": id})
	return err
}
