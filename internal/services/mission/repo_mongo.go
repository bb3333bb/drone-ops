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
	UpdateRoute(ctx context.Context, id primitive.ObjectID, route *mission.GeoJSONLineString, waypoints []mission.Waypoint) error
	UpdateFull(ctx context.Context, id primitive.ObjectID, set bson.M) error
} // end MissionRepo

type TaskAssignRepo interface {
	// Assign pending tasks to mission: only tasks pending AND mission_id not set
	AssignTasks(ctx context.Context, taskOIDs []primitive.ObjectID, missionID string) (modified int64, err error)
	GetTasks(ctx context.Context, ids []string) ([]TaskInfo, error)
}

type ZoneRepo interface {
	GetGeometries(ctx context.Context, ids []string) (map[string]any, error)
	GetFull(ctx context.Context, id string) (*ZoneInfo, error)
}

type AssetRepo interface {
	ListStations(ctx context.Context, siteID string) ([]StationInfo, error)
	GetAsset(ctx context.Context, id string) (*AssetInfo, error)
}

type MediaRepo interface {
	Save(ctx context.Context, m *mission.MissionMedia) error
	List(ctx context.Context, missionID string) ([]*mission.MissionMedia, error)
}

type ReportRepo interface {
	Save(ctx context.Context, r *mission.MissionReport) error
	GetByMissionID(ctx context.Context, missionID string) (*mission.MissionReport, error)
}

type TaskInfo struct {
	ID     string
	ZoneID string
}

type StationInfo struct {
	ID       string
	Location any // GeoJSON Point
}

type ZoneInfo struct {
	ID       string
	Name     string
	Geometry any
}

type AssetInfo struct {
	ID       string
	Name     string
	Type     string
	Location any
}

type mongoMissionRepo struct{ coll *mongo.Collection }
type mongoTaskAssignRepo struct{ coll *mongo.Collection }
type mongoZoneRepo struct{ coll *mongo.Collection }
type mongoAssetRepo struct{ coll *mongo.Collection }
type mongoMediaRepo struct{ coll *mongo.Collection }
type mongoReportRepo struct{ coll *mongo.Collection }

func NewMongoMissionRepo(db *mongo.Database) MissionRepo {
	return &mongoMissionRepo{coll: db.Collection("missions")}
}
func NewMongoMediaRepo(db *mongo.Database) MediaRepo {
	return &mongoMediaRepo{coll: db.Collection("mission_media")}
}
func NewMongoTaskAssignRepo(db *mongo.Database) TaskAssignRepo {
	return &mongoTaskAssignRepo{coll: db.Collection("inspection_tasks")}
}
func NewMongoZoneRepo(db *mongo.Database) ZoneRepo {
	return &mongoZoneRepo{coll: db.Collection("zones")}
}
func NewMongoAssetRepo(db *mongo.Database) AssetRepo {
	return &mongoAssetRepo{coll: db.Collection("assets")}
}
func NewMongoReportRepo(db *mongo.Database) ReportRepo {
	return &mongoReportRepo{coll: db.Collection("mission_reports")}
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
		SetSort(bson.D{{Key: "scheduled_at", Value: -1}, {Key: "_id", Value: -1}}),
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

func (r *mongoMissionRepo) UpdateRoute(ctx context.Context, id primitive.ObjectID, route *mission.GeoJSONLineString, waypoints []mission.Waypoint) error {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	_, err := r.coll.UpdateOne(ctx, bson.M{"_id": id}, bson.M{
		"$set": bson.M{
			"planned_route": route,
			"waypoints":     waypoints,
			"updated_at":    time.Now().UTC(),
		},
	})
	return err
}

func (r *mongoMissionRepo) UpdateFull(ctx context.Context, id primitive.ObjectID, set bson.M) error {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	set["updated_at"] = time.Now().UTC()
	_, err := r.coll.UpdateOne(ctx, bson.M{"_id": id}, bson.M{"$set": set})
	return err
}

// ── Media repo ──

func (r *mongoMediaRepo) Save(ctx context.Context, m *mission.MissionMedia) error {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	if m.ID.IsZero() {
		m.ID = primitive.NewObjectID()
	}
	_, err := r.coll.InsertOne(ctx, m)
	return err
}

func (r *mongoMediaRepo) List(ctx context.Context, missionID string) ([]*mission.MissionMedia, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	filter := bson.M{"mission_id": missionID}
	opts := mopts.Find().SetSort(bson.D{{Key: "captured_at_start", Value: 1}})

	cur, err := r.coll.Find(ctx, filter, opts)
	if err != nil {
		return nil, err
	}
	defer cur.Close(ctx)

	var items []*mission.MissionMedia
	if err := cur.All(ctx, &items); err != nil {
		return nil, err
	}
	return items, nil
}

// ── Task assign repo ──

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

func (t *mongoTaskAssignRepo) GetTasks(ctx context.Context, ids []string) ([]TaskInfo, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	oids := make([]primitive.ObjectID, 0, len(ids))
	for _, id := range ids {
		if oid, err := primitive.ObjectIDFromHex(id); err == nil {
			oids = append(oids, oid)
		}
	}

	cur, err := t.coll.Find(ctx, bson.M{"_id": bson.M{"$in": oids}})
	if err != nil {
		return nil, err
	}
	defer cur.Close(ctx)

	var results []struct {
		ID     primitive.ObjectID `bson:"_id"`
		ZoneID string             `bson:"zone_id"`
	}
	if err := cur.All(ctx, &results); err != nil {
		return nil, err
	}

	infos := make([]TaskInfo, len(results))
	for i, r := range results {
		infos[i] = TaskInfo{
			ID:     r.ID.Hex(),
			ZoneID: r.ZoneID,
		}
	}
	return infos, nil
}

// ── Zone repo ──

func (z *mongoZoneRepo) GetGeometries(ctx context.Context, ids []string) (map[string]any, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	oids := make([]primitive.ObjectID, 0, len(ids))
	for _, id := range ids {
		if oid, err := primitive.ObjectIDFromHex(id); err == nil {
			oids = append(oids, oid)
		}
	}

	cur, err := z.coll.Find(ctx, bson.M{"_id": bson.M{"$in": oids}}, mopts.Find().SetProjection(bson.M{"_id": 1, "geometry": 1}))
	if err != nil {
		return nil, err
	}
	defer cur.Close(ctx)

	var results []struct {
		ID       primitive.ObjectID `bson:"_id"`
		Geometry any                `bson:"geometry"`
	}
	if err := cur.All(ctx, &results); err != nil {
		return nil, err
	}

	out := make(map[string]any)
	for _, r := range results {
		out[r.ID.Hex()] = r.Geometry
	}
	return out, nil
}

func (z *mongoZoneRepo) GetFull(ctx context.Context, id string) (*ZoneInfo, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	oid, err := primitive.ObjectIDFromHex(id)
	if err != nil {
		return nil, err
	}

	var result struct {
		ID       primitive.ObjectID `bson:"_id"`
		Name     string             `bson:"name"`
		Geometry any                `bson:"geometry"`
	}
	if err := z.coll.FindOne(ctx, bson.M{"_id": oid}).Decode(&result); err != nil {
		return nil, err
	}

	return &ZoneInfo{
		ID:       result.ID.Hex(),
		Name:     result.Name,
		Geometry: result.Geometry,
	}, nil
}

// ── Asset repo ──

func (a *mongoAssetRepo) ListStations(ctx context.Context, siteID string) ([]StationInfo, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	// type=station, site_id=...
	filter := bson.M{
		"site_id": siteID,
		"type":    "station",
	}
	cur, err := a.coll.Find(ctx, filter, mopts.Find().SetProjection(bson.M{"_id": 1, "location": 1}))
	if err != nil {
		return nil, err
	}
	defer cur.Close(ctx)

	var results []struct {
		ID       primitive.ObjectID `bson:"_id"`
		Location any                `bson:"location"`
	}
	if err := cur.All(ctx, &results); err != nil {
		return nil, err
	}

	infos := make([]StationInfo, len(results))
	for i, r := range results {
		infos[i] = StationInfo{
			ID:       r.ID.Hex(),
			Location: r.Location,
		}
	}
	return infos, nil
}

func (a *mongoAssetRepo) GetAsset(ctx context.Context, id string) (*AssetInfo, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	oid, err := primitive.ObjectIDFromHex(id)
	if err != nil {
		return nil, err
	}

	var result struct {
		ID       primitive.ObjectID `bson:"_id"`
		Name     string             `bson:"name"`
		Type     string             `bson:"type"`
		Location any                `bson:"location"`
	}
	if err := a.coll.FindOne(ctx, bson.M{"_id": oid}).Decode(&result); err != nil {
		return nil, err
	}

	return &AssetInfo{
		ID:       result.ID.Hex(),
		Name:     result.Name,
		Type:     result.Type,
		Location: result.Location,
	}, nil
}

// ── Report repo ──

func (r *mongoReportRepo) Save(ctx context.Context, report *mission.MissionReport) error {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	if report.ID.IsZero() {
		report.ID = primitive.NewObjectID()
	}
	_, err := r.coll.InsertOne(ctx, report)
	return err
}

func (r *mongoReportRepo) GetByMissionID(ctx context.Context, missionID string) (*mission.MissionReport, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	var out mission.MissionReport
	if err := r.coll.FindOne(ctx, bson.M{"mission_id": missionID}).Decode(&out); err != nil {
		return nil, err
	}
	return &out, nil
}
