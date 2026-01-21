package planning

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"drone-ops/internal/domain/inspection"
	"drone-ops/internal/events"

	"github.com/nats-io/nats.go"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
)

type Service struct {
	rules RuleRepo
	tasks TaskRepo
	nc    *nats.Conn

	tz *time.Location
}

func NewService(db *mongo.Database, nc *nats.Conn, tzName string) (*Service, error) {
	loc, err := time.LoadLocation(tzName)
	if err != nil {
		return nil, err
	}
	return &Service{
		rules: NewMongoRuleRepo(db),
		tasks: NewMongoTaskRepo(db),
		nc:    nc,
		tz:    loc,
	}, nil
}

func (s *Service) Ensure(ctx context.Context) error {
	if err := s.rules.EnsureIndexes(ctx); err != nil {
		return err
	}
	return s.tasks.EnsureIndexes(ctx)
}

// ---------- RULES ----------

func (s *Service) CreateRule(ctx context.Context, r inspection.Rule) (inspection.Rule, error) {
	now := time.Now().UTC()
	r.SiteID = strings.TrimSpace(r.SiteID)
	r.ZoneID = strings.TrimSpace(r.ZoneID)

	if r.SiteID == "" {
		return inspection.Rule{}, errors.New("site_id is required")
	}
	if r.ZoneID == "" {
		return inspection.Rule{}, errors.New("zone_id is required")
	}
	if r.Frequency == "" {
		return inspection.Rule{}, errors.New("frequency is required (daily|3days|weekly)")
	}
	if len(r.Windows) == 0 {
		// default window
		r.Windows = []inspection.Window{inspection.WindowMorning}
	}
	if r.ToleranceHr < 0 {
		r.ToleranceHr = 0
	}
	r.Enabled = true

	r.CreatedAt = now
	r.UpdatedAt = now
	r.AnchorAt = now // MVP: anchor = created time unless user overrides later

	oid, err := s.rules.Create(ctx, r)
	if err != nil {
		return inspection.Rule{}, err
	}
	r.ID = oid
	return r, nil
}

func (s *Service) GetRule(ctx context.Context, id primitive.ObjectID) (*inspection.Rule, error) {
	return s.rules.Get(ctx, id)
}

func (s *Service) ListRules(ctx context.Context, siteID, zoneID string, enabled *bool, limit int) ([]inspection.Rule, error) {
	return s.rules.List(ctx, siteID, zoneID, enabled, limit)
}

func (s *Service) UpdateRule(ctx context.Context, id primitive.ObjectID, upd RuleUpdate) (*inspection.Rule, error) {
	return s.rules.Update(ctx, id, upd)
}

func (s *Service) DeleteRule(ctx context.Context, id primitive.ObjectID) error {
	return s.rules.Delete(ctx, id)
}

// ---------- TASKS ----------

func (s *Service) ListTasks(ctx context.Context, siteID string, status string, from, to *time.Time, limit int) ([]inspection.Task, error) {
	return s.tasks.List(ctx, siteID, status, from, to, limit)
}

// Generate tasks from "today" in service timezone for `horizonDays`.
// It avoids duplicates via unique index.
func (s *Service) GenerateTasks(ctx context.Context, now time.Time, horizonDays int) (created int, err error) {
	if horizonDays <= 0 || horizonDays > 90 {
		horizonDays = 7
	}

	// Publish overdue in recent window (MVP heuristic)
	since := now.Add(-5 * time.Minute).UTC()
	modified, _ := s.tasks.MarkOverdue(ctx, now.UTC())
	if modified > 0 {
		overdues, err := s.tasks.ListOverdueSince(ctx, since, 500)
		if err == nil {
			for _, t := range overdues {
				evt := events.InspectionTaskOverdue{
					TaskID: t.ID.Hex(),
					SiteID: t.SiteID,
					ZoneID: t.ZoneID,
					RuleID: t.RuleID,
					DueAt:  t.DueAt,
				}
				_ = s.publish(events.SubjectInspectionTaskOverdue, evt)
			}
		}
	}

	enabled := true
	rules, err := s.rules.List(ctx, "", "", &enabled, 500)
	if err != nil {
		return 0, err
	}

	// Work in local timezone to make "morning/afternoon" meaningful
	localNow := now.In(s.tz)
	startDay := time.Date(localNow.Year(), localNow.Month(), localNow.Day(), 0, 0, 0, 0, s.tz)

	for _, rule := range rules {
		anchor := rule.AnchorAt
		if anchor.IsZero() {
			anchor = rule.CreatedAt
		}
		anchorLocal := anchor.In(s.tz)
		anchorDay := time.Date(anchorLocal.Year(), anchorLocal.Month(), anchorLocal.Day(), 0, 0, 0, 0, s.tz)

		for d := 0; d < horizonDays; d++ {
			day := startDay.AddDate(0, 0, d)
			if !isDueOnDay(rule.Frequency, anchorDay, day) {
				continue
			}

			for _, w := range rule.Windows {
				dueLocal := dueTimeForWindow(day, w, s.tz)
				dueUTC := dueLocal.UTC()

				ruleID := rule.ID.Hex()

				exists, exErr := s.tasks.Exists(ctx, rule.SiteID, rule.ZoneID, ruleID, dueUTC, w)
				if exErr != nil {
					return created, exErr
				}
				if exists {
					continue
				}

				task := inspection.Task{
					SiteID:    rule.SiteID,
					ZoneID:    rule.ZoneID,
					RuleID:    ruleID,
					DueAt:     dueUTC,
					Window:    w,
					Status:    inspection.TaskPending,
					CreatedAt: time.Now().UTC(),
				}

				oid, cErr := s.tasks.Create(ctx, task)
				if cErr != nil {
					// if duplicate due to race, ignore; unique index will throw
					// but safest: just continue on duplicate key
					if mongo.IsDuplicateKeyError(cErr) {
						continue
					}
					return created, cErr
				}
				created++

				// publish event
				evt := events.InspectionTaskCreated{
					TaskID: oid.Hex(),
					SiteID: task.SiteID,
					ZoneID: task.ZoneID,
					RuleID: task.RuleID,
					DueAt:  task.DueAt,
					Window: string(task.Window),
				}
				_ = s.publish(events.SubjectInspectionTaskCreated, evt)
			}
		}
	}

	return created, nil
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

// ---------- scheduling helpers ----------

func isDueOnDay(freq inspection.Frequency, anchorDay, day time.Time) bool {
	switch freq {
	case inspection.FreqDaily:
		return true
	case inspection.Freq3Days:
		diff := int(day.Sub(anchorDay).Hours() / 24)
		if diff < 0 {
			// before anchor: treat as not due (MVP)
			return false
		}
		return diff%3 == 0
	case inspection.FreqWeekly:
		// same weekday as anchor
		return day.Weekday() == anchorDay.Weekday()
	default:
		// unknown: skip
		return false
	}
}

func dueTimeForWindow(day time.Time, w inspection.Window, tz *time.Location) time.Time {
	// MVP default times (you can tweak later)
	switch w {
	case inspection.WindowShiftStart:
		return time.Date(day.Year(), day.Month(), day.Day(), 8, 0, 0, 0, tz)
	case inspection.WindowMorning:
		return time.Date(day.Year(), day.Month(), day.Day(), 9, 0, 0, 0, tz)
	case inspection.WindowAfternoon:
		return time.Date(day.Year(), day.Month(), day.Day(), 14, 0, 0, 0, tz)
	default:
		return time.Date(day.Year(), day.Month(), day.Day(), 9, 0, 0, 0, tz)
	}
}
