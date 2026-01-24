package mission

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"drone-ops/internal/domain/mission"
	"drone-ops/internal/events"

	"github.com/nats-io/nats.go"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
)

var (
	ErrConflictTasks = errors.New("some tasks already assigned or not pending")
)

type Service struct {
	missions MissionRepo
	tasks    TaskAssignRepo
	flights  *mongo.Collection
	nc       *nats.Conn
}

func NewService(db *mongo.Database, nc *nats.Conn) *Service {
	return &Service{
		missions: NewMongoMissionRepo(db),
		tasks:    NewMongoTaskAssignRepo(db),
		flights:  db.Collection("flights"),
		nc:       nc,
	}
}

func (s *Service) Ensure(ctx context.Context) error {
	return s.missions.EnsureIndexes(ctx)
}

type CreateFromTasksInput struct {
	SiteID      string
	TaskIDs     []string
	AssetID     string
	ScheduledAt *time.Time
}

func (s *Service) CreateMissionFromTasks(ctx context.Context, in CreateFromTasksInput) (mission.Mission, error) {
	in.SiteID = strings.TrimSpace(in.SiteID)
	in.AssetID = strings.TrimSpace(in.AssetID)
	if in.SiteID == "" {
		return mission.Mission{}, errors.New("site_id is required")
	}
	if len(in.TaskIDs) == 0 {
		return mission.Mission{}, errors.New("task_ids is required")
	}

	taskOIDs := make([]primitive.ObjectID, 0, len(in.TaskIDs))
	for _, id := range in.TaskIDs {
		oid, err := primitive.ObjectIDFromHex(id)
		if err != nil {
			return mission.Mission{}, errors.New("invalid task id: " + id)
		}
		taskOIDs = append(taskOIDs, oid)
	}

	now := time.Now().UTC()
	scheduled := now
	if in.ScheduledAt != nil {
		scheduled = in.ScheduledAt.UTC()
	}

	m := mission.Mission{
		SiteID:      in.SiteID,
		TaskIDs:     in.TaskIDs,
		AssetID:     in.AssetID,
		Status:      mission.StatusPlanned,
		ScheduledAt: scheduled,
		CreatedAt:   now,
		UpdatedAt:   now,
	}

	oid, err := s.missions.Create(ctx, m)
	if err != nil {
		return mission.Mission{}, err
	}
	m.ID = oid

	// Assign tasks -> mission (atomic UpdateMany)
	modified, err := s.tasks.AssignTasks(ctx, taskOIDs, oid.Hex())
	if err != nil {
		return mission.Mission{}, err
	}
	if int(modified) != len(taskOIDs) {
		// Conflict: rollback mission doc to keep DB clean (MVP best-effort)
		// If rollback fails, you can leave it and mark as failed later.
		_ = s.deleteMissionBestEffort(ctx, oid)
		return mission.Mission{}, ErrConflictTasks
	}

	// Publish dispatch command
	cmd := events.MissionDispatchCmd{
		MissionID: oid.Hex(),
		SiteID:    m.SiteID,
		TaskIDs:   m.TaskIDs,
		AssetID:   m.AssetID,
	}
	_ = s.publish(events.SubjectMissionCmdDispatch, cmd)

	return m, nil
}

func (s *Service) publish(subject string, v any) error {
	if s.nc == nil {
		return nil
	}
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return s.nc.Publish(subject, b)
}

func (s *Service) GetMission(ctx context.Context, id primitive.ObjectID) (*mission.Mission, error) {
	return s.missions.Get(ctx, id)
}

func (s *Service) ListMissions(ctx context.Context, siteID, status string, from, to *time.Time, limit int) ([]mission.Mission, error) {
	return s.missions.List(ctx, siteID, status, from, to, limit)
}

func (s *Service) UpdateMissionStatus(ctx context.Context, id primitive.ObjectID, status mission.Status) (*mission.Mission, error) {
	return s.missions.UpdateStatus(ctx, id, status)
}

func (s *Service) deleteMissionBestEffort(ctx context.Context, id primitive.ObjectID) error {
	return s.missions.Delete(ctx, id)
}
