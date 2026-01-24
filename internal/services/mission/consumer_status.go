package mission

import (
	"context"
	"encoding/json"
	"log"
	"strings"

	"time"

	"drone-ops/internal/domain/mission"
	flightDomain "drone-ops/internal/domain/telemetry"
	"drone-ops/internal/events"

	"github.com/nats-io/nats.go"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

// StartStatusConsumer subscribes mission.status.* and updates mission status in Mongo.
func (s *Service) StartStatusConsumer(ctx context.Context) error {
	if s.nc == nil {
		return nil
	}

	_, err := s.nc.Subscribe(events.SubjectMissionStatus+".*", func(msg *nats.Msg) {
		var evt events.MissionStatusEvent
		if err := json.Unmarshal(msg.Data, &evt); err != nil {
			log.Println("[mission] bad status event:", err)
			return
		}

		// Determine mission id
		mid := strings.TrimSpace(evt.MissionID)
		if mid == "" {
			parts := strings.Split(msg.Subject, ".")
			if len(parts) >= 3 {
				mid = parts[2]
			}
		}
		if mid == "" {
			log.Println("[mission] missing mission_id")
			return
		}

		st := mission.Status(strings.ToLower(strings.TrimSpace(evt.Status)))
		oid, err := primitive.ObjectIDFromHex(mid)
		if err != nil {
			log.Println("[mission] invalid mission id:", mid)
			return
		}

		// Update Status
		m, err := s.missions.UpdateStatus(context.Background(), oid, st)
		if err != nil {
			log.Println("[mission] update status error:", err)
			return
		}
		if m == nil {
			// mission not found
			return
		}

		// Correlation Logic
		bgCtx := context.Background()
		switch st {
		case mission.StatusRunning:
			s.handleRunning(bgCtx, m)
		case mission.StatusCompleted, mission.StatusFailed:
			s.handleFinished(bgCtx, m)
		}
	})

	return err
}

func (s *Service) handleRunning(ctx context.Context, m *mission.Mission) {
	// Find active flight for asset
	filter := bson.M{
		"site_id":  m.SiteID,
		"asset_id": m.AssetID,
		"ended_at": nil,
	}
	opts := options.FindOne().SetSort(bson.M{"started_at": -1})
	var f flightDomain.Flight
	if err := s.flights.FindOne(ctx, filter, opts).Decode(&f); err != nil {
		if err != mongo.ErrNoDocuments {
			log.Println("[mission] find active flight error:", err)
		}
		return
	}

	// Link flight -> mission
	_, err := s.flights.UpdateOne(ctx, bson.M{"_id": f.ID}, bson.M{
		"$set": bson.M{
			"mission_id":               m.ID.Hex(),
			"mission_status_at_attach": "running",
		},
	})
	if err != nil {
		log.Println("[mission] link flight error:", err)
		return
	}

	// Link mission -> flight
	if err := s.missions.AttachFlight(ctx, m.ID, f.ID.Hex(), f.StartedAt); err != nil {
		log.Println("[mission] attach flight error:", err)
	}
}

func (s *Service) handleFinished(ctx context.Context, m *mission.Mission) {
	if m.FlightID == "" {
		return
	}
	flightOID, err := primitive.ObjectIDFromHex(m.FlightID)
	if err != nil {
		return
	}

	var f flightDomain.Flight
	if err := s.flights.FindOne(ctx, bson.M{"_id": flightOID}).Decode(&f); err != nil {
		return
	}

	endedAt := time.Now().UTC()
	if f.EndedAt != nil {
		endedAt = *f.EndedAt
	} else {
		// Flight might still be active, use LastSeenAt or Now
		if !f.LastSeenAt.IsZero() {
			endedAt = f.LastSeenAt
		}
	}

	duration := int(endedAt.Sub(f.StartedAt).Seconds())
	if duration < 0 {
		duration = 0
	}

	points := 0
	if f.Track.Coordinates != nil {
		points = len(f.Track.Coordinates)
	}

	summary := mission.ExecutionSummary{
		DurationSeconds: duration,
		PointsCount:     points,
	}

	if err := s.missions.SetExecutionSummary(ctx, m.ID, endedAt, summary); err != nil {
		log.Println("[mission] set summary error:", err)
	}
}
