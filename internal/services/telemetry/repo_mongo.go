package telemetry

import (
	"context"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

type Repos struct {
	Assets  *mongo.Collection
	Zones   *mongo.Collection
	Flights *mongo.Collection
}

func NewRepos(db *mongo.Database) Repos {
	return Repos{
		Assets:  db.Collection("assets"),
		Zones:   db.Collection("zones"),
		Flights: db.Collection("flights"),
	}
}

func EnsureIndexes(ctx context.Context, zones *mongo.Collection) error {
	// zones.geometry already has 2dsphere in asset-service EnsureIndexes,
	// but safe to create again (Mongo will ignore duplicates).
	_, err := zones.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys:    bson.D{{Key: "geometry", Value: "2dsphere"}},
		Options: options.Index().SetBackground(true),
	})
	return err
}

func UpdateAssetHeartbeat(ctx context.Context, assets *mongo.Collection, assetID string, siteID string, now time.Time, lat, lng float64) (bool, error) {
	// We store last known position into location (GeoJSON Point) for convenience.
	// This is optional but useful.
	filter := bson.M{"serial": assetID}
	update := bson.M{
		"$set": bson.M{
			"site_id":      siteID,
			"status":       "active",
			"last_seen_at": now,
			"location": bson.M{
				"type":        "Point",
				"coordinates": []float64{lng, lat},
			},
			"updated_at": now,
		},
	}

	res, err := assets.UpdateOne(ctx, filter, update)
	if err != nil {
		return false, err
	}
	// matched=0 means unknown asset serial (you can decide to auto-create later)
	return res.MatchedCount > 0, nil
}

type ZoneHit struct {
	ID   any    `bson:"_id"`
	Site string `bson:"site_id"`
	Kind string `bson:"kind"`
	Name string `bson:"name"`
}

func FindNoFlyZonesContainingPoint(ctx context.Context, zones *mongo.Collection, siteID string, lat, lng float64, limit int) ([]ZoneHit, error) {
	if limit <= 0 || limit > 50 {
		limit = 10
	}
	point := bson.M{
		"type":        "Point",
		"coordinates": []float64{lng, lat},
	}

	filter := bson.M{
		"site_id": siteID,
		"kind":    "no_fly",
		"geometry": bson.M{
			"$geoIntersects": bson.M{
				"$geometry": point,
			},
		},
	}

	cur, err := zones.Find(ctx, filter, options.Find().SetLimit(int64(limit)))
	if err != nil {
		return nil, err
	}
	defer cur.Close(ctx)

	var hits []ZoneHit
	if err := cur.All(ctx, &hits); err != nil {
		return nil, err
	}
	return hits, nil
}

type FlightTrack struct {
	Type        string      `bson:"type" json:"type"` // "LineString"
	Coordinates [][]float64 `bson:"coordinates" json:"coordinates"`
}

type Flight struct {
	ID         primitive.ObjectID `bson:"_id,omitempty" json:"id"`
	SiteID     string             `bson:"site_id" json:"site_id"`
	AssetID    string             `bson:"asset_id" json:"asset_id"`
	StartedAt  time.Time          `bson:"started_at" json:"started_at"`
	EndedAt    *time.Time         `bson:"ended_at,omitempty" json:"ended_at,omitempty"`
	LastSeenAt time.Time          `bson:"last_seen_at" json:"last_seen_at"`
	Track      FlightTrack        `bson:"track" json:"track"`
}

func (r Repos) GetActiveFlight(ctx context.Context, siteID, assetID string) (*Flight, error) {
	filter := bson.M{
		"site_id":  siteID,
		"asset_id": assetID,
		"ended_at": nil,
	}
	// Sort by started_at desc to get the latest one just in case
	opts := options.FindOne().SetSort(bson.M{"started_at": -1})
	var f Flight
	if err := r.Flights.FindOne(ctx, filter, opts).Decode(&f); err != nil {
		if err == mongo.ErrNoDocuments {
			return nil, nil
		}
		return nil, err
	}
	return &f, nil
}

func (r Repos) CreateFlight(ctx context.Context, siteID, assetID string, start time.Time, lat, lng float64) (*Flight, error) {
	f := Flight{
		ID:         primitive.NewObjectID(),
		SiteID:     siteID,
		AssetID:    assetID,
		StartedAt:  start,
		LastSeenAt: start,
		Track: FlightTrack{
			Type:        "LineString",
			Coordinates: [][]float64{{lng, lat}},
		},
	}
	_, err := r.Flights.InsertOne(ctx, f)
	if err != nil {
		return nil, err
	}
	return &f, nil
}

func (r Repos) UpdateFlightTrack(ctx context.Context, flightID primitive.ObjectID, now time.Time, lat, lng float64) error {
	filter := bson.M{"_id": flightID}
	update := bson.M{
		"$push": bson.M{
			"track.coordinates": []float64{lng, lat},
		},
		"$set": bson.M{
			"last_seen_at": now,
		},
	}
	_, err := r.Flights.UpdateOne(ctx, filter, update)
	return err
}

func (r Repos) CloseFlight(ctx context.Context, flightID primitive.ObjectID, endTime time.Time) error {
	filter := bson.M{"_id": flightID}
	update := bson.M{
		"$set": bson.M{
			"ended_at": endTime,
		},
	}
	_, err := r.Flights.UpdateOne(ctx, filter, update)
	return err
}

func (r Repos) GetFlights(ctx context.Context, siteID, assetID string, limit int) ([]Flight, error) {
	filter := bson.M{}
	if siteID != "" {
		filter["site_id"] = siteID
	}
	if assetID != "" {
		filter["asset_id"] = assetID
	}
	if limit <= 0 || limit > 100 {
		limit = 20
	}
	opts := options.Find().SetSort(bson.M{"started_at": -1}).SetLimit(int64(limit))
	cur, err := r.Flights.Find(ctx, filter, opts)
	if err != nil {
		return nil, err
	}
	defer cur.Close(ctx)
	flights := make([]Flight, 0)
	if err := cur.All(ctx, &flights); err != nil {
		return nil, err
	}
	return flights, nil
}
