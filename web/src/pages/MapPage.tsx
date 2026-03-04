import { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import MapToolbar from '../components/MapToolbar';
import SidePanel from '../components/SidePanel';
import TopBar from '../components/TopBar';
import { CreateZoneModal, CreateHubModal, EditHubModal, FlightPathInfo } from '../components/Modals';
import { MonitorZoneModal } from '../components/MonitorZoneModal';
import { CreateMissionModal } from '../components/CreateMissionModal';
import { MissionReportModal } from '../components/MissionReportModal';
import { StreamModal } from '../components/StreamModal';
import useMapTools from '../hooks/useMapTools';
import { apiGet, apiPost, apiPut } from '../api/http';
import { ASSET_API, PLANNING_API, TELEMETRY_API, MISSION_API, SITE_ID } from '../api/clients';
import type { Zone, Mission, Flight, Hub, Alert, ListResp, MissionReport, MonitorSchedule } from '../api/types';
import type { ScanPathResult } from '../utils/scanPathGenerator';

/* ── Tile styles ── */
const STYLE_DARK: maplibregl.StyleSpecification = {
    version: 8, name: 'Dark', sources: {
        carto: { type: 'raster', tiles: ['https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', 'https://b.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'], tileSize: 256, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> &copy; <a href="https://carto.com/">CARTO</a>' },
    }, layers: [{ id: 'carto', type: 'raster', source: 'carto' }],
};
const STYLE_SAT: maplibregl.StyleSpecification = {
    version: 8, name: 'Satellite', sources: {
        esri: { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, attribution: '&copy; Esri' },
    }, layers: [{ id: 'esri', type: 'raster', source: 'esri' }],
};

/* ── Zone colors ── */
const KIND_COLOR: Record<string, string> = {
    monitoring: '#3b82f6', critical: '#ef4444', no_fly: '#f59e0b', corridor: '#7c3aed',
};

/* ── BSON normalizer ── */
function normalizeBsonDoc(obj: any): any {
    if (!obj) return obj;
    if (Array.isArray(obj) && obj.length > 0 && obj[0] && typeof obj[0] === 'object' && 'Key' in obj[0] && 'Value' in obj[0]) {
        const result: Record<string, any> = {};
        for (const item of obj) result[item.Key] = normalizeBsonDoc(item.Value);
        return result;
    }
    if (Array.isArray(obj)) return obj.map(normalizeBsonDoc);
    if (typeof obj === 'object') {
        const result: Record<string, any> = {};
        for (const [k, v] of Object.entries(obj)) result[k] = normalizeBsonDoc(v);
        return result;
    }
    return obj;
}

/* ── Geometry helpers ── */
function normalizeGeometry(rawGeo: any): { type: string; coordinates: any } | null {
    if (!rawGeo) return null;
    const geo = normalizeBsonDoc(rawGeo);
    const t = (geo.type || '').toLowerCase();
    if ((t === 'polygon' || t === 'point' || t === 'linestring' || t === 'multipolygon') && geo.coordinates) {
        return geo;
    }
    // Fallback: try to figure out type from coordinates shape
    if (geo.coordinates && Array.isArray(geo.coordinates)) {
        const c = geo.coordinates;
        if (c.length > 0 && Array.isArray(c[0]) && Array.isArray(c[0][0])) {
            return { type: 'Polygon', coordinates: c };
        }
        if (c.length > 0 && Array.isArray(c[0]) && typeof c[0][0] === 'number') {
            return { type: 'LineString', coordinates: c };
        }
        if (c.length === 2 && typeof c[0] === 'number') {
            return { type: 'Point', coordinates: c };
        }
    }
    return null;
}

function geoCentroid(rawGeo: any): [number, number] | null {
    const geo = normalizeGeometry(rawGeo);
    if (!geo) return null;
    const t = geo.type.toLowerCase();
    if (t === 'point') return geo.coordinates as [number, number];
    if (t === 'polygon' && geo.coordinates[0]) {
        const ring = geo.coordinates[0] as number[][];
        let lng = 0, lat = 0;
        ring.forEach(c => { lng += c[0]; lat += c[1]; });
        return [lng / ring.length, lat / ring.length];
    }
    if (t === 'linestring') {
        const coords = geo.coordinates as number[][];
        let lng = 0, lat = 0;
        coords.forEach(c => { lng += c[0]; lat += c[1]; });
        return [lng / coords.length, lat / coords.length];
    }
    return null;
}

function fmtDist(m: number): string {
    return m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${m.toFixed(1)} m`;
}

/* ── Hub coordinate extractor ── */
function getHubCoords(h: Hub): [number, number] | null {
    const loc = h.location;
    if (!loc) return null;
    try {
        // GeoJSON Point: { type: "Point", coordinates: [lng, lat] }
        if (typeof loc === 'object' && !Array.isArray(loc)) {
            const coords = (loc as any).coordinates;
            if (Array.isArray(coords) && coords.length >= 2) {
                const lng = Number(coords[0]);
                const lat = Number(coords[1]);
                if (!isNaN(lng) && !isNaN(lat)) return [lng, lat];
            }
        }
        // Direct array [lng, lat]
        if (Array.isArray(loc) && loc.length >= 2) {
            const lng = Number(loc[0]);
            const lat = Number(loc[1]);
            if (!isNaN(lng) && !isNaN(lat)) return [lng, lat];
        }
    } catch { /* */ }
    return null;
}

/* ── Saved flight path type ── */
interface SavedPath {
    id: string;
    points: [number, number][]; // [lng, lat][]
    createdAt: Date;
}

/* ── On-map info popup content ── */
function infoPopupHTML(data: { type: string; title: string; rows: { label: string; value: string; color?: string }[] }): string {
    const typeIcon: Record<string, string> = { mission: '🚀', zone: '⬡', asset: '📍', alert: '🔔' };
    const typeColor: Record<string, string> = { mission: '#00d4ff', zone: '#3b82f6', asset: '#7c3aed', alert: '#ef4444' };
    const icon = typeIcon[data.type] || '📋';
    const color = typeColor[data.type] || '#fff';
    const rows = data.rows.map(r =>
        `<div style="display:flex;justify-content:space-between;font-size:12px;padding:4px 0;border-bottom:1px solid rgba(255,255,255,0.06)">
            <span style="color:#94a3b8">${r.label}</span>
            <span style="color:${r.color || '#e2e8f0'};font-weight:500">${r.value}</span>
        </div>`
    ).join('');
    return `
        <div style="min-width:220px;max-width:300px;font-family:var(--font);color:#fff">
            <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px">
                <span>${icon}</span>
                <span style="font-weight:700;font-size:14px;color:${color}">${data.type.toUpperCase()}</span>
            </div>
            <div style="font-weight:600;font-size:15px;margin-bottom:10px">${data.title}</div>
            ${rows}
        </div>`;
}

/* ══════════════════════════════ */
/*       MAIN COMPONENT          */
/* ══════════════════════════════ */
export default function MapPage() {
    const mapContainerRef = useRef<HTMLDivElement>(null);
    const mapRef = useRef<maplibregl.Map | null>(null);
    const [mapReady, setMapReady] = useState(false);
    const [zones, setZones] = useState<Zone[]>([]);
    const [panelOpen, setPanelOpen] = useState(false);
    const [useSatellite, setUseSatellite] = useState(false);
    const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
    const [is3D, setIs3D] = useState(false);

    // Modals
    const [showZoneModal, setShowZoneModal] = useState(false);
    const [showHubModal, setShowHubModal] = useState(false);
    const [showEditHubModal, setShowEditHubModal] = useState(false);
    const [editingHub, setEditingHub] = useState<Hub | null>(null);
    const [showPathInfo, setShowPathInfo] = useState(false);
    const [showMonitorModal, setShowMonitorModal] = useState(false);
    const [monitorZone, setMonitorZone] = useState<Zone | null>(null);
    const [showCreateMissionModal, setShowCreateMissionModal] = useState(false);
    const [showReportModal, setShowReportModal] = useState(false);
    const [reportData, setReportData] = useState<MissionReport | null>(null);
    const [reportLoading, setReportLoading] = useState(false);
    const [showStreamModal, setShowStreamModal] = useState(false);
    const [streamTitle, setStreamTitle] = useState('');
    const [streamUrl, setStreamUrl] = useState('');
    const [refreshKey, setRefreshKey] = useState(0);
    const [droneAnimSpeed, setDroneAnimSpeed] = useState(1);
    const [droneAnimating, setDroneAnimating] = useState(false);
    const droneSpeedRef = useRef(1);

    // Zone context menu
    const [contextMenu, setContextMenu] = useState<{ x: number; y: number; zone: Zone } | null>(null);

    // Scan path preview
    const [scanPreview, setScanPreview] = useState<ScanPathResult | null>(null);
    const [scanPreviewVisible, setScanPreviewVisible] = useState(true);
    const startMarkerRef = useRef<maplibregl.Marker | null>(null);

    // Hub markers
    const hubMarkersRef = useRef<maplibregl.Marker[]>([]);

    // Selection
    const [selectedMission, setSelectedMission] = useState<Mission | null>(null);
    const [selectedZone, setSelectedZone] = useState<Zone | null>(null);
    const [selectedHub, setSelectedHub] = useState<Hub | null>(null);

    // Saved paths
    const [savedPaths, setSavedPaths] = useState<SavedPath[]>([]);
    const [selectedPathId, setSelectedPathId] = useState<string | null>(null);

    // Flight replay
    const [flight, setFlight] = useState<Flight | null>(null);
    const [replayIndex, setReplayIndex] = useState(0);
    const [isPlaying, setIsPlaying] = useState(false);
    const [speedMs, setSpeedMs] = useState(200);

    // Popup ref
    const popupRef = useRef<maplibregl.Popup | null>(null);

    // Map tools
    const tools = useMapTools(mapReady ? mapRef.current : null);

    /* ── Initialize map ── */
    useEffect(() => {
        if (!mapContainerRef.current || mapRef.current) return;

        const map = new maplibregl.Map({
            container: mapContainerRef.current,
            style: STYLE_DARK,
            center: [105.85, 21.03], // Hanoi default
            zoom: 12,
            pitch: 0,
            bearing: 0,
            doubleClickZoom: false,
        });
        map.addControl(new maplibregl.NavigationControl({ showCompass: true, showZoom: true, visualizePitch: true }), 'bottom-right');

        map.on('load', () => {
            mapRef.current = map;
            setMapReady(true);
        });

        return () => { map.remove(); mapRef.current = null; };
    }, []);

    /* ── Toggle satellite/dark ── */
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !mapReady) return;
        const style = useSatellite ? STYLE_SAT : STYLE_DARK;
        map.setStyle(style);

        map.once('style.load', () => {
            // Re-add zone layers and other dynamic sources after style change
            addZoneLayers(map, zones, selectedZone?.id || null);
            addFlightLayers(map);
            addSavedPathLayers(map);
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [useSatellite]);

    /* ── Toggle 2.5D ── */
    const toggle3D = useCallback(() => {
        const map = mapRef.current;
        if (!map) return;
        const newIs3D = !is3D;
        setIs3D(newIs3D);
        map.easeTo({
            pitch: newIs3D ? 60 : 0,
            bearing: newIs3D ? -17 : 0,
            duration: 1000,
        });
        // Update extrusion if available
        try {
            if (map.getLayer('zones-extrusion')) {
                map.setPaintProperty('zones-extrusion', 'fill-extrusion-height', newIs3D ? 100 : 0);
            }
        } catch { /* layer may not exist */ }
    }, [is3D]);

    /* ── Load zones ── */
    const loadZones = useCallback(async () => {
        try {
            const res = await apiGet<ListResp<Zone>>(`${ASSET_API}/zones?site_id=${SITE_ID}&limit=200`);
            const items = res.items || [];
            setZones(items);
        } catch { /* */ }
    }, []);
    useEffect(() => { loadZones(); }, [loadZones]);

    /* ── Add zone layers to map ── */
    const addZoneLayers = useCallback((map: maplibregl.Map, zoneList: Zone[], highlightId: string | null) => {
        // Build GeoJSON from zones
        const features: GeoJSON.Feature[] = [];
        for (const z of zoneList) {
            const geo = normalizeGeometry(z.geometry);
            if (!geo || geo.type.toLowerCase() === 'point') continue;
            const color = KIND_COLOR[z.kind] || '#3b82f6';
            const isHL = z.id === highlightId;
            features.push({
                type: 'Feature',
                properties: { id: z.id, name: z.name, kind: z.kind, color, isHL, priority: z.priority },
                geometry: geo as GeoJSON.Geometry,
            });
        }
        const fc: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features };

        // Zone point features
        const pointFeatures: GeoJSON.Feature[] = [];
        for (const z of zoneList) {
            const geo = normalizeGeometry(z.geometry);
            if (!geo || geo.type.toLowerCase() !== 'point') continue;
            pointFeatures.push({
                type: 'Feature',
                properties: { id: z.id, name: z.name, kind: z.kind, color: KIND_COLOR[z.kind] || '#3b82f6' },
                geometry: geo as GeoJSON.Geometry,
            });
        }

        // Remove old layers/sources
        const layerIds = ['zones-fill', 'zones-line', 'zones-extrusion', 'zones-labels', 'zones-points', 'zones-points-label'];
        for (const id of layerIds) { if (map.getLayer(id)) map.removeLayer(id); }
        if (map.getSource('zones')) map.removeSource('zones');
        if (map.getSource('zones-points-src')) map.removeSource('zones-points-src');

        // Add zone polygon source & layers
        map.addSource('zones', { type: 'geojson', data: fc });
        map.addLayer({
            id: 'zones-fill', type: 'fill', source: 'zones',
            paint: {
                'fill-color': ['get', 'color'],
                'fill-opacity': ['case', ['get', 'isHL'], 0.25, 0.1],
            },
        });
        map.addLayer({
            id: 'zones-line', type: 'line', source: 'zones',
            paint: {
                'line-color': ['case', ['get', 'isHL'], '#00d4ff', ['get', 'color']],
                'line-width': ['case', ['get', 'isHL'], 4, 2],
                'line-opacity': ['case', ['get', 'isHL'], 1, 0.7],
            },
        });
        // 3D extrusion layer
        map.addLayer({
            id: 'zones-extrusion', type: 'fill-extrusion', source: 'zones',
            paint: {
                'fill-extrusion-color': ['get', 'color'],
                'fill-extrusion-height': is3D ? ['*', ['get', 'priority'], 30] : 0,
                'fill-extrusion-base': 0,
                'fill-extrusion-opacity': 0.4,
            },
        });
        // Zone labels
        map.addLayer({
            id: 'zones-labels', type: 'symbol', source: 'zones',
            layout: {
                'text-field': ['get', 'name'],
                'text-size': 12,
                'text-anchor': 'center',
                'text-allow-overlap': true,
            },
            paint: { 'text-color': '#e2e8f0', 'text-halo-color': '#0a0f1e', 'text-halo-width': 2 },
        });

        // Zone points
        if (pointFeatures.length > 0) {
            map.addSource('zones-points-src', { type: 'geojson', data: { type: 'FeatureCollection', features: pointFeatures } });
            map.addLayer({
                id: 'zones-points', type: 'circle', source: 'zones-points-src',
                paint: { 'circle-radius': 8, 'circle-color': ['get', 'color'], 'circle-stroke-width': 2, 'circle-stroke-color': '#fff', 'circle-opacity': 0.7 },
            });
            map.addLayer({
                id: 'zones-points-label', type: 'symbol', source: 'zones-points-src',
                layout: { 'text-field': ['get', 'name'], 'text-size': 11, 'text-offset': [0, 1.5], 'text-anchor': 'top' },
                paint: { 'text-color': '#e2e8f0', 'text-halo-color': '#0a0f1e', 'text-halo-width': 2 },
            });
        }
    }, [is3D]);

    /* ── Add flight/track layers ── */
    const addFlightLayers = useCallback((map: maplibregl.Map) => {
        if (map.getSource('flight-planned')) return; // already exists
        map.addSource('flight-planned', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({
            id: 'flight-planned-line', type: 'line', source: 'flight-planned',
            paint: { 'line-color': '#10b981', 'line-width': 3, 'line-dasharray': [8, 6], 'line-opacity': 0.8 },
        });
        map.addSource('flight-track', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({
            id: 'flight-track-line', type: 'line', source: 'flight-track',
            paint: { 'line-color': '#00d4ff', 'line-width': 3, 'line-opacity': 0.9 },
        });
    }, []);

    /* ── Add saved paths layers ── */
    const addSavedPathLayers = useCallback((map: maplibregl.Map) => {
        if (map.getSource('saved-paths')) return;
        map.addSource('saved-paths', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({
            id: 'saved-paths-line', type: 'line', source: 'saved-paths',
            paint: { 'line-color': '#8b5cf6', 'line-width': 2, 'line-dasharray': [6, 4], 'line-opacity': 0.5 },
        });
    }, []);

    /* ── Update zone layers when zones/selection changes ── */
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !mapReady) return;
        // Wait for style to be loaded
        const updateLayers = () => {
            if (!map.isStyleLoaded()) return;
            addZoneLayers(map, zones, selectedZone?.id || null);
            addFlightLayers(map);
            addSavedPathLayers(map);
        };
        if (map.isStyleLoaded()) updateLayers();
        else map.once('style.load', updateLayers);
    }, [zones, selectedZone, mapReady, addZoneLayers, addFlightLayers, addSavedPathLayers]);

    /* ── Update saved paths on map ── */
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !mapReady) return;
        const src = map.getSource('saved-paths') as maplibregl.GeoJSONSource | undefined;
        if (!src) return;
        const features: GeoJSON.Feature[] = savedPaths.map(sp => ({
            type: 'Feature',
            properties: { id: sp.id, isActive: sp.id === selectedPathId },
            geometry: { type: 'LineString', coordinates: sp.points },
        }));
        src.setData({ type: 'FeatureCollection', features });
    }, [savedPaths, selectedPathId, mapReady]);

    /* ── Update flight layers ── */
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !mapReady) return;
        const plannedSrc = map.getSource('flight-planned') as maplibregl.GeoJSONSource | undefined;
        const trackSrc = map.getSource('flight-track') as maplibregl.GeoJSONSource | undefined;

        if (plannedSrc) {
            if (selectedMission?.planned_route?.coordinates?.length) {
                plannedSrc.setData({
                    type: 'Feature', properties: {},
                    geometry: { type: 'LineString', coordinates: selectedMission.planned_route.coordinates },
                });
            } else {
                plannedSrc.setData({ type: 'FeatureCollection', features: [] });
            }
        }
        if (trackSrc) {
            if (flight?.track?.coordinates?.length) {
                trackSrc.setData({
                    type: 'Feature', properties: {},
                    geometry: { type: 'LineString', coordinates: flight.track.coordinates },
                });
            } else {
                trackSrc.setData({ type: 'FeatureCollection', features: [] });
            }
        }
    }, [selectedMission, flight, mapReady]);

    /* ── Drone replay marker ── */
    const droneMarkerRef = useRef<maplibregl.Marker | null>(null);
    const droneAnimFrameRef = useRef<number | null>(null);
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !mapReady) return;
        if (flight?.track?.coordinates?.[replayIndex]) {
            const coord = flight.track.coordinates[replayIndex];
            if (!droneMarkerRef.current) {
                const el = document.createElement('div');
                el.innerHTML = `<div style="position:relative;width:28px;height:28px;display:flex;align-items:center;justify-content:center">
                    <div style="position:absolute;width:28px;height:28px;border-radius:50%;background:#00d4ff;opacity:0.3;animation:pulse-ring 1.5s infinite"></div>
                    <div style="width:14px;height:14px;border-radius:50%;background:#00d4ff;border:2px solid #fff;z-index:1"></div>
                </div>`;
                droneMarkerRef.current = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([coord[0], coord[1]]).addTo(map);
            } else {
                droneMarkerRef.current.setLngLat([coord[0], coord[1]]);
            }
        } else {
            droneMarkerRef.current?.remove();
            droneMarkerRef.current = null;
        }
    }, [flight, replayIndex, mapReady]);

    /* ── React to tool completion: open modals ── */
    useEffect(() => {
        if (tools.drawnPolygon && tools.drawnPolygon.length >= 3) setShowZoneModal(true);
    }, [tools.drawnPolygon]);
    useEffect(() => {
        if (tools.placedPoint) setShowHubModal(true);
    }, [tools.placedPoint]);
    useEffect(() => {
        if (tools.drawnPath && tools.drawnPath.length >= 2) setShowPathInfo(true);
    }, [tools.drawnPath]);

    /* ── Zone creation ── */
    const handleCreateZone = useCallback(async (data: { name: string; kind: string; priority: number; tags: string[]; schedule?: MonitorSchedule }) => {
        if (!tools.drawnPolygon) return;
        const coordinates = [
            [...tools.drawnPolygon, tools.drawnPolygon[0]], // close ring
        ];
        try {
            await apiPost(`${ASSET_API}/zones`, {
                site_id: SITE_ID, name: data.name, kind: data.kind, priority: data.priority, tags: data.tags,
                schedule: data.schedule,
                geometry: { type: 'Polygon', coordinates },
            });
            setToast({ msg: `Zone "${data.name}" created!`, type: 'success' });
            setShowZoneModal(false);
            tools.clearDrawing();
            tools.setActiveTool('select');
            await loadZones();
        } catch (e: any) {
            setToast({ msg: `Error: ${e.message}`, type: 'error' });
        }
    }, [tools, loadZones]);

    /* ── Hub creation ── */
    const handleCreateHub = useCallback(async (data: { name: string; type: string; serial: string; status: string }) => {
        if (!tools.placedPoint) return;
        try {
            await apiPost(`${ASSET_API}/assets`, {
                site_id: SITE_ID, name: data.name, type: data.type, serial: data.serial, status: data.status || 'active',
                location: { type: 'Point', coordinates: tools.placedPoint },
            });
            setToast({ msg: `Hub "${data.name}" created!`, type: 'success' });
            setShowHubModal(false);
            tools.clearDrawing();
            tools.setActiveTool('select');
        } catch (e: any) {
            setToast({ msg: `Error: ${e.message}`, type: 'error' });
        }
    }, [tools]);

    /* ── Create mission directly (zone + hub) ── */
    const handleCreateMission = useCallback(async (data: { zone_id: string; hub_id: string; scheduled_at?: string }) => {
        try {
            await apiPost(`${MISSION_API}/missions`, {
                site_id: SITE_ID,
                zone_id: data.zone_id,
                hub_id: data.hub_id,
                scheduled_at: data.scheduled_at,
            });
            setToast({ msg: 'Mission created!', type: 'success' });
            setShowCreateMissionModal(false);
            setRefreshKey(k => k + 1);
        } catch (e: any) {
            setToast({ msg: `Error: ${e.message}`, type: 'error' });
        }
    }, []);

    /* ── View mission report ── */
    const handleViewReport = useCallback(async (missionId: string) => {
        setReportLoading(true);
        setReportData(null);
        setShowReportModal(true);
        try {
            const report = await apiGet<MissionReport>(`${MISSION_API}/missions/${missionId}/report`);
            setReportData(report);
        } catch {
            setReportData(null);
        }
        setReportLoading(false);
    }, []);

    /* ── View live stream ── */
    const handleViewStream = useCallback(async (m: Mission) => {
        if (!m.hub_id) {
            setToast({ msg: 'Error: No hub assigned to this mission', type: 'error' });
            return;
        }
        try {
            // Fetch hub details to get the stream URL
            const hub = await apiGet<Hub>(`${ASSET_API}/assets/${m.hub_id}`);
            setStreamTitle(hub.name);
            setStreamUrl(hub.stream_url || '');
            setShowStreamModal(true);
        } catch (e: any) {
            setToast({ msg: `Error fetching stream: ${e.message}`, type: 'error' });
        }
    }, []);

    const handleEditHub = useCallback((h: Hub) => {
        setEditingHub(h);
        setShowEditHubModal(true);
    }, []);

    /* ── Render hub markers on map ── */
    const loadHubMarkers = useCallback(async () => {
        const map = mapRef.current;
        if (!map || !mapReady) return;

        try {
            const res = await apiGet<ListResp<Hub>>(`${ASSET_API}/assets/health?site_id=${SITE_ID}&limit=100`);
            const hubs = res.items || [];
            console.log('[drone-ops] hub markers: got', hubs.length, 'hubs');

            // Clear old markers
            hubMarkersRef.current.forEach(m => m.remove());
            hubMarkersRef.current = [];

            for (const h of hubs) {
                const loc = getHubCoords(h);
                console.log('[drone-ops] hub', h.name, 'location:', h.location, '→ coords:', loc);
                if (!loc) continue;

                const el = document.createElement('div');
                el.style.cssText = `
                    width: 36px; height: 36px; display: flex; align-items: center; justify-content: center;
                    background: ${h.status === 'active' ? 'rgba(16,185,129,0.95)' : h.status === 'repair' ? 'rgba(245,158,11,0.95)' : 'rgba(148,163,184,0.95)'};
                    border-radius: 50%; border: 3px solid #fff; font-size: 18px; cursor: pointer;
                    box-shadow: 0 2px 12px rgba(0,0,0,0.5);
                `;
                el.textContent = '🏠';
                el.title = `${h.name} (${h.status === 'active' ? 'Ready' : h.status === 'repair' ? 'Maintenance' : 'Offline'})`;

                const marker = new maplibregl.Marker({ element: el })
                    .setLngLat(loc)
                    .setPopup(new maplibregl.Popup({ offset: 20 }).setHTML(
                        `<div style="font-family:var(--font);color:#fff;min-width:180px">
                            <div style="font-weight:700;font-size:14px;margin-bottom:4px">🏠 ${h.name}</div>
                            <div style="font-size:12px;color:#94a3b8">${h.type} · ${h.serial}</div>
                            <div style="font-size:12px;margin-top:4px;color:${h.status === 'active' ? '#10b981' : '#ef4444'}">
                                ${h.status === 'active' ? '🟢 Ready' : h.status === 'repair' ? '🟡 Maintenance' : '🔴 Offline'}
                            </div>
                        </div>`
                    ))
                    .addTo(map);
                hubMarkersRef.current.push(marker);
            }
            console.log('[drone-ops] placed', hubMarkersRef.current.length, 'hub markers on map');
        } catch (e) {
            console.error('[drone-ops] hub markers error:', e);
        }
    }, [mapReady]);

    const handleUpdateHub = useCallback(async (id: string, data: any) => {
        try {
            await apiPut(`${ASSET_API}/assets/${id}`, data);
            setToast({ msg: 'Hub updated!', type: 'success' });
            setShowEditHubModal(false);
            setEditingHub(null);
            setRefreshKey(k => k + 1);
            loadHubMarkers(); // Refresh markers on map
        } catch (e: any) {
            setToast({ msg: `Error: ${e.message}`, type: 'error' });
        }
    }, [loadHubMarkers]);

    useEffect(() => {
        loadHubMarkers();
    }, [loadHubMarkers]);

    /* ── Drone flight animation ── */

    const animateDroneAlongRoute = useCallback((m: Mission) => {
        const map = mapRef.current;
        if (!map || !m.planned_route?.coordinates?.length) {
            console.log('[drone-ops] animateDrone: no route data', m.planned_route);
            return;
        }

        const coords = m.planned_route.coordinates;
        console.log('[drone-ops] animateDrone: starting with', coords.length, 'waypoints');

        // Show planned flight path on map (dashed line)
        const plannedSrc = map.getSource('flight-planned') as maplibregl.GeoJSONSource | undefined;
        if (plannedSrc) {
            plannedSrc.setData({
                type: 'Feature', properties: {},
                geometry: { type: 'LineString', coordinates: coords },
            });
        }

        // Add a "trail" source for the travelled path (solid bright line)
        if (!map.getSource('drone-trail')) {
            map.addSource('drone-trail', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
            map.addLayer({
                id: 'drone-trail-line', type: 'line', source: 'drone-trail',
                paint: { 'line-color': '#00d4ff', 'line-width': 3, 'line-opacity': 0.9 },
            });
        }

        // Fit bounds with padding
        const bounds = coords.reduce((b, c) => b.extend(c as [number, number]),
            new maplibregl.LngLatBounds(coords[0] as [number, number], coords[0] as [number, number]));
        map.fitBounds(bounds, { padding: 100, maxZoom: 17 });

        // Remove old drone marker & animation
        droneMarkerRef.current?.remove();
        droneMarkerRef.current = null;
        if (droneAnimFrameRef.current) {
            cancelAnimationFrame(droneAnimFrameRef.current);
            droneAnimFrameRef.current = null;
        }
        // Clear old trail
        const oldTrail = map.getSource('drone-trail') as maplibregl.GeoJSONSource | undefined;
        if (oldTrail) oldTrail.setData({ type: 'FeatureCollection', features: [] });

        // Create large drone marker with glow
        const el = document.createElement('div');
        el.innerHTML = `
            <div style="position:relative;width:52px;height:52px;display:flex;align-items:center;justify-content:center">
                <div style="position:absolute;width:52px;height:52px;border-radius:50%;background:rgba(0,212,255,0.15);border:2px solid rgba(0,212,255,0.4);animation:pulse-ring 1.5s infinite"></div>
                <div style="font-size:32px;z-index:1;filter:drop-shadow(0 2px 6px rgba(0,0,0,0.6))">🛩️</div>
            </div>
        `;
        el.style.cssText = 'transition: none;';

        const droneMarker = new maplibregl.Marker({ element: el, anchor: 'center' })
            .setLngLat(coords[0] as [number, number])
            .addTo(map);
        droneMarkerRef.current = droneMarker;

        // Calculate segment distances
        const segDists: number[] = [];
        let totalDist = 0;
        for (let i = 1; i < coords.length; i++) {
            const dx = coords[i][0] - coords[i - 1][0];
            const dy = coords[i][1] - coords[i - 1][1];
            const d = Math.sqrt(dx * dx + dy * dy);
            segDists.push(d);
            totalDist += d;
        }

        // Animation: base 180 seconds at 1x (4x slower than before)
        const baseDuration = 180000;
        const trailCoords: number[][] = [coords[0]];
        let lastFrameTime = performance.now();
        let virtualElapsed = 0; // accumulates real_delta * speed

        setDroneAnimating(true);

        const animate = (now: number) => {
            const dt = now - lastFrameTime;
            lastFrameTime = now;
            virtualElapsed += dt * droneSpeedRef.current;

            const rawProgress = Math.min(1, virtualElapsed / baseDuration);
            const targetDist = rawProgress * totalDist;

            // Find current position along route
            let accum = 0;
            let currentLng = coords[0][0], currentLat = coords[0][1];
            for (let i = 0; i < segDists.length; i++) {
                if (accum + segDists[i] >= targetDist) {
                    const segProgress = segDists[i] > 0 ? (targetDist - accum) / segDists[i] : 0;
                    currentLng = coords[i][0] + (coords[i + 1][0] - coords[i][0]) * segProgress;
                    currentLat = coords[i][1] + (coords[i + 1][1] - coords[i][1]) * segProgress;

                    // Rotate drone icon to heading
                    const angle = Math.atan2(coords[i + 1][0] - coords[i][0], coords[i + 1][1] - coords[i][1]) * (180 / Math.PI);
                    const inner = el.firstElementChild as HTMLElement;
                    if (inner) inner.style.transform = `rotate(${angle}deg)`;
                    break;
                }
                accum += segDists[i];
            }

            droneMarker.setLngLat([currentLng, currentLat]);

            // Update trail line (throttle to every 3rd frame for performance)
            trailCoords.push([currentLng, currentLat]);
            if (trailCoords.length % 3 === 0 || rawProgress >= 1) {
                const trailSrc = map.getSource('drone-trail') as maplibregl.GeoJSONSource | undefined;
                if (trailSrc) {
                    trailSrc.setData({
                        type: 'Feature', properties: {},
                        geometry: { type: 'LineString', coordinates: [...trailCoords] },
                    });
                }
            }

            if (rawProgress < 1) {
                droneAnimFrameRef.current = requestAnimationFrame(animate);
            } else {
                // Animation complete — drone at last point
                droneMarker.setLngLat(coords[coords.length - 1] as [number, number]);
                console.log('[drone-ops] animation complete');
                setDroneAnimating(false);

                // Keep drone visible for 3 seconds, then cleanup
                setTimeout(() => {
                    droneMarker.remove();
                    droneMarkerRef.current = null;
                    // Clear trail
                    const src = map.getSource('drone-trail') as maplibregl.GeoJSONSource | undefined;
                    if (src) src.setData({ type: 'FeatureCollection', features: [] });
                    // Refresh missions to show completed status
                    setRefreshKey(k => k + 1);
                }, 3000);
            }
        };

        droneAnimFrameRef.current = requestAnimationFrame(animate);
        setToast({ msg: '🛩️ Mission started! Drone is flying...', type: 'success' });
    }, []);

    /* ── Monitor zone → create rule + task + mission ── */
    const handleCreateMonitorMission = useCallback(async (data: {
        zone: Zone; hub: Hub; scanPath: ScanPathResult; altitude: number;
    }) => {
        try {
            // Step 1: Create a monitoring rule for this zone
            await apiPost(`${PLANNING_API}/rules`, {
                site_id: SITE_ID,
                zone_id: data.zone.id,
                frequency: 'daily',
                windows: ['MORNING'],
                tolerance_hr: 24,
            });

            // Step 2: Generate tasks from all rules (creates pending tasks)
            await apiPost(`${PLANNING_API}/tasks/generate?days=1`, {});

            // Step 3: Find the pending task for our zone
            const tasksResp = await apiGet<{ items: { id: string; zone_id: string; status: string }[] }>(
                `${PLANNING_API}/tasks?site_id=${SITE_ID}&status=pending&limit=100`
            );
            const task = tasksResp.items?.find(t => t.zone_id === data.zone.id);
            if (!task) {
                setToast({ msg: 'Error: Could not generate task for zone', type: 'error' });
                return;
            }

            // Step 4: Create mission from the task
            await apiPost(`${MISSION_API}/missions/from-tasks`, {
                site_id: SITE_ID,
                task_ids: [task.id],
                asset_id: data.hub.id,
                scheduled_at: new Date().toISOString(),
            });

            setToast({ msg: `Mission created: ${data.zone.name} → ${data.hub.name}`, type: 'success' });
            setShowMonitorModal(false);
            setMonitorZone(null);
            setScanPreview(data.scanPath);
        } catch (e: any) {
            setToast({ msg: `Error: ${e.message}`, type: 'error' });
        }
    }, []);

    /* ── Save drawn flight path ── */
    const handleSavePath = useCallback(() => {
        if (!tools.drawnPath || tools.drawnPath.length < 2) return;
        const newPath: SavedPath = {
            id: `path-${Date.now()}`,
            points: [...tools.drawnPath],
            createdAt: new Date(),
        };
        setSavedPaths(prev => [...prev, newPath]);
        setSelectedPathId(newPath.id);
        setToast({ msg: `Flight path saved (${tools.drawnPath.length} waypoints)`, type: 'success' });
        setShowPathInfo(false);
        tools.clearDrawing();
        tools.setActiveTool('select');
    }, [tools]);

    const handleCopyPath = useCallback(() => {
        if (!tools.drawnPath) return;
        const text = tools.drawnPath.map((p, i) => `WP${i + 1}: ${p[1].toFixed(6)}, ${p[0].toFixed(6)}`).join('\n');
        navigator.clipboard.writeText(text).then(() => {
            setToast({ msg: 'Coordinates copied to clipboard!', type: 'success' });
        });
    }, [tools.drawnPath]);

    /* ── Show on-map popup ── */
    const showPopup = useCallback((lngLat: [number, number], data: { type: string; title: string; rows: { label: string; value: string; color?: string }[] }) => {
        const map = mapRef.current;
        if (!map) return;
        popupRef.current?.remove();
        popupRef.current = new maplibregl.Popup({
            closeOnClick: false,
            maxWidth: '340px',
            className: 'info-popup',
        })
            .setLngLat(lngLat)
            .setHTML(infoPopupHTML(data))
            .addTo(map);
    }, []);

    const clearSelection = useCallback(() => {
        setSelectedMission(null);
        setSelectedZone(null);
        setSelectedHub(null);
        setSelectedPathId(null);
        setFlight(null);
        setContextMenu(null);
        popupRef.current?.remove();
        popupRef.current = null;
        // Restore all zones on map
        const map = mapRef.current;
        if (map && mapReady) addZoneLayers(map, zones, null);
        // Clear flight path
        const plannedSrc = map?.getSource('flight-planned') as maplibregl.GeoJSONSource | undefined;
        if (plannedSrc) plannedSrc.setData({ type: 'FeatureCollection', features: [] });
        // Remove hub marker
        (map as any)?.__hubMarker?.remove();
        // Remove drone animation
        droneMarkerRef.current?.remove();
        droneMarkerRef.current = null;
        if (droneAnimFrameRef.current) cancelAnimationFrame(droneAnimFrameRef.current);
    }, [zones, mapReady, addZoneLayers]);

    /* ── Sidebar selections ── */
    const handleMissionSelect = useCallback((m: Mission) => {
        setSelectedMission(m);
        setSelectedZone(null);
        setSelectedHub(null);
        setSelectedPathId(null);
        const map = mapRef.current;

        // Show flight path on map
        if (map && m.planned_route?.coordinates?.length) {
            const plannedSrc = map.getSource('flight-planned') as maplibregl.GeoJSONSource | undefined;
            if (plannedSrc) {
                plannedSrc.setData({
                    type: 'Feature', properties: {},
                    geometry: { type: 'LineString', coordinates: m.planned_route.coordinates },
                });
            }
            const coords = m.planned_route.coordinates;
            const bounds = coords.reduce((b, c) => b.extend(c as [number, number]), new maplibregl.LngLatBounds(coords[0] as [number, number], coords[0] as [number, number]));
            map.fitBounds(bounds, { padding: 80, maxZoom: 16 });

            // If mission is running, animate drone
            if (m.status === 'running') {
                animateDroneAlongRoute(m);
            }
        } else if (map) {
            // Clear flight planned line
            const plannedSrc = map.getSource('flight-planned') as maplibregl.GeoJSONSource | undefined;
            if (plannedSrc) plannedSrc.setData({ type: 'FeatureCollection', features: [] });
        }
    }, [animateDroneAlongRoute]);

    const handleZoneSelect = useCallback((z: Zone) => {
        setSelectedZone(z);
        setSelectedMission(null);
        setSelectedHub(null);
        setSelectedPathId(null);
        const map = mapRef.current;
        if (!map) return;

        // Show only this zone on map (isolate)
        addZoneLayers(map, [z], z.id);

        // Fit to zone
        const geo = normalizeGeometry(z.geometry);
        const centroid = geoCentroid(z.geometry);
        if (geo && geo.type.toLowerCase() === 'polygon' && geo.coordinates[0]) {
            const ring = geo.coordinates[0] as number[][];
            const bounds = ring.reduce((b, c) => b.extend(c as [number, number]), new maplibregl.LngLatBounds(ring[0] as [number, number], ring[0] as [number, number]));
            map.fitBounds(bounds, { padding: 100, maxZoom: 18 });
        } else if (centroid) {
            map.flyTo({ center: centroid, zoom: 16, duration: 800 });
        }
    }, [addZoneLayers]);

    const handleHubSelect = useCallback((h: Hub) => {
        setSelectedHub(h);
        setSelectedMission(null);
        setSelectedZone(null);
        setSelectedPathId(null);
        const map = mapRef.current;
        if (!map) return;

        // Show all zones again when leaving zone-only view
        addZoneLayers(map, zones, null);

        // Remove previous hub marker
        (map as any).__hubMarker?.remove();

        const loc = getHubCoords(h);
        console.log('[drone-ops] handleHubSelect', h.name, 'location:', JSON.stringify(h.location), '→ coords:', loc);

        if (loc) {
            // Create a prominent square marker at hub location
            const el = document.createElement('div');
            el.style.cssText = `
                width: 48px; height: 48px;
                background: rgba(16,185,129,0.15);
                border: 3px solid #10b981;
                border-radius: 8px;
                display: flex; align-items: center; justify-content: center;
                font-size: 24px;
                box-shadow: 0 0 20px rgba(16,185,129,0.5), 0 0 40px rgba(16,185,129,0.2);
                animation: pulse 2s infinite;
                cursor: pointer;
            `;
            el.innerHTML = `<span style="filter: drop-shadow(0 0 4px rgba(16,185,129,0.8))">🏠</span>`;

            const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
                .setLngLat(loc)
                .setPopup(new maplibregl.Popup({ offset: 30, closeOnClick: false }).setHTML(
                    `<div style="font-family:var(--font);color:#fff;min-width:200px;padding:4px">
                        <div style="font-weight:700;font-size:15px;margin-bottom:6px;color:#10b981">🏠 ${h.name}</div>
                        <div style="display:flex;justify-content:space-between;font-size:12px;padding:3px 0;border-bottom:1px solid rgba(255,255,255,0.08)">
                            <span style="color:#94a3b8">Type</span><span>${h.type}</span>
                        </div>
                        <div style="display:flex;justify-content:space-between;font-size:12px;padding:3px 0;border-bottom:1px solid rgba(255,255,255,0.08)">
                            <span style="color:#94a3b8">Serial</span><span>${h.serial}</span>
                        </div>
                        <div style="display:flex;justify-content:space-between;font-size:12px;padding:3px 0;border-bottom:1px solid rgba(255,255,255,0.08)">
                            <span style="color:#94a3b8">Status</span>
                            <span style="color:${h.status === 'active' ? '#10b981' : '#ef4444'};font-weight:600">
                                ${h.status === 'active' ? '🟢 Ready' : h.status === 'repair' ? '🟡 Maintenance' : '🔴 Offline'}
                            </span>
                        </div>
                        <div style="display:flex;justify-content:space-between;font-size:12px;padding:3px 0">
                            <span style="color:#94a3b8">Location</span>
                            <span style="font-family:monospace;font-size:11px">${loc[1].toFixed(5)}, ${loc[0].toFixed(5)}</span>
                        </div>
                    </div>`
                ))
                .addTo(map);

            // Store ref for cleanup
            (map as any).__hubMarker = marker;

            // Open popup immediately
            marker.togglePopup();

            // Fly to hub
            map.flyTo({ center: loc, zoom: 16, duration: 800 });
        } else {
            // Hub has no location — show popup at map center with warning
            showPopup([map.getCenter().lng, map.getCenter().lat], {
                type: 'asset',
                title: `🏠 ${h.name}`,
                rows: [
                    { label: 'Type', value: h.type },
                    { label: 'Status', value: h.status === 'active' ? 'Ready' : 'Offline', color: h.status === 'active' ? '#10b981' : '#94a3b8' },
                    { label: 'Serial', value: h.serial },
                    { label: '⚠️', value: 'No location set', color: '#f59e0b' },
                ],
            });
        }
    }, [zones, addZoneLayers, showPopup]);

    const handleAlertSelect = useCallback((a: Alert) => {
        const popupData = {
            type: 'alert',
            title: a.message,
            rows: [
                { label: 'Severity', value: a.severity, color: a.severity === 'critical' ? '#ef4444' : a.severity === 'warning' ? '#f59e0b' : '#00d4ff' },
                { label: 'Status', value: a.status, color: a.status === 'open' ? '#ef4444' : '#94a3b8' },
                { label: 'Created', value: new Date(a.created_at).toLocaleString() },
                ...(a.entity_type ? [{ label: 'Entity', value: `${a.entity_type}: ${a.entity_id?.substring(0, 8) || ''}` }] : []),
            ],
        };
        const map = mapRef.current;
        if (map) {
            const c = map.getCenter();
            showPopup([c.lng, c.lat], popupData);
        }
    }, [showPopup]);

    /* ── Click/right-click zones on map ── */
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !mapReady) return;
        const onClick = (e: maplibregl.MapMouseEvent) => {
            if (tools.activeTool !== 'select') return;
            const features = map.queryRenderedFeatures(e.point, { layers: ['zones-fill'] });
            if (features.length > 0) {
                const zone = zones.find(z => z.id === features[0].properties?.id);
                if (zone) handleZoneSelect(zone);
            }
        };
        const onRightClick = (e: maplibregl.MapMouseEvent) => {
            const features = map.queryRenderedFeatures(e.point, { layers: ['zones-fill'] });
            if (features.length > 0) {
                e.preventDefault();
                const zone = zones.find(z => z.id === features[0].properties?.id);
                if (zone) {
                    setContextMenu({ x: e.point.x, y: e.point.y, zone });
                }
            }
        };
        const hideMenu = () => setContextMenu(null);
        const onEnter = () => { if (tools.activeTool === 'select') map.getCanvas().style.cursor = 'pointer'; };
        const onLeave = () => { if (tools.activeTool === 'select') map.getCanvas().style.cursor = ''; };
        map.on('click', 'zones-fill', onClick);
        map.on('contextmenu', 'zones-fill', onRightClick);
        map.on('click', hideMenu);
        map.on('mouseenter', 'zones-fill', onEnter);
        map.on('mouseleave', 'zones-fill', onLeave);
        return () => {
            map.off('click', 'zones-fill', onClick);
            map.off('contextmenu', 'zones-fill', onRightClick);
            map.off('click', hideMenu);
            map.off('mouseenter', 'zones-fill', onEnter);
            map.off('mouseleave', 'zones-fill', onLeave);
        };
    }, [mapReady, zones, tools.activeTool, handleZoneSelect, clearSelection]);

    /* ── Scan path preview layer + start marker + arrows ── */
    useEffect(() => {
        const map = mapRef.current;
        if (!map || !mapReady) return;

        const cleanup = () => {
            if (map.getLayer('scan-preview-arrows')) map.removeLayer('scan-preview-arrows');
            if (map.getLayer('scan-preview-line')) map.removeLayer('scan-preview-line');
            if (map.getSource('scan-preview')) map.removeSource('scan-preview');
            startMarkerRef.current?.remove();
            startMarkerRef.current = null;
        };

        const addPreview = () => {
            if (!map.isStyleLoaded()) return;
            cleanup();

            if (!scanPreview || scanPreview.path.length < 2 || !scanPreviewVisible) return;

            // Filter out invalid coordinates (ensure they are [lng, lat] arrays)
            const validPath = scanPreview.path.filter(
                (pt): pt is [number, number] => Array.isArray(pt) && pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1])
            );
            if (validPath.length < 2) return;

            // Build a FeatureCollection with individual line segments for arrow placement
            const lineFeature: GeoJSON.Feature = {
                type: 'Feature', properties: {},
                geometry: { type: 'LineString', coordinates: validPath },
            };

            map.addSource('scan-preview', { type: 'geojson', data: lineFeature });

            // 1) Flight path line (solid, thin)
            map.addLayer({
                id: 'scan-preview-line', type: 'line', source: 'scan-preview',
                paint: {
                    'line-color': '#f59e0b',
                    'line-width': 1.5,
                    'line-opacity': 0.85,
                },
            });

            // 2) Direction arrows along the line
            // Create a small arrow image if not already loaded
            if (!map.hasImage('flight-arrow')) {
                const size = 16;
                const canvas = document.createElement('canvas');
                canvas.width = size; canvas.height = size;
                const ctx = canvas.getContext('2d')!;
                ctx.fillStyle = '#f59e0b';
                ctx.beginPath();
                ctx.moveTo(size * 0.2, size * 0.15);
                ctx.lineTo(size * 0.85, size * 0.5);
                ctx.lineTo(size * 0.2, size * 0.85);
                ctx.lineTo(size * 0.35, size * 0.5);
                ctx.closePath();
                ctx.fill();
                const imageData = ctx.getImageData(0, 0, size, size);
                map.addImage('flight-arrow', { width: size, height: size, data: new Uint8Array(imageData.data.buffer) }, { pixelRatio: 2 });
            }

            map.addLayer({
                id: 'scan-preview-arrows', type: 'symbol', source: 'scan-preview',
                layout: {
                    'symbol-placement': 'line',
                    'symbol-spacing': 80,
                    'icon-image': 'flight-arrow',
                    'icon-size': 0.7,
                    'icon-allow-overlap': true,
                    'icon-rotation-alignment': 'map',
                },
            });

            // 3) Start marker (green dot with "START" label)
            const startEl = document.createElement('div');
            startEl.innerHTML = `
                <div style="display:flex;align-items:center;gap:4px;pointer-events:none;">
                    <div style="width:10px;height:10px;border-radius:50%;background:#10b981;border:2px solid #fff;box-shadow:0 0 6px rgba(16,185,129,0.6);"></div>
                    <span style="font-size:10px;font-weight:700;color:#10b981;text-shadow:0 1px 3px rgba(0,0,0,0.8);letter-spacing:0.5px;">START</span>
                </div>
            `;
            startMarkerRef.current = new maplibregl.Marker({ element: startEl, anchor: 'left' })
                .setLngLat(validPath[0] as [number, number])
                .addTo(map);

            // Fit to scan path bounds
            const bounds = validPath.reduce(
                (b, c) => b.extend(c as [number, number]),
                new maplibregl.LngLatBounds(validPath[0] as [number, number], validPath[0] as [number, number]),
            );
            map.fitBounds(bounds, { padding: 60, maxZoom: 18 });
        };

        if (map.isStyleLoaded()) addPreview();
        else map.once('style.load', addPreview);

        return cleanup;
    }, [scanPreview, scanPreviewVisible, mapReady]);

    /* ── Load flight when mission selected ── */
    useEffect(() => {
        if (!selectedMission?.flight_id) { setFlight(null); return; }
        apiGet<Flight[]>(`${TELEMETRY_API}/flights?site_id=${SITE_ID}&ids=${selectedMission.flight_id}`)
            .then(res => {
                const f = res.find(f => f.id === selectedMission.flight_id || f.mission_id === selectedMission.id);
                setFlight(f || null); setReplayIndex(0); setIsPlaying(false);
            })
            .catch(() => setFlight(null));
    }, [selectedMission]);

    /* ── Replay timer ── */
    useEffect(() => {
        if (!isPlaying || !flight?.track?.coordinates) return;
        const timer = setInterval(() => {
            setReplayIndex(prev => {
                const max = flight.track.coordinates.length - 1;
                if (prev >= max) { setIsPlaying(false); return max; }
                return prev + 1;
            });
        }, speedMs);
        return () => clearInterval(timer);
    }, [isPlaying, flight, speedMs]);

    /* ── Derived data ── */
    const drawnPathDistance = useMemo(() => {
        if (!tools.drawnPath || tools.drawnPath.length < 2) return '';
        let d = 0;
        for (let i = 1; i < tools.drawnPath.length; i++) {
            const [lng1, lat1] = tools.drawnPath[i - 1];
            const [lng2, lat2] = tools.drawnPath[i];
            const R = 6371000;
            const toRad = Math.PI / 180;
            const dLat = (lat2 - lat1) * toRad;
            const dLng = (lng2 - lng1) * toRad;
            const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLng / 2) ** 2;
            d += R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        }
        return fmtDist(d);
    }, [tools.drawnPath]);

    const handleFitBounds = useCallback(() => {
        const map = mapRef.current;
        if (!map || zones.length === 0) return;
        const bounds = new maplibregl.LngLatBounds();
        let hasPoints = false;
        zones.forEach(z => {
            const c = geoCentroid(z.geometry);
            if (c) { bounds.extend(c); hasPoints = true; }
        });
        if (hasPoints && !bounds.isEmpty()) map.fitBounds(bounds, { padding: 60, maxZoom: 15 });
    }, [zones]);

    /* ── Toast auto-dismiss ── */
    useEffect(() => {
        if (!toast) return;
        const t = setTimeout(() => setToast(null), 4000);
        return () => clearTimeout(t);
    }, [toast]);

    /* ── RENDER ── */
    return (
        <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', width: '100vw', background: 'var(--bg-primary)' }}>
            <TopBar onTogglePanel={() => setPanelOpen(p => !p)} panelOpen={panelOpen} />

            <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
                {/* Map container */}
                <div ref={mapContainerRef} style={{ position: 'absolute', inset: 0, zIndex: 0 }} />

                {/* ── Left Toolbar ── */}
                <MapToolbar
                    activeTool={tools.activeTool}
                    onToolChange={t => tools.setActiveTool(t)}
                    onFitBounds={handleFitBounds}
                    onLayerToggle={() => setUseSatellite(s => !s)}
                    isDrawing={tools.isDrawing}
                    pointCount={tools.pointCount}
                    onUndo={tools.undo}
                    onClearDrawing={tools.clearDrawing}
                    onFinishDrawing={tools.finishDrawing}
                    is3D={is3D}
                    onToggle3D={toggle3D}
                />

                {/* ── Side Panel ── */}
                <SidePanel
                    open={panelOpen}
                    onClose={() => setPanelOpen(false)}
                    onMissionSelect={handleMissionSelect}
                    onZoneSelect={handleZoneSelect}
                    onHubSelect={handleHubSelect}
                    onAlertSelect={handleAlertSelect}
                    onCreateMission={() => setShowCreateMissionModal(true)}
                    onViewReport={handleViewReport}
                    onViewStream={handleViewStream}
                    onMissionStart={animateDroneAlongRoute}
                    onEditHub={handleEditHub}
                    selectedMissionId={selectedMission?.id}
                    selectedZoneId={selectedZone?.id}
                    selectedHubId={selectedHub?.id}
                    refreshKey={refreshKey}
                />

                {/* ── Zone Context Menu (right-click) ── */}
                {contextMenu && (
                    <div style={{
                        position: 'absolute', left: contextMenu.x, top: contextMenu.y - 40,
                        zIndex: 2000, minWidth: 180,
                        background: 'var(--bg-surface)', border: '1px solid var(--border)',
                        borderRadius: 'var(--radius-md)', boxShadow: 'var(--shadow-lg)',
                        overflow: 'hidden',
                    }}>
                        <div style={{ padding: '8px 14px', fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', borderBottom: '1px solid var(--border)' }}>
                            ⬡ {contextMenu.zone.name}
                        </div>
                        <button onClick={() => { setMonitorZone(contextMenu.zone); setShowMonitorModal(true); setContextMenu(null); }}
                            style={{ display: 'block', width: '100%', padding: '10px 14px', fontSize: 13, textAlign: 'left', background: 'transparent', border: 'none', color: 'var(--text-primary)', cursor: 'pointer' }}
                            onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.05)')}
                            onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                            📡 Monitor Zone
                        </button>
                        <button onClick={() => { handleZoneSelect(contextMenu.zone); setContextMenu(null); }}
                            style={{ display: 'block', width: '100%', padding: '10px 14px', fontSize: 13, textAlign: 'left', background: 'transparent', border: 'none', color: 'var(--text-primary)', cursor: 'pointer' }}
                            onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.05)')}
                            onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                            📊 View Details
                        </button>
                        <button onClick={() => setContextMenu(null)}
                            style={{ display: 'block', width: '100%', padding: '10px 14px', fontSize: 13, textAlign: 'left', background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                            onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.05)')}
                            onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                            ✕ Close
                        </button>
                    </div>
                )}

                {/* ── Saved Paths List ── */}
                {savedPaths.length > 0 && !tools.isDrawing && (
                    <div className="glass" style={{
                        position: 'absolute', bottom: 16,
                        right: panelOpen ? 'calc(var(--sidepanel-w) + 12px)' : 12,
                        zIndex: 1000, padding: '10px 14px', minWidth: 180, maxWidth: 260,
                        transition: 'right var(--duration-slow) var(--ease)',
                    }}>
                        <div style={{ fontWeight: 600, fontSize: 12, marginBottom: 8, color: 'var(--text-secondary)' }}>
                            ✈️ Saved Paths ({savedPaths.length})
                        </div>
                        {savedPaths.map((sp, idx) => {
                            let totalDist = 0;
                            for (let i = 1; i < sp.points.length; i++) {
                                const [lng1, lat1] = sp.points[i - 1];
                                const [lng2, lat2] = sp.points[i];
                                const R = 6371000;
                                const toRad = Math.PI / 180;
                                const dLat = (lat2 - lat1) * toRad;
                                const dLng = (lng2 - lng1) * toRad;
                                const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLng / 2) ** 2;
                                totalDist += R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
                            }
                            const isActive = sp.id === selectedPathId;
                            return (
                                <div
                                    key={sp.id}
                                    onClick={() => {
                                        setSelectedPathId(sp.id);
                                        const map = mapRef.current;
                                        if (map && sp.points.length > 0) {
                                            const bounds = sp.points.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(sp.points[0], sp.points[0]));
                                            map.fitBounds(bounds, { padding: 60, maxZoom: 16 });
                                        }
                                    }}
                                    style={{
                                        cursor: 'pointer', padding: '4px 0', fontSize: 11,
                                        color: isActive ? 'var(--accent)' : 'var(--text-muted)',
                                        borderLeft: isActive ? '2px solid var(--accent)' : '2px solid transparent',
                                        paddingLeft: 8, marginBottom: 2,
                                    }}
                                >
                                    Path {idx + 1} · {sp.points.length} WPs · {fmtDist(totalDist)}
                                </div>
                            );
                        })}
                    </div>
                )}

                {/* ── Replay Controls ── */}
                {flight && flight.track?.coordinates?.length > 0 && (
                    <div className="glass" style={{
                        position: 'absolute', bottom: 16, left: '50%', transform: 'translateX(-50%)',
                        zIndex: 1000, padding: '8px 16px', display: 'flex', alignItems: 'center', gap: 12,
                    }}>
                        <button className="btn-icon" onClick={() => setIsPlaying(p => !p)}>{isPlaying ? '⏸' : '▶'}</button>
                        <input type="range" min={0} max={flight.track.coordinates.length - 1} value={replayIndex}
                            onChange={e => { setReplayIndex(Number(e.target.value)); setIsPlaying(false); }}
                            style={{ width: 200 }} />
                        <span style={{ fontSize: 11, fontFamily: 'monospace', color: 'var(--text-secondary)' }}>
                            {replayIndex}/{flight.track.coordinates.length - 1}
                        </span>
                        <select value={speedMs} onChange={e => setSpeedMs(Number(e.target.value))}
                            style={{ fontSize: 11, background: 'var(--bg-surface)', color: 'var(--text-primary)', border: '1px solid var(--border)', borderRadius: 4, padding: '2px 4px' }}>
                            <option value={500}>0.5×</option>
                            <option value={200}>1×</option>
                            <option value={100}>2×</option>
                            <option value={50}>4×</option>
                        </select>
                    </div>
                )}

                {/* ── Measurement display ── */}
                {tools.measurement && (
                    <div className="glass" style={{
                        position: 'absolute', bottom: 60, left: 12, zIndex: 1000,
                        padding: '10px 14px', minWidth: 200,
                    }}>
                        <div style={{ fontWeight: 600, fontSize: 12, marginBottom: 6, color: 'var(--text-secondary)' }}>📐 Measurement</div>
                        <div style={{ fontSize: 14, fontWeight: 700, color: '#f59e0b' }}>
                            {fmtDist(tools.measurement.totalDistance)}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                            {tools.measurement.segments.length} segment{tools.measurement.segments.length !== 1 ? 's' : ''}
                        </div>
                    </div>
                )}

                {/* ── Scan Preview Control ── */}
                {scanPreview && (
                    <div className="glass" style={{
                        position: 'absolute', bottom: 16, left: 60,
                        zIndex: 1000, padding: '6px 12px', display: 'flex', alignItems: 'center', gap: 10,
                        fontSize: 12, borderRadius: 'var(--radius-md)',
                    }}>
                        <span style={{ color: '#f59e0b', fontWeight: 600 }}>
                            ✈️ Flight Path {scanPreviewVisible ? '' : '(hidden)'}
                        </span>
                        <button
                            onClick={() => setScanPreviewVisible(v => !v)}
                            style={{
                                background: scanPreviewVisible ? 'rgba(245,158,11,0.15)' : 'rgba(148,163,184,0.15)',
                                border: `1px solid ${scanPreviewVisible ? 'rgba(245,158,11,0.3)' : 'rgba(148,163,184,0.3)'}`,
                                color: scanPreviewVisible ? '#f59e0b' : '#94a3b8',
                                borderRadius: 4, padding: '2px 8px', cursor: 'pointer', fontSize: 11,
                            }}
                        >{scanPreviewVisible ? '👁 Hide' : '👁 Show'}</button>
                        <button
                            onClick={() => {
                                setScanPreview(null);
                                setScanPreviewVisible(true);
                            }}
                            style={{
                                background: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.3)',
                                color: '#ef4444', borderRadius: 4, padding: '2px 8px', cursor: 'pointer', fontSize: 11,
                            }}
                        >✕ Remove</button>
                    </div>
                )}

                {/* ── Drone Animation Speed Control ── */}
                {droneAnimating && (
                    <div style={{
                        position: 'absolute', top: 12, right: panelOpen ? 'calc(var(--panel-w) + 16px)' : 16,
                        zIndex: 2000, display: 'flex', alignItems: 'center', gap: 4,
                        background: 'rgba(17,24,39,0.95)', borderRadius: 10, padding: '6px 10px',
                        border: '1px solid rgba(0,212,255,0.3)', backdropFilter: 'blur(12px)',
                        boxShadow: '0 4px 20px rgba(0,0,0,0.4)',
                    }}>
                        <span style={{ fontSize: 18, marginRight: 4 }}>🛩️</span>
                        <span style={{ fontSize: 11, color: '#94a3b8', marginRight: 6, fontWeight: 600 }}>Speed</span>
                        {[1, 2, 4, 8].map(s => (
                            <button
                                key={s}
                                onClick={() => { setDroneAnimSpeed(s); droneSpeedRef.current = s; }}
                                style={{
                                    padding: '4px 10px', borderRadius: 6, border: 'none', cursor: 'pointer',
                                    fontSize: 12, fontWeight: 700, transition: 'all 0.15s',
                                    background: droneAnimSpeed === s ? 'rgba(0,212,255,0.9)' : 'rgba(255,255,255,0.08)',
                                    color: droneAnimSpeed === s ? '#000' : '#fff',
                                    boxShadow: droneAnimSpeed === s ? '0 0 10px rgba(0,212,255,0.4)' : 'none',
                                }}
                            >
                                {s}x
                            </button>
                        ))}
                    </div>
                )}

                {/* ── Toast ── */}
                {toast && (
                    <div style={{
                        position: 'absolute', top: 12, left: '50%', transform: 'translateX(-50%)',
                        zIndex: 2000, padding: '10px 20px', borderRadius: 8,
                        background: toast.type === 'success' ? 'rgba(16,185,129,0.9)' : 'rgba(239,68,68,0.9)',
                        color: '#fff', fontSize: 13, fontWeight: 600, backdropFilter: 'blur(10px)',
                        animation: 'fadeInDown 0.3s ease',
                    }}>
                        {toast.msg}
                    </div>
                )}
            </div>

            {/* Modals */}
            <CreateZoneModal
                open={showZoneModal}
                onClose={() => { setShowZoneModal(false); tools.clearDrawing(); tools.setActiveTool('select'); }}
                onSubmit={handleCreateZone}
            />
            <CreateHubModal
                open={showHubModal}
                onClose={() => { setShowHubModal(false); tools.clearDrawing(); tools.setActiveTool('select'); }}
                onSubmit={handleCreateHub}
            />
            <EditHubModal
                open={showEditHubModal}
                onClose={() => { setShowEditHubModal(false); setEditingHub(null); }}
                hub={editingHub}
                onSubmit={handleUpdateHub}
            />
            <MonitorZoneModal
                open={showMonitorModal}
                onClose={() => { setShowMonitorModal(false); setMonitorZone(null); }}
                zone={monitorZone}
                hubLocation={tools.placedPoint}
                onCreateMission={handleCreateMonitorMission}
            />
            <FlightPathInfo
                open={showPathInfo}
                onClose={() => { setShowPathInfo(false); tools.clearDrawing(); tools.setActiveTool('select'); }}
                pointCount={tools.drawnPath?.length || 0}
                totalDistance={drawnPathDistance}
                onSave={handleSavePath}
                onCopy={handleCopyPath}
            />
            <CreateMissionModal
                open={showCreateMissionModal}
                onClose={() => setShowCreateMissionModal(false)}
                onSubmit={handleCreateMission}
            />
            <MissionReportModal
                open={showReportModal}
                onClose={() => { setShowReportModal(false); setReportData(null); }}
                report={reportData}
                loading={reportLoading}
            />
            <StreamModal
                open={showStreamModal}
                onClose={() => { setShowStreamModal(false); setStreamUrl(''); }}
                title={streamTitle}
                streamUrl={streamUrl}
            />
        </div>
    );
}
