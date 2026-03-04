package mission

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math"
	"sort"
	"strings"
	"time"

	"drone-ops/internal/domain/mission"
	"drone-ops/internal/events"

	"github.com/nats-io/nats.go"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
)

var (
	ErrConflictTasks = errors.New("some tasks already assigned or not pending")
)

const droneSpeedMps = 10.0 // 10 m/s

type Service struct {
	missions MissionRepo
	media    MediaRepo
	tasks    TaskAssignRepo
	zones    ZoneRepo
	assets   AssetRepo
	reports  ReportRepo
	flights  *mongo.Collection
	nc       *nats.Conn
}

func NewService(db *mongo.Database, nc *nats.Conn) *Service {
	return &Service{
		missions: NewMongoMissionRepo(db),
		media:    NewMongoMediaRepo(db),
		tasks:    NewMongoTaskAssignRepo(db),
		zones:    NewMongoZoneRepo(db),
		assets:   NewMongoAssetRepo(db),
		reports:  NewMongoReportRepo(db),
		flights:  db.Collection("flights"),
		nc:       nc,
	}
}

func (s *Service) Ensure(ctx context.Context) error {
	return s.missions.EnsureIndexes(ctx)
}

// ── Legacy: Create from tasks ──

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

	// Generate planned route (best effort)
	route, wps := s.generateRoute(ctx, in.TaskIDs, in.SiteID, in.AssetID)
	if route != nil {
		m.PlannedRoute = route
		m.Waypoints = wps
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

// ── New: Create mission directly (zone + hub) ──

type CreateMissionDirectInput struct {
	SiteID      string
	ZoneID      string
	HubID       string
	ScheduledAt *time.Time
}

func (s *Service) CreateMissionDirect(ctx context.Context, in CreateMissionDirectInput) (mission.Mission, error) {
	in.SiteID = strings.TrimSpace(in.SiteID)
	in.ZoneID = strings.TrimSpace(in.ZoneID)
	in.HubID = strings.TrimSpace(in.HubID)
	if in.SiteID == "" {
		return mission.Mission{}, errors.New("site_id is required")
	}
	if in.ZoneID == "" {
		return mission.Mission{}, errors.New("zone_id is required")
	}
	if in.HubID == "" {
		return mission.Mission{}, errors.New("hub_id is required")
	}

	// Fetch zone geometry
	zoneInfo, err := s.zones.GetFull(ctx, in.ZoneID)
	if err != nil {
		return mission.Mission{}, fmt.Errorf("zone not found: %w", err)
	}

	// Fetch hub location
	hubInfo, err := s.assets.GetAsset(ctx, in.HubID)
	if err != nil {
		return mission.Mission{}, fmt.Errorf("hub not found: %w", err)
	}

	hubLat, hubLng, ok := getCentroid(hubInfo.Location)
	if !ok {
		log.Printf("[mission] CreateMissionDirect: hub %s has no valid location, Location type=%T", in.HubID, hubInfo.Location)
		return mission.Mission{}, errors.New("hub has no valid location")
	}
	log.Printf("[mission] CreateMissionDirect: hub=%s at lat=%.6f lng=%.6f", in.HubID, hubLat, hubLng)

	// Build route: hub → zone scan path → hub
	log.Printf("[mission] CreateMissionDirect: zone geometry type=%T", zoneInfo.Geometry)
	route, wps, totalDist := s.buildFullRoute(zoneInfo.Geometry, hubLat, hubLng)
	if route == nil {
		log.Printf("[mission] WARNING: buildFullRoute returned nil route for zone=%s hub=%s", in.ZoneID, in.HubID)
	} else {
		log.Printf("[mission] CreateMissionDirect: route has %d coordinates, %.0fm total", len(route.Coordinates), totalDist)
	}

	now := time.Now().UTC()
	scheduled := now
	if in.ScheduledAt != nil {
		scheduled = in.ScheduledAt.UTC()
	}

	m := mission.Mission{
		SiteID:       in.SiteID,
		ZoneID:       in.ZoneID,
		HubID:        in.HubID,
		AssetID:      in.HubID,
		Status:       mission.StatusPlanned,
		ScheduledAt:  scheduled,
		CreatedAt:    now,
		UpdatedAt:    now,
		PlannedRoute: route,
		Waypoints:    wps,
	}

	oid, err := s.missions.Create(ctx, m)
	if err != nil {
		return mission.Mission{}, err
	}
	m.ID = oid

	return m, nil
}

// ── Start mission (simulated execution) ──

func (s *Service) StartMission(ctx context.Context, id primitive.ObjectID) (*mission.Mission, error) {
	m, err := s.missions.Get(ctx, id)
	if err != nil {
		return nil, err
	}
	if m.Status != mission.StatusPlanned {
		return nil, fmt.Errorf("mission status is %s, expected planned", m.Status)
	}

	// Calculate total distance from planned route
	totalDist := 0.0
	if m.PlannedRoute != nil && len(m.PlannedRoute.Coordinates) > 1 {
		for i := 1; i < len(m.PlannedRoute.Coordinates); i++ {
			totalDist += haversine(
				m.PlannedRoute.Coordinates[i-1][1], m.PlannedRoute.Coordinates[i-1][0],
				m.PlannedRoute.Coordinates[i][1], m.PlannedRoute.Coordinates[i][0],
			)
		}
	}

	flightTimeSec := totalDist / droneSpeedMps
	if flightTimeSec < 5 {
		flightTimeSec = 5
	}

	// Update status to running
	startedAt := time.Now().UTC()
	if err := s.missions.UpdateFull(ctx, id, bson.M{
		"status":            mission.StatusRunning,
		"actual_started_at": startedAt,
	}); err != nil {
		return nil, err
	}
	m.Status = mission.StatusRunning
	m.ActualStartedAt = &startedAt

	// Launch simulated execution in background
	if m.PlannedRoute == nil || len(m.PlannedRoute.Coordinates) < 2 {
		return m, nil // no route to simulate, just return running status
	}
	go s.simulateExecution(m.ID, m.PlannedRoute, totalDist, flightTimeSec, startedAt, m.ZoneID, m.HubID)

	return m, nil
}

// simulateExecution runs in a goroutine; simulates drone flight and creates report
func (s *Service) simulateExecution(
	missionID primitive.ObjectID,
	route *mission.GeoJSONLineString,
	totalDist, flightTimeSec float64,
	startedAt time.Time,
	zoneID, hubID string,
) {
	ctx := context.Background()
	// Cap real-time wait for demo (max 30s real time, minimum 3s)
	if route == nil || len(route.Coordinates) < 2 {
		log.Printf("[mission] simulateExecution: no route for %s, skipping", missionID.Hex())
		return
	}
	realWait := flightTimeSec
	if realWait > 30 {
		realWait = 30
	}
	if realWait < 3 {
		realWait = 3
	}

	time.Sleep(time.Duration(realWait) * time.Second)

	endedAt := time.Now().UTC()
	simulatedEnd := startedAt.Add(time.Duration(flightTimeSec) * time.Second)

	// Build events timeline
	evts := []mission.ReportEvent{
		{Type: "takeoff", Message: "Drone took off from hub", Timestamp: startedAt},
	}

	// Enter zone (roughly after 15% of flight)
	enterTime := startedAt.Add(time.Duration(flightTimeSec*0.15) * time.Second)
	evts = append(evts, mission.ReportEvent{
		Type: "enter_zone", Message: "Entered monitoring zone",
		Timestamp: enterTime, Location: route.Coordinates[1],
	})

	// Photo events along the scan path
	numPhotos := len(route.Coordinates) / 4
	if numPhotos < 2 {
		numPhotos = 2
	}
	if numPhotos > 8 {
		numPhotos = 8
	}
	for i := 0; i < numPhotos; i++ {
		frac := 0.2 + (0.6 * float64(i) / float64(numPhotos))
		idx := int(frac * float64(len(route.Coordinates)-1))
		if idx >= len(route.Coordinates) {
			idx = len(route.Coordinates) - 1
		}
		photoTime := startedAt.Add(time.Duration(flightTimeSec*frac) * time.Second)
		evts = append(evts, mission.ReportEvent{
			Type: "photo", Message: fmt.Sprintf("Photo captured at waypoint %d", i+1),
			Timestamp: photoTime, Location: route.Coordinates[idx],
		})
	}

	// Exit zone
	exitTime := startedAt.Add(time.Duration(flightTimeSec*0.85) * time.Second)
	evts = append(evts, mission.ReportEvent{
		Type: "exit_zone", Message: "Exited monitoring zone",
		Timestamp: exitTime, Location: route.Coordinates[len(route.Coordinates)-2],
	})

	evts = append(evts, mission.ReportEvent{
		Type: "land", Message: "Drone landed at hub",
		Timestamp: simulatedEnd,
	})

	// Build simulated images
	images := []mission.ReportImage{}
	numImgs := 4
	if len(route.Coordinates) < 4 {
		numImgs = len(route.Coordinates)
	}
	for i := 0; i < numImgs; i++ {
		frac := 0.2 + (0.6 * float64(i) / float64(numImgs))
		idx := int(frac * float64(len(route.Coordinates)-1))
		if idx >= len(route.Coordinates) {
			idx = len(route.Coordinates) - 1
		}
		images = append(images, mission.ReportImage{
			URL:       fmt.Sprintf("https://picsum.photos/seed/drone%d/640/480", i+1),
			Label:     fmt.Sprintf("Monitoring photo %d", i+1),
			Location:  route.Coordinates[idx],
			Timestamp: startedAt.Add(time.Duration(flightTimeSec*frac) * time.Second),
		})
	}

	// Create report
	report := &mission.MissionReport{
		MissionID:        missionID.Hex(),
		StartTime:        startedAt,
		EndTime:          simulatedEnd,
		ExecutionTimeSec: flightTimeSec,
		DistanceMeters:   totalDist,
		Images:           images,
		Events:           evts,
		Status:           "success",
		CreatedAt:        endedAt,
	}
	if err := s.reports.Save(ctx, report); err != nil {
		log.Printf("[mission] failed to save report for %s: %v", missionID.Hex(), err)
	}

	// Update mission to completed
	summary := mission.ExecutionSummary{
		DurationSeconds: int(flightTimeSec),
		PointsCount:     len(route.Coordinates),
		DistanceMeters:  totalDist,
	}
	if err := s.missions.SetExecutionSummary(ctx, missionID, simulatedEnd, summary); err != nil {
		log.Printf("[mission] failed to set summary for %s: %v", missionID.Hex(), err)
	}
	if _, err := s.missions.UpdateStatus(ctx, missionID, mission.StatusCompleted); err != nil {
		log.Printf("[mission] failed to complete %s: %v", missionID.Hex(), err)
	}

	log.Printf("[mission] completed %s: dist=%.0fm time=%.0fs", missionID.Hex(), totalDist, flightTimeSec)
}

// ── Get report ──

func (s *Service) GetReport(ctx context.Context, missionID string) (*mission.MissionReport, error) {
	return s.reports.GetByMissionID(ctx, missionID)
}

// ── Delete mission ──

func (s *Service) DeleteMission(ctx context.Context, id primitive.ObjectID) error {
	return s.missions.Delete(ctx, id)
}

func (s *Service) deleteMissionBestEffort(ctx context.Context, id primitive.ObjectID) error {
	return s.missions.Delete(ctx, id)
}

func (s *Service) publish(subject string, v any) error {
	if s.nc == nil {
		return nil
	}
	data, _ := json.Marshal(v)
	return s.nc.Publish(subject, data)
}

func (s *Service) ListMissions(ctx context.Context, siteID, status string, from, to *time.Time, limit int) ([]mission.Mission, error) {
	return s.missions.List(ctx, siteID, status, from, to, limit)
}

func (s *Service) GetMission(ctx context.Context, id primitive.ObjectID) (*mission.Mission, error) {
	return s.missions.Get(ctx, id)
}

func (s *Service) UpdateMissionStatus(ctx context.Context, id primitive.ObjectID, status mission.Status) (*mission.Mission, error) {
	return s.missions.UpdateStatus(ctx, id, status)
}

func (s *Service) RegenerateRoute(ctx context.Context, id primitive.ObjectID) (*mission.Mission, error) {
	m, err := s.missions.Get(ctx, id)
	if err != nil {
		return nil, err
	}

	// Fetch zone geometry
	zoneInfo, err := s.zones.GetFull(ctx, m.ZoneID)
	if err != nil {
		return nil, fmt.Errorf("zone not found: %w", err)
	}

	// Fetch hub location
	hubInfo, err := s.assets.GetAsset(ctx, m.HubID)
	if err != nil {
		return nil, fmt.Errorf("hub not found: %w", err)
	}

	hubLat, hubLng, ok := getCentroid(hubInfo.Location)
	if !ok {
		return nil, errors.New("hub has no valid location")
	}

	route, wps, _ := s.buildFullRoute(zoneInfo.Geometry, hubLat, hubLng)
	if route != nil {
		if err := s.missions.UpdateRoute(ctx, m.ID, route, wps); err != nil {
			return nil, err
		}
		m.PlannedRoute = route
		m.Waypoints = wps
	}
	return m, nil
}

// ── Build full route: hub → lawnmower scan of zone → hub ──
// Uses a boustrophedon (zigzag) scan pattern with configurable swath width.

const defaultSwathM = 20.0 // 20 meter swath width (10m each side of drone)
const earthRadiusM = 6371000.0
const deg2rad = math.Pi / 180.0
const rad2deg = 180.0 / math.Pi

// metersPerDegLat returns meters per degree of latitude (roughly constant)
func metersPerDegLat() float64 {
	return earthRadiusM * deg2rad
}

// metersPerDegLng returns meters per degree of longitude at a given latitude
func metersPerDegLng(latDeg float64) float64 {
	return earthRadiusM * math.Cos(latDeg*deg2rad) * deg2rad
}

// scanLineIntersections finds lng values where a horizontal line at given lat
// intersects the polygon edges. Returns sorted lng values.
func scanLineIntersections(lat float64, polygon [][]float64) []float64 {
	var intersections []float64
	n := len(polygon)
	for i := 0; i < n; i++ {
		j := (i + 1) % n
		lat1, lng1 := polygon[i][1], polygon[i][0]
		lat2, lng2 := polygon[j][1], polygon[j][0]

		if (lat1 <= lat && lat2 > lat) || (lat2 <= lat && lat1 > lat) {
			t := (lat - lat1) / (lat2 - lat1)
			lng := lng1 + t*(lng2-lng1)
			intersections = append(intersections, lng)
		}
	}
	sort.Float64s(intersections)
	return intersections
}

func (s *Service) buildFullRoute(zoneGeom any, hubLat, hubLng float64) (*mission.GeoJSONLineString, []mission.Waypoint, float64) {
	// Get zone boundary points [lng, lat]
	boundary := extractBoundaryPoints(zoneGeom)
	if len(boundary) < 3 {
		// Fallback: just go to zone centroid and back
		cLat, cLng, ok := getCentroid(zoneGeom)
		if !ok {
			return nil, nil, 0
		}
		coords := [][]float64{{hubLng, hubLat}, {cLng, cLat}, {hubLng, hubLat}}
		route := &mission.GeoJSONLineString{Type: "LineString", Coordinates: coords}
		wps := []mission.Waypoint{
			{Lat: hubLat, Lng: hubLng, AltM: 60, Action: "takeoff"},
			{Lat: cLat, Lng: cLng, AltM: 60, Action: "waypoint"},
			{Lat: hubLat, Lng: hubLng, AltM: 60, Action: "land"},
		}
		dist := haversine(hubLat, hubLng, cLat, cLng) * 2
		return route, wps, dist
	}

	// Ensure polygon is closed
	first := boundary[0]
	last := boundary[len(boundary)-1]
	if first[0] != last[0] || first[1] != last[1] {
		boundary = append(boundary, first)
	}

	// Compute bounding box
	minLat, maxLat := math.Inf(1), math.Inf(-1)
	minLng, maxLng := math.Inf(1), math.Inf(-1)
	for _, p := range boundary {
		if p[1] < minLat {
			minLat = p[1]
		}
		if p[1] > maxLat {
			maxLat = p[1]
		}
		if p[0] < minLng {
			minLng = p[0]
		}
		if p[0] > maxLng {
			maxLng = p[0]
		}
	}

	// Calculate scan line spacing in degrees latitude
	spacingDeg := defaultSwathM / metersPerDegLat()

	// Generate lawnmower scan lines (horizontal, constant latitude)
	var scanPoints [][]float64 // [lng, lat] pairs
	leftToRight := true

	for lat := minLat + spacingDeg/2; lat < maxLat; lat += spacingDeg {
		inters := scanLineIntersections(lat, boundary)
		if len(inters) < 2 {
			continue
		}

		// Take outermost pair (first and last intersection)
		lngStart := inters[0]
		lngEnd := inters[len(inters)-1]

		if leftToRight {
			scanPoints = append(scanPoints, []float64{lngStart, lat}, []float64{lngEnd, lat})
		} else {
			scanPoints = append(scanPoints, []float64{lngEnd, lat}, []float64{lngStart, lat})
		}
		leftToRight = !leftToRight
	}

	if len(scanPoints) == 0 {
		// Zone too small for scan lines — fall back to centroid
		cLat, cLng, _ := getCentroid(zoneGeom)
		scanPoints = append(scanPoints, []float64{cLng, cLat})
	}

	// Build full path: hub → scan points → hub
	fullPath := make([][]float64, 0, len(scanPoints)+2)
	fullPath = append(fullPath, []float64{hubLng, hubLat}) // Takeoff from hub
	fullPath = append(fullPath, scanPoints...)             // Scan pattern
	fullPath = append(fullPath, []float64{hubLng, hubLat}) // Return to hub

	// Calculate total distance
	totalDist := 0.0
	for i := 1; i < len(fullPath); i++ {
		totalDist += haversine(fullPath[i-1][1], fullPath[i-1][0], fullPath[i][1], fullPath[i][0])
	}

	route := &mission.GeoJSONLineString{Type: "LineString", Coordinates: fullPath}

	wps := make([]mission.Waypoint, len(fullPath))
	for i, c := range fullPath {
		action := "scan"
		if i == 0 {
			action = "takeoff"
		} else if i == len(fullPath)-1 {
			action = "land"
		} else if i == 1 {
			action = "enter_zone"
		} else if i == len(fullPath)-2 {
			action = "exit_zone"
		}
		wps[i] = mission.Waypoint{Lat: c[1], Lng: c[0], AltM: 60, Action: action}
	}

	log.Printf("[mission] buildFullRoute: %d scan points, %.0fm total distance, %.1f° swath spacing",
		len(scanPoints), totalDist, spacingDeg)

	return route, wps, totalDist
}

// toMap converts any BSON document type to primitive.M
// MongoDB decodes embedded docs as primitive.D (ordered), not primitive.M
func toMap(v any) (primitive.M, bool) {
	if v == nil {
		return nil, false
	}
	switch x := v.(type) {
	case primitive.M:
		return x, true
	case *primitive.M:
		if x == nil {
			return nil, false
		}
		return *x, true
	case map[string]any:
		return primitive.M(x), true
	case *map[string]any:
		if x == nil {
			return nil, false
		}
		return primitive.M(*x), true
	case primitive.D:
		result := primitive.M{}
		for _, elem := range x {
			result[elem.Key] = elem.Value
		}
		return result, true
	case *primitive.D:
		if x == nil {
			return nil, false
		}
		result := primitive.M{}
		for _, elem := range *x {
			result[elem.Key] = elem.Value
		}
		return result, true
	default:
		return nil, false
	}
}

// extractBoundaryPoints extracts [lng,lat] pairs from a GeoJSON polygon
func extractBoundaryPoints(geom any) [][]float64 {
	m, ok := toMap(geom)
	if !ok {
		return nil
	}

	typ, _ := m["type"].(string)
	coords := m["coordinates"]

	if strings.EqualFold(typ, "Polygon") {
		rings, ok := to3DFloatArray(coords)
		if ok && len(rings) > 0 && len(rings[0]) > 0 {
			return rings[0]
		}
	}
	if strings.EqualFold(typ, "LineString") {
		pts, ok := to2DFloatArray(coords)
		if ok {
			return pts
		}
	}
	return nil
}

// ── Legacy route generation (from tasks) ──

func (s *Service) generateRoute(ctx context.Context, taskIDs []string, siteID, assetID string) (*mission.GeoJSONLineString, []mission.Waypoint) {
	taskInfos, err := s.tasks.GetTasks(ctx, taskIDs)
	if err != nil || len(taskInfos) == 0 {
		return nil, nil
	}

	zoneIDs := make([]string, 0, len(taskInfos))
	for _, t := range taskInfos {
		if t.ZoneID != "" {
			zoneIDs = append(zoneIDs, t.ZoneID)
		}
	}
	if len(zoneIDs) == 0 {
		return nil, nil
	}

	geoms, err := s.zones.GetGeometries(ctx, zoneIDs)
	if err != nil {
		return nil, nil
	}

	var points []struct {
		Lat, Lng float64
		ZoneID   string
	}
	for _, zid := range zoneIDs {
		g, ok := geoms[zid]
		if !ok {
			continue
		}
		lat, lng, ok := getCentroid(g)
		if ok {
			points = append(points, struct {
				Lat, Lng float64
				ZoneID   string
			}{lat, lng, zid})
		}
	}

	if len(points) == 0 {
		return nil, nil
	}

	startLat, startLng := points[0].Lat, points[0].Lng

	stations, err := s.assets.ListStations(ctx, siteID)
	if err == nil && len(stations) > 0 {
		bestDist := 1e9
		for _, st := range stations {
			slat, slng, ok := getCentroid(st.Location)
			if ok {
				d := distSq(startLat, startLng, slat, slng)
				if d < bestDist {
					bestDist = d
					startLat, startLng = slat, slng
				}
			}
		}
	}

	ordered := make([][]float64, 0, len(points)+1)
	ordered = append(ordered, []float64{startLng, startLat})

	visited := make([]bool, len(points))
	currentLat, currentLng := startLat, startLng

	for len(ordered) < len(points)+1 {
		bestIdx := -1
		bestDist := 1e9

		for i, p := range points {
			if visited[i] {
				continue
			}
			d := distSq(currentLat, currentLng, p.Lat, p.Lng)
			if d < bestDist {
				bestDist = d
				bestIdx = i
			}
		}

		if bestIdx == -1 {
			break
		}

		p := points[bestIdx]
		if distSq(currentLat, currentLng, p.Lat, p.Lng) > 1e-9 {
			ordered = append(ordered, []float64{p.Lng, p.Lat})
		}

		visited[bestIdx] = true
		currentLat, currentLng = p.Lat, p.Lng
	}

	if len(ordered) < 2 {
		return nil, nil
	}

	route := &mission.GeoJSONLineString{
		Type:        "LineString",
		Coordinates: ordered,
	}

	wps := make([]mission.Waypoint, len(ordered))
	for i, c := range ordered {
		wps[i] = mission.Waypoint{
			Lng:    c[0],
			Lat:    c[1],
			AltM:   60.0,
			Action: "waypoint",
		}
		if i == 0 {
			wps[i].Action = "takeoff"
		}
	}

	return route, wps
}

// ── Helpers ──

func getCentroid(geom any) (lat, lng float64, ok bool) {
	m, ok := toMap(geom)
	if !ok {
		return 0, 0, false
	}

	typ, _ := m["type"].(string)
	coords := m["coordinates"]

	switch typ {
	case "Point":
		c, ok := toFloatArray(coords)
		if ok && len(c) >= 2 {
			return c[1], c[0], true
		}
	case "LineString":
		c, ok := to2DFloatArray(coords)
		if ok && len(c) > 0 {
			mid := len(c) / 2
			return c[mid][1], c[mid][0], true
		}
	case "Polygon":
		rings, ok := to3DFloatArray(coords)
		if ok && len(rings) > 0 && len(rings[0]) > 0 {
			var sumLat, sumLng float64
			count := 0.0
			for _, p := range rings[0] {
				sumLng += p[0]
				sumLat += p[1]
				count++
			}
			return sumLat / count, sumLng / count, true
		}
	}
	return 0, 0, false
}

func toFloatArray(v any) ([]float64, bool) {
	a, ok := v.(primitive.A)
	if !ok {
		a2, ok2 := v.([]any)
		if !ok2 {
			return nil, false
		}
		a = primitive.A(a2)
	}
	out := make([]float64, len(a))
	for i, x := range a {
		f, ok := toFloat(x)
		if !ok {
			return nil, false
		}
		out[i] = f
	}
	return out, true
}

func to2DFloatArray(v any) ([][]float64, bool) {
	a, ok := v.(primitive.A)
	if !ok {
		a2, ok2 := v.([]any)
		if !ok2 {
			return nil, false
		}
		a = primitive.A(a2)
	}
	out := make([][]float64, len(a))
	for i, x := range a {
		sub, ok := toFloatArray(x)
		if !ok {
			return nil, false
		}
		out[i] = sub
	}
	return out, true
}

func to3DFloatArray(v any) ([][][]float64, bool) {
	a, ok := v.(primitive.A)
	if !ok {
		a2, ok2 := v.([]any)
		if !ok2 {
			return nil, false
		}
		a = primitive.A(a2)
	}
	out := make([][][]float64, len(a))
	for i, x := range a {
		sub, ok := to2DFloatArray(x)
		if !ok {
			return nil, false
		}
		out[i] = sub
	}
	return out, true
}

func toFloat(v any) (float64, bool) {
	switch x := v.(type) {
	case float64:
		return x, true
	case int32:
		return float64(x), true
	case int64:
		return float64(x), true
	case int:
		return float64(x), true
	case float32:
		return float64(x), true
	}
	return 0, false
}

func distSq(lat1, lng1, lat2, lng2 float64) float64 {
	dLat := lat1 - lat2
	dLng := lng1 - lng2
	return dLat*dLat + dLng*dLng
}

// haversine returns distance in meters between two lat/lng points
func haversine(lat1, lng1, lat2, lng2 float64) float64 {
	const R = 6371000 // Earth radius in meters
	toRad := math.Pi / 180
	dLat := (lat2 - lat1) * toRad
	dLng := (lng2 - lng1) * toRad
	a := math.Sin(dLat/2)*math.Sin(dLat/2) +
		math.Cos(lat1*toRad)*math.Cos(lat2*toRad)*math.Sin(dLng/2)*math.Sin(dLng/2)
	return R * 2 * math.Atan2(math.Sqrt(a), math.Sqrt(1-a))
}

func (s *Service) AddMedia(ctx context.Context, missionID string, media mission.MissionMedia) error {
	m, err := s.missions.Get(ctx, stringToObjectID(missionID))
	if err != nil {
		return err
	}
	media.MissionID = m.ID.Hex() // ensure consistency
	return s.media.Save(ctx, &media)
}

func (s *Service) ListMedia(ctx context.Context, missionID string) ([]*mission.MissionMedia, error) {
	return s.media.List(ctx, missionID)
}

func stringToObjectID(id string) primitive.ObjectID {
	oid, _ := primitive.ObjectIDFromHex(id)
	return oid
}
