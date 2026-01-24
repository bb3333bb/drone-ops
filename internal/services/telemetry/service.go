package telemetry

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	domain "drone-ops/internal/domain/telemetry"
	"drone-ops/internal/events"

	"github.com/nats-io/nats.go"
	"go.mongodb.org/mongo-driver/mongo"
)

type service struct {
	db    *mongo.Database
	repos Repos
	nc    *nats.Conn
}

func NewService(db *mongo.Database, nc *nats.Conn) *service {
	return &service{
		db:    db,
		repos: NewRepos(db),
		nc:    nc,
	}
}

func (s *service) Ensure(ctx context.Context) error {
	return EnsureIndexes(ctx, s.repos.Zones)
}

func (s *service) IngestTelemetry(r IngestRequest) (IngestResult, error) {
	r.SiteID = strings.TrimSpace(r.SiteID)
	r.AssetID = strings.TrimSpace(r.AssetID)

	if r.SiteID == "" {
		return IngestResult{}, errors.New("site_id is required")
	}
	if r.AssetID == "" {
		return IngestResult{}, errors.New("asset_id is required (use asset serial)")
	}
	if r.Lat < -90 || r.Lat > 90 || r.Lng < -180 || r.Lng > 180 {
		return IngestResult{}, errors.New("invalid lat/lng")
	}

	ts, err := time.Parse(time.RFC3339, r.Ts)
	if err != nil {
		return IngestResult{}, errors.New("ts must be RFC3339")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	updated, err := UpdateAssetHeartbeat(ctx, s.repos.Assets, r.AssetID, r.SiteID, ts.UTC(), r.Lat, r.Lng)
	if err != nil {
		return IngestResult{}, err
	}

	// Flight session tracking
	activeFlight, err := s.repos.GetActiveFlight(ctx, r.SiteID, r.AssetID)
	if err != nil {
		fmt.Printf("Error getting active flight: %v\n", err)
		// non-fatal, proceed
	}

	if activeFlight != nil {
		// If idle for > 5 mins, close it and start new
		if ts.Sub(activeFlight.LastSeenAt) > 5*time.Minute {
			if err := s.repos.CloseFlight(ctx, activeFlight.ID, activeFlight.LastSeenAt); err != nil {
				fmt.Printf("Error closing flight: %v\n", err)
			}
			if _, err := s.repos.CreateFlight(ctx, r.SiteID, r.AssetID, ts.UTC(), r.Lat, r.Lng); err != nil {
				fmt.Printf("Error creating flight: %v\n", err)
			}
		} else {
			if err := s.repos.UpdateFlightTrack(ctx, activeFlight.ID, ts.UTC(), r.Lat, r.Lng); err != nil {
				fmt.Printf("Error updating flight track: %v\n", err)
			}
		}
	} else {
		if _, err := s.repos.CreateFlight(ctx, r.SiteID, r.AssetID, ts.UTC(), r.Lat, r.Lng); err != nil {
			fmt.Printf("Error creating flight: %v\n", err)
		}
	}

	// geofence check (no_fly)
	hits, err := FindNoFlyZonesContainingPoint(ctx, s.repos.Zones, r.SiteID, r.Lat, r.Lng, 10)
	if err != nil {
		return IngestResult{}, err
	}

	var alerts []events.AlertRaised
	for _, z := range hits {
		zoneID := fmt.Sprintf("%v", z.ID)
		a := events.AlertRaised{
			SiteID:     r.SiteID,
			Type:       "GEOFENCE_BREACH",
			Severity:   "high",
			EntityType: "asset",
			EntityID:   r.AssetID,
			ZoneID:     zoneID,
			Message:    fmt.Sprintf("Asset %s entered no_fly zone %s", r.AssetID, zoneID),
			CreatedAt:  time.Now().UTC(),
		}
		alerts = append(alerts, a)
		_ = s.publish(events.SubjectAlertRaised, a)
	}

	return IngestResult{
		UpdatedAsset: updated,
		Alerts:       alerts,
	}, nil
}

func (s *service) publish(subject string, v any) error {
	if s.nc == nil {
		return nil
	}
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return s.nc.Publish(subject, b)
}
func (s *service) ListFlights(ctx context.Context, siteID, assetID string, limit int) ([]domain.Flight, error) {
	return s.repos.GetFlights(ctx, siteID, assetID, limit)
}
