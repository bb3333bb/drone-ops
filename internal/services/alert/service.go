package alert

import (
	"context"
	"encoding/json"
	"log"
	"strings"
	"time"

	"drone-ops/internal/domain/alert"
	"drone-ops/internal/events"

	"github.com/nats-io/nats.go"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
)

type Service struct {
	repo Repo
	nc   *nats.Conn
}

func NewService(db *mongo.Database, nc *nats.Conn) *Service {
	return &Service{
		repo: NewMongoRepo(db),
		nc:   nc,
	}
}

func (s *Service) Ensure(ctx context.Context) error {
	return s.repo.EnsureIndexes(ctx)
}

func (s *Service) StartConsumers(ctx context.Context) error {
	if s.nc == nil {
		return nil
	}

	// 1) Task overdue -> medium alert
	_, err := s.nc.Subscribe(events.SubjectInspectionTaskOverdue, func(m *nats.Msg) {
		var evt events.InspectionTaskOverdue
		if err := json.Unmarshal(m.Data, &evt); err != nil {
			log.Println("[alert] bad overdue event:", err)
			return
		}
		a := alert.Alert{
			SiteID:     evt.SiteID,
			Type:       "TASK_OVERDUE",
			Severity:   alert.SeverityMed,
			Status:     alert.StatusOpen,
			EntityType: "task",
			EntityID:   evt.TaskID,
			ZoneID:     evt.ZoneID,
			Message:    "Inspection task overdue",
			CreatedAt:  time.Now().UTC(),
		}
		_, _ = s.repo.Create(context.Background(), a)
	})
	if err != nil {
		return err
	}

	// 2) Mission failed -> high alert (listen wildcard mission.status.*)
	_, err = s.nc.Subscribe(events.SubjectMissionStatus+".*", func(m *nats.Msg) {
		var evt events.MissionStatusEvent
		if err := json.Unmarshal(m.Data, &evt); err != nil {
			log.Println("[alert] bad mission status event:", err)
			return
		}
		if strings.ToLower(strings.TrimSpace(evt.Status)) != "failed" {
			return
		}
		msg := strings.TrimSpace(evt.Message)
		if msg == "" {
			msg = "Mission failed"
		} else {
			msg = "Mission failed: " + msg
		}
		a := alert.Alert{
			SiteID:     evt.SiteID,
			Type:       "MISSION_FAILED",
			Severity:   alert.SeverityHigh,
			Status:     alert.StatusOpen,
			EntityType: "mission",
			EntityID:   strings.TrimSpace(evt.MissionID),
			Message:    msg,
			CreatedAt:  time.Now().UTC(),
		}
		_, _ = s.repo.Create(context.Background(), a)
	})
	if err != nil {
		return err
	}

	// 3) Generic alert raised (from telemetry/geofence etc.)
	_, err = s.nc.Subscribe(events.SubjectAlertRaised, func(m *nats.Msg) {
		var evt events.AlertRaised
		if err := json.Unmarshal(m.Data, &evt); err != nil {
			log.Println("[alert] bad alert.raised event:", err)
			return
		}
		sev := mapSeverity(evt.Severity)
		a := alert.Alert{
			SiteID:     strings.TrimSpace(evt.SiteID),
			Type:       strings.TrimSpace(evt.Type),
			Severity:   sev,
			Status:     alert.StatusOpen,
			EntityType: strings.TrimSpace(evt.EntityType),
			EntityID:   strings.TrimSpace(evt.EntityID),
			ZoneID:     strings.TrimSpace(evt.ZoneID),
			Message:    strings.TrimSpace(evt.Message),
			CreatedAt:  time.Now().UTC(),
		}
		_, _ = s.repo.Create(context.Background(), a)
	})
	return err
}

func mapSeverity(s string) alert.Severity {
	switch strings.ToLower(strings.TrimSpace(s)) {
	case "high":
		return alert.SeverityHigh
	case "medium", "med":
		return alert.SeverityMed
	case "low":
		return alert.SeverityLow
	default:
		return alert.SeverityMed
	}
}

func (s *Service) List(ctx context.Context, siteID, status string, limit int) ([]alert.Alert, error) {
	return s.repo.List(ctx, siteID, status, limit)
}

func (s *Service) Ack(ctx context.Context, idHex, ackBy string) (*alert.Alert, error) {
	oid, err := primitive.ObjectIDFromHex(idHex)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(ackBy) == "" {
		ackBy = "operator"
	}
	return s.repo.Ack(ctx, oid, ackBy)
}
