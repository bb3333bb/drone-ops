package planning

import (
	"context"
	"errors"
	"time"

	"drone-ops/internal/domain/inspection"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
	mopts "go.mongodb.org/mongo-driver/mongo/options"
)

type RuleUpdate struct {
	SiteID      *string               `json:"site_id,omitempty"`
	ZoneID      *string               `json:"zone_id,omitempty"`
	Frequency   *inspection.Frequency `json:"frequency,omitempty"`
	Windows     *[]inspection.Window  `json:"windows,omitempty"`
	ToleranceHr *int                  `json:"tolerance_hr,omitempty"`
	Enabled     *bool                 `json:"enabled,omitempty"`
	AnchorAt    *time.Time            `json:"anchor_at,omitempty"`
}

type RuleRepo interface {
	EnsureIndexes(ctx context.Context) error

	Create(ctx context.Context, r inspection.Rule) (primitive.ObjectID, error)
	Get(ctx context.Context, id primitive.ObjectID) (*inspection.Rule, error)
	List(ctx context.Context, siteID, zoneID string, enabled *bool, limit int) ([]inspection.Rule, error)
	Update(ctx context.Context, id primitive.ObjectID, upd RuleUpdate) (*inspection.Rule, error)
	Delete(ctx context.Context, id primitive.ObjectID) error
}

type TaskRepo interface {
	EnsureIndexes(ctx context.Context) error

	Exists(ctx context.Context, siteID, zoneID, ruleID string, dueAt time.Time, window inspection.Window) (bool, error)
	Create(ctx context.Context, t inspection.Task) (primitive.ObjectID, error)
	List(ctx context.Context, siteID string, status string, from, to *time.Time, limit int) ([]inspection.Task, error)
	MarkOverdue(ctx context.Context, now time.Time) (int64, error)
	ListOverdueSince(ctx context.Context, since time.Time, limit int) ([]inspection.Task, error)
}

type mongoRuleRepo struct{ coll *mongo.Collection }
type mongoTaskRepo struct{ coll *mongo.Collection }

func NewMongoRuleRepo(db *mongo.Database) RuleRepo {
	return &mongoRuleRepo{coll: db.Collection("inspection_rules")}
}
func NewMongoTaskRepo(db *mongo.Database) TaskRepo {
	return &mongoTaskRepo{coll: db.Collection("inspection_tasks")}
}

func (r *mongoRuleRepo) EnsureIndexes(ctx context.Context) error {
	_, err := r.coll.Indexes().CreateMany(ctx, []mongo.IndexModel{
		{Keys: bson.D{{Key: "site_id", Value: 1}}},
		{Keys: bson.D{{Key: "zone_id", Value: 1}}},
		{Keys: bson.D{{Key: "enabled", Value: 1}}},
		{Keys: bson.D{{Key: "updated_at", Value: -1}}},
	})
	return err
}

func (t *mongoTaskRepo) ListOverdueSince(ctx context.Context, since time.Time, limit int) ([]inspection.Task, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	if limit <= 0 || limit > 1000 {
		limit = 200
	}

	cur, err := t.coll.Find(ctx, bson.M{
		"status": "overdue",
		"due_at": bson.M{"$gte": since},
	}, mopts.Find().SetLimit(int64(limit)).SetSort(bson.D{{Key: "due_at", Value: -1}}))
	if err != nil {
		return nil, err
	}
	defer cur.Close(ctx)

	var items []inspection.Task
	if err := cur.All(ctx, &items); err != nil {
		return nil, err
	}
	return items, nil
}

func (t *mongoTaskRepo) EnsureIndexes(ctx context.Context) error {
	// Unique task per (site, zone, rule, dueAt, window)
	_, err := t.coll.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.D{
			{Key: "site_id", Value: 1},
			{Key: "zone_id", Value: 1},
			{Key: "rule_id", Value: 1},
			{Key: "due_at", Value: 1},
			{Key: "window", Value: 1},
		},
		Options: mopts.Index().SetUnique(true),
	})
	if err != nil {
		return err
	}

	_, err = t.coll.Indexes().CreateMany(ctx, []mongo.IndexModel{
		{Keys: bson.D{{Key: "site_id", Value: 1}}},
		{Keys: bson.D{{Key: "status", Value: 1}}},
		{Keys: bson.D{{Key: "due_at", Value: 1}}},
		{Keys: bson.D{{Key: "zone_id", Value: 1}}},
	})
	return err
}

func (r *mongoRuleRepo) Create(ctx context.Context, rule inspection.Rule) (primitive.ObjectID, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	res, err := r.coll.InsertOne(ctx, rule)
	if err != nil {
		return primitive.NilObjectID, err
	}
	oid, ok := res.InsertedID.(primitive.ObjectID)
	if !ok {
		return primitive.NilObjectID, errors.New("invalid inserted id type")
	}
	return oid, nil
}

func (r *mongoRuleRepo) Get(ctx context.Context, id primitive.ObjectID) (*inspection.Rule, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	var out inspection.Rule
	if err := r.coll.FindOne(ctx, bson.M{"_id": id}).Decode(&out); err != nil {
		return nil, err
	}
	return &out, nil
}

func (r *mongoRuleRepo) List(ctx context.Context, siteID, zoneID string, enabled *bool, limit int) ([]inspection.Rule, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	filter := bson.M{}
	if siteID != "" {
		filter["site_id"] = siteID
	}
	if zoneID != "" {
		filter["zone_id"] = zoneID
	}
	if enabled != nil {
		filter["enabled"] = *enabled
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

	var items []inspection.Rule
	if err := cur.All(ctx, &items); err != nil {
		return nil, err
	}
	return items, nil
}

func (r *mongoRuleRepo) Update(ctx context.Context, id primitive.ObjectID, upd RuleUpdate) (*inspection.Rule, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	set := bson.M{}
	if upd.SiteID != nil {
		set["site_id"] = *upd.SiteID
	}
	if upd.ZoneID != nil {
		set["zone_id"] = *upd.ZoneID
	}
	if upd.Frequency != nil {
		set["frequency"] = *upd.Frequency
	}
	if upd.Windows != nil {
		set["windows"] = *upd.Windows
	}
	if upd.ToleranceHr != nil {
		set["tolerance_hr"] = *upd.ToleranceHr
	}
	if upd.Enabled != nil {
		set["enabled"] = *upd.Enabled
	}
	if upd.AnchorAt != nil {
		set["anchor_at"] = *upd.AnchorAt
	}
	set["updated_at"] = time.Now().UTC()

	if len(set) == 1 {
		return r.Get(ctx, id)
	}

	if _, err := r.coll.UpdateOne(ctx, bson.M{"_id": id}, bson.M{"$set": set}); err != nil {
		return nil, err
	}
	return r.Get(ctx, id)
}

func (r *mongoRuleRepo) Delete(ctx context.Context, id primitive.ObjectID) error {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	_, err := r.coll.DeleteOne(ctx, bson.M{"_id": id})
	return err
}

func (t *mongoTaskRepo) Exists(ctx context.Context, siteID, zoneID, ruleID string, dueAt time.Time, window inspection.Window) (bool, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	err := t.coll.FindOne(ctx, bson.M{
		"site_id": siteID,
		"zone_id": zoneID,
		"rule_id": ruleID,
		"due_at":  dueAt,
		"window":  window,
	}).Err()

	if err == nil {
		return true, nil
	}
	if errors.Is(err, mongo.ErrNoDocuments) {
		return false, nil
	}
	return false, err
}

func (t *mongoTaskRepo) Create(ctx context.Context, task inspection.Task) (primitive.ObjectID, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	res, err := t.coll.InsertOne(ctx, task)
	if err != nil {
		return primitive.NilObjectID, err
	}
	oid, ok := res.InsertedID.(primitive.ObjectID)
	if !ok {
		return primitive.NilObjectID, errors.New("invalid inserted id type")
	}
	return oid, nil
}

func (t *mongoTaskRepo) List(ctx context.Context, siteID string, status string, from, to *time.Time, limit int) ([]inspection.Task, error) {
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
		filter["due_at"] = rng
	}

	if limit <= 0 || limit > 1000 {
		limit = 200
	}

	cur, err := t.coll.Find(ctx, filter, mopts.Find().
		SetLimit(int64(limit)).
		SetSort(bson.D{{Key: "due_at", Value: 1}, {Key: "_id", Value: 1}}),
	)
	if err != nil {
		return nil, err
	}
	defer cur.Close(ctx)

	var items []inspection.Task
	if err := cur.All(ctx, &items); err != nil {
		return nil, err
	}
	return items, nil
}

func (t *mongoTaskRepo) MarkOverdue(ctx context.Context, now time.Time) (int64, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	res, err := t.coll.UpdateMany(ctx,
		bson.M{
			"status": bson.M{"$in": []string{string(inspection.TaskPending), string(inspection.TaskScheduled)}},
			"due_at": bson.M{"$lt": now},
		},
		bson.M{"$set": bson.M{"status": inspection.TaskOverdue}},
	)
	if err != nil {
		return 0, err
	}
	return res.ModifiedCount, nil
}
