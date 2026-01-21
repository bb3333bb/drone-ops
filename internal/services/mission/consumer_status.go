package mission

import (
	"context"
	"encoding/json"
	"log"
	"strings"

	"drone-ops/internal/domain/mission"
	"drone-ops/internal/events"

	"github.com/nats-io/nats.go"
	"go.mongodb.org/mongo-driver/bson/primitive"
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
		switch st {
		case mission.StatusPlanned, mission.StatusDispatched, mission.StatusRunning, mission.StatusCompleted, mission.StatusFailed:
		default:
			return
		}

		oid, err := primitive.ObjectIDFromHex(mid)
		if err != nil {
			log.Println("[mission] invalid mission id:", mid)
			return
		}

		if _, err := s.missions.UpdateStatus(context.Background(), oid, st); err != nil {
			log.Println("[mission] update status error:", err)
			return
		}
	})

	return err
}
