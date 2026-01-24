package alert

import (
	"context"
	"errors"
	"time"

	"drone-ops/internal/domain/alert"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	mopts "go.mongodb.org/mongo-driver/mongo/options"
	"go.mongodb.org/mongo-driver/mongo"
)

type Repo interface {
	EnsureIndexes(ctx context.Context) error
	Create(ctx context.Context, a alert.Alert) (primitive.ObjectID, error)
	List(ctx context.Context, siteID, status string, limit int) ([]alert.Alert, error)
	Ack(ctx context.Context, id primitive.ObjectID, ackBy string) (*alert.Alert, error)
}

type mongoRepo struct{ coll *mongo.Collection }

func NewMongoRepo(db *mongo.Database) Repo {
	return &mongoRepo{coll: db.Collection("alerts")}
}

func (r *mongoRepo) EnsureIndexes(ctx context.Context) error {
	_, err := r.coll.Indexes().CreateMany(ctx, []mongo.IndexModel{
		{Keys: bson.D{{Key: "site_id", Value: 1}}},
		{Keys: bson.D{{Key: "status", Value: 1}}},
		{Keys: bson.D{{Key: "severity", Value: 1}}},
		{Keys: bson.D{{Key: "created_at", Value: -1}}},
	})
	return err
}

func (r *mongoRepo) Create(ctx context.Context, a alert.Alert) (primitive.ObjectID, error) {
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

func (r *mongoRepo) List(ctx context.Context, siteID, status string, limit int) ([]alert.Alert, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	filter := bson.M{}
	if siteID != "" {
		filter["site_id"] = siteID
	}
	if status != "" {
		filter["status"] = status
	}

	if limit <= 0 || limit > 500 {
		limit = 100
	}

	cur, err := r.coll.Find(ctx, filter, mopts.Find().
		SetLimit(int64(limit)).
		SetSort(bson.D{{Key: "created_at", Value: -1}, {Key: "_id", Value: -1}}),
	)
	if err != nil {
		return nil, err
	}
	defer cur.Close(ctx)

	var items []alert.Alert
	if err := cur.All(ctx, &items); err != nil {
		return nil, err
	}
	return items, nil
}

func (r *mongoRepo) Ack(ctx context.Context, id primitive.ObjectID, ackBy string) (*alert.Alert, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	now := time.Now().UTC()
	_, err := r.coll.UpdateOne(ctx, bson.M{"_id": id}, bson.M{
		"$set": bson.M{
			"status": "ack",
			"ack_by": ackBy,
			"ack_at": now,
		},
	})
	if err != nil {
		return nil, err
	}

	var out alert.Alert
	if err := r.coll.FindOne(ctx, bson.M{"_id": id}).Decode(&out); err != nil {
		return nil, err
	}
	return &out, nil
}
