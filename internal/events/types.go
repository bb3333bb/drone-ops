package events

import "time"

type InspectionTaskCreated struct {
	TaskID string    `json:"task_id"`
	SiteID string    `json:"site_id"`
	ZoneID string    `json:"zone_id"`
	RuleID string    `json:"rule_id"`
	DueAt  time.Time `json:"due_at"`
	Window string    `json:"window"` // MORNING/AFTERNOON/SHIFT_START/CUSTOM
}

type MissionDispatchCmd struct {
	MissionID string   `json:"mission_id"`
	SiteID    string   `json:"site_id"`
	TaskIDs   []string `json:"task_ids"`
	AssetID   string   `json:"asset_id,omitempty"`
}

type MissionStatusEvent struct {
	MissionID string `json:"mission_id"`
	SiteID    string `json:"site_id"`
	Status    string `json:"status"`
	Message   string `json:"message,omitempty"`
}

type InspectionTaskOverdue struct {
	TaskID string    `json:"task_id"`
	SiteID string    `json:"site_id"`
	ZoneID string    `json:"zone_id"`
	RuleID string    `json:"rule_id"`
	DueAt  time.Time `json:"due_at"`
}
