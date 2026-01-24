package mission

import (
	"context"
	"errors"
	"time"

	"drone-ops/internal/domain/mission"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
	mopts "go.mongodb.org/mongo-driver/mongo/options"
)

type MissionRepo interface {
	EnsureIndexes(ctx context.Context) error
	Delete(ctx context.Context, id primitive.ObjectID) error

	Create(ctx context.Context, m mission.Mission) (primitive.ObjectID, error)
	Get(ctx context.Context, id primitive.ObjectID) (*mission.Mission, error)
	List(ctx context.Context, siteID, status string, from, to *time.Time, limit int) ([]mission.Mission, error)
	UpdateStatus(ctx context.Context, id primitive.ObjectID, status mission.Status) (*mission.Mission, error)
	UpdateStatusByHexID(ctx context.Context, idHex string, status mission.Status) (*mission.Mission, error)
	AttachFlight(ctx context.Context, id primitive.ObjectID, flightID string, startedAt time.Time) error
	SetExecutionSummary(ctx context.Context, id primitive.ObjectID, endedAt time.Time, summary mission.ExecutionSummary) error
}

type TaskAssignRepo interface {
	// Assign pending tasks to mission: only tasks pending AND mission_id not set
	AssignTasks(ctx context.Context, taskOIDs []primitive.ObjectID, missionID string) (modified int64, err error)
}

type mongoMissionRepo struct{ coll *mongo.Collection }
type mongoTaskAssignRepo struct{ coll *mongo.Collection }

func NewMongoMissionRepo(db *mongo.Database) MissionRepo {
	return &mongoMissionRepo{coll: db.Collection("missions")}
}
func NewMongoTaskAssignRepo(db *mongo.Database) TaskAssignRepo {
	return &mongoTaskAssignRepo{coll: db.Collection("inspection_tasks")}
}

func (r *mongoMissionRepo) UpdateStatusByHexID(ctx context.Context, idHex string, status mission.Status) (*mission.Mission, error) {
	oid, err := primitive.ObjectIDFromHex(idHex)
	if err != nil {
		return nil, err
	}
	return r.UpdateStatus(ctx, oid, status)
}

func (r *mongoMissionRepo) EnsureIndexes(ctx context.Context) error {
	_, err := r.coll.Indexes().CreateMany(ctx, []mongo.IndexModel{
		{Keys: bson.D{{Key: "site_id", Value: 1}}},
		{Keys: bson.D{{Key: "status", Value: 1}}},
		{Keys: bson.D{{Key: "scheduled_at", Value: 1}}},
		{Keys: bson.D{{Key: "updated_at", Value: -1}}},
	})
	return err
}

func (r *mongoMissionRepo) Delete(ctx context.Context, id primitive.ObjectID) error {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	_, err := r.coll.DeleteOne(ctx, bson.M{"_id": id})
	return err
}

func (r *mongoMissionRepo) Create(ctx context.Context, m mission.Mission) (primitive.ObjectID, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	res, err := r.coll.InsertOne(ctx, m)
	if err != nil {
		return primitive.NilObjectID, err
	}
	oid, ok := res.InsertedID.(primitive.ObjectID)
	if !ok {
		return primitive.NilObjectID, errors.New("invalid inserted id type")
	}
	return oid, nil
}

func (r *mongoMissionRepo) Get(ctx context.Context, id primitive.ObjectID) (*mission.Mission, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	var out mission.Mission
	if err := r.coll.FindOne(ctx, bson.M{"_id": id}).Decode(&out); err != nil {
		return nil, err
	}
	return &out, nil
}

func (r *mongoMissionRepo) List(ctx context.Context, siteID, status string, from, to *time.Time, limit int) ([]mission.Mission, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	filter := bson.M{}
	if siteID != "" {
		filter["site_id"] = siteID
	}
	if status != "" {
		filter["status"] = status
	}
	if from != nil || to != nil {
		rng := bson.M{}
		if from != nil {
			rng["$gte"] = *from
		}
		if to != nil {
			rng["$lt"] = *to
		}
		filter["scheduled_at"] = rng
	}

	if limit <= 0 || limit > 500 {
		limit = 100
	}

	cur, err := r.coll.Find(ctx, filter, mopts.Find().
		SetLimit(int64(limit)).
		SetSort(bson.D{{Key: "scheduled_at", Value: 1}, {Key: "_id", Value: 1}}),
	)
	if err != nil {
		return nil, err
	}
	defer cur.Close(ctx)

	var items []mission.Mission
	if err := cur.All(ctx, &items); err != nil {
		return nil, err
	}
	return items, nil
}

func (r *mongoMissionRepo) UpdateStatus(ctx context.Context, id primitive.ObjectID, status mission.Status) (*mission.Mission, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	_, err := r.coll.UpdateOne(ctx, bson.M{"_id": id}, bson.M{
		"$set": bson.M{
			"status":     status,
			"updated_at": time.Now().UTC(),
		},
	})
	if err != nil {
		return nil, err
	}
	return r.Get(ctx, id)
}

func (r *mongoMissionRepo) AttachFlight(ctx context.Context, id primitive.ObjectID, flightID string, startedAt time.Time) error {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	_, err := r.coll.UpdateOne(ctx, bson.M{"_id": id}, bson.M{
		"$set": bson.M{
			"flight_id":         flightID,
			"actual_started_at": startedAt,
			"updated_at":        time.Now().UTC(),
		},
	})
	return err
}

func (r *mongoMissionRepo) SetExecutionSummary(ctx context.Context, id primitive.ObjectID, endedAt time.Time, summary mission.ExecutionSummary) error {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	_, err := r.coll.UpdateOne(ctx, bson.M{"_id": id}, bson.M{
		"$set": bson.M{
			"actual_ended_at":   endedAt,
			"execution_summary": summary,
			"updated_at":        time.Now().UTC(),
		},
	})
	return err
}

func (t *mongoTaskAssignRepo) AssignTasks(ctx context.Context, taskOIDs []primitive.ObjectID, missionID string) (int64, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	res, err := t.coll.UpdateMany(ctx, bson.M{
		"_id":        bson.M{"$in": taskOIDs},
		"status":     "pending",
		"mission_id": bson.M{"$exists": false},
	}, bson.M{
		"$set": bson.M{
			"status":     "scheduled",
			"mission_id": missionID,
		},
	})
	if err != nil {
		return 0, err
	}
	return res.ModifiedCount, nil
}
