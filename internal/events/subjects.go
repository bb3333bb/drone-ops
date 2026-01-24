package events

const (
	SubjectInspectionTaskCreated = "inspection.task.created"
	SubjectInspectionTaskOverdue = "inspection.task.overdue"

	SubjectMissionCmdDispatch = "mission.cmd.dispatch"
	SubjectMissionStatus      = "mission.status" // mission.status.<mission_id>

	SubjectAlertRaised = "alert.raised" // ✅ ADD

)
