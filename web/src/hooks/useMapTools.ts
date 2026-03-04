import { useEffect, useRef, useCallback, useState } from 'react';
import maplibregl from 'maplibre-gl';

export type ToolMode = 'select' | 'pan' | 'draw-zone' | 'draw-path' | 'place-asset' | 'measure';

interface MeasureResult {
    totalDistance: number;
    segments: { from: [number, number]; to: [number, number]; distance: number; bearing: number }[];
    area?: number;
}

export interface UseMapToolsReturn {
    activeTool: ToolMode;
    setActiveTool: (tool: ToolMode) => void;
    drawnPolygon: [number, number][] | null;  // [lng, lat][]
    drawnPath: [number, number][] | null;
    placedPoint: [number, number] | null;
    measurement: MeasureResult | null;
    isDrawing: boolean;
    pointCount: number;
    clearDrawing: () => void;
    undo: () => void;
    finishDrawing: () => void;
}

/* ── geo math ── */
function haversineDist(a: [number, number], b: [number, number]): number {
    const toRad = Math.PI / 180;
    const dLat = (b[1] - a[1]) * toRad;
    const dLng = (b[0] - a[0]) * toRad;
    const lat1 = a[1] * toRad;
    const lat2 = b[1] * toRad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
    return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function bearingDeg(a: [number, number], b: [number, number]): number {
    const toRad = Math.PI / 180;
    const dLng = (b[0] - a[0]) * toRad;
    const lat1 = a[1] * toRad;
    const lat2 = b[1] * toRad;
    const y = Math.sin(dLng) * Math.cos(lat2);
    const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

function fmtDist(m: number): string {
    return m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${m.toFixed(1)} m`;
}

/* ── Build GeoJSON helpers ── */
function pointsToLineGeoJSON(pts: [number, number][]): GeoJSON.Feature {
    return { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts } };
}
function pointsToPolygonGeoJSON(pts: [number, number][]): GeoJSON.Feature {
    const ring = [...pts, pts[0]]; // close ring
    return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } };
}
function pointsToPointsGeoJSON(pts: [number, number][]): GeoJSON.FeatureCollection {
    return {
        type: 'FeatureCollection',
        features: pts.map((p, i) => ({
            type: 'Feature' as const,
            properties: { index: i },
            geometry: { type: 'Point' as const, coordinates: p },
        })),
    };
}

const DRAW_SOURCE = 'draw-source';
const DRAW_LINE_LAYER = 'draw-line';
const DRAW_FILL_LAYER = 'draw-fill';
const DRAW_POINTS_SOURCE = 'draw-points';
const DRAW_POINTS_LAYER = 'draw-points-layer';
const DRAW_CLOSE_LINE = 'draw-close-line';
const DRAW_CLOSE_SOURCE = 'draw-close-source';

/* ── Drawing source/layer management ── */
function ensureDrawLayers(map: maplibregl.Map) {
    // Line/polygon source & layers
    if (!map.getSource(DRAW_SOURCE)) {
        map.addSource(DRAW_SOURCE, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({ id: DRAW_FILL_LAYER, type: 'fill', source: DRAW_SOURCE, paint: { 'fill-color': '#3b82f6', 'fill-opacity': 0.1 }, filter: ['==', '$type', 'Polygon'] });
        map.addLayer({ id: DRAW_LINE_LAYER, type: 'line', source: DRAW_SOURCE, paint: { 'line-color': '#00d4ff', 'line-width': 3, 'line-dasharray': [4, 3] } });
    }
    // Close-ring dashed line
    if (!map.getSource(DRAW_CLOSE_SOURCE)) {
        map.addSource(DRAW_CLOSE_SOURCE, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({ id: DRAW_CLOSE_LINE, type: 'line', source: DRAW_CLOSE_SOURCE, paint: { 'line-color': '#3b82f6', 'line-width': 2, 'line-dasharray': [2, 4], 'line-opacity': 0.4 } });
    }
    // Point markers
    if (!map.getSource(DRAW_POINTS_SOURCE)) {
        map.addSource(DRAW_POINTS_SOURCE, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({ id: DRAW_POINTS_LAYER, type: 'circle', source: DRAW_POINTS_SOURCE, paint: { 'circle-radius': 6, 'circle-color': '#00d4ff', 'circle-stroke-width': 2, 'circle-stroke-color': '#fff' } });
    }
}

function clearDrawLayers(map: maplibregl.Map) {
    const empty: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
    const s1 = map.getSource(DRAW_SOURCE) as maplibregl.GeoJSONSource | undefined;
    const s2 = map.getSource(DRAW_POINTS_SOURCE) as maplibregl.GeoJSONSource | undefined;
    const s3 = map.getSource(DRAW_CLOSE_SOURCE) as maplibregl.GeoJSONSource | undefined;
    s1?.setData(empty);
    s2?.setData(empty);
    s3?.setData(empty);
}

function updateDrawLayers(map: maplibregl.Map, pts: [number, number][], tool: ToolMode) {
    const src = map.getSource(DRAW_SOURCE) as maplibregl.GeoJSONSource | undefined;
    const ptsSrc = map.getSource(DRAW_POINTS_SOURCE) as maplibregl.GeoJSONSource | undefined;
    const closeSrc = map.getSource(DRAW_CLOSE_SOURCE) as maplibregl.GeoJSONSource | undefined;
    if (!src || !ptsSrc) return;

    // Update points
    ptsSrc.setData(pointsToPointsGeoJSON(pts));

    // Update line/fill
    if (pts.length >= 2) {
        if (tool === 'draw-zone') {
            src.setData(pointsToLineGeoJSON(pts));
            // Close line preview
            if (closeSrc && pts.length >= 3) {
                closeSrc.setData(pointsToLineGeoJSON([pts[pts.length - 1], pts[0]]));
            }
        } else {
            src.setData(pointsToLineGeoJSON(pts));
        }
    } else {
        src.setData({ type: 'FeatureCollection', features: [] });
    }

    // Update line color based on tool
    const lineColor = tool === 'draw-zone' ? '#3b82f6' : tool === 'measure' ? '#f59e0b' : '#00d4ff';
    if (map.getLayer(DRAW_LINE_LAYER)) map.setPaintProperty(DRAW_LINE_LAYER, 'line-color', lineColor);
}

/* ════════════════════════ */
export default function useMapTools(map: maplibregl.Map | null): UseMapToolsReturn {
    const [activeTool, setActiveTool] = useState<ToolMode>('select');
    const [drawnPolygon, setDrawnPolygon] = useState<[number, number][] | null>(null);
    const [drawnPath, setDrawnPath] = useState<[number, number][] | null>(null);
    const [placedPoint, setPlacedPoint] = useState<[number, number] | null>(null);
    const [measurement, setMeasurement] = useState<MeasureResult | null>(null);
    const [isDrawing, setIsDrawing] = useState(false);
    const [pointCount, setPointCount] = useState(0);

    const pointsRef = useRef<[number, number][]>([]);
    const activeToolRef = useRef<ToolMode>(activeTool);
    const clickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const measureMarkersRef = useRef<maplibregl.Marker[]>([]);

    useEffect(() => { activeToolRef.current = activeTool; }, [activeTool]);

    // Ensure draw layers exist when map loads
    useEffect(() => {
        if (!map) return;
        const onLoad = () => { ensureDrawLayers(map); };
        if (map.isStyleLoaded()) onLoad();
        else map.on('load', onLoad);
        return () => { map.off('load', onLoad); };
    }, [map]);

    /* ── Compute measurement ── */
    const computeMeasurement = useCallback((pts: [number, number][]): MeasureResult | null => {
        if (pts.length < 2) return null;
        const segments = [];
        let totalDistance = 0;
        for (let i = 1; i < pts.length; i++) {
            const d = haversineDist(pts[i - 1], pts[i]);
            const b = bearingDeg(pts[i - 1], pts[i]);
            segments.push({ from: pts[i - 1], to: pts[i], distance: d, bearing: b });
            totalDistance += d;
        }
        return { totalDistance, segments };
    }, []);

    /* ── Clear measure markers ── */
    const clearMeasureMarkers = useCallback(() => {
        measureMarkersRef.current.forEach(m => m.remove());
        measureMarkersRef.current = [];
    }, []);

    /* ── Complete drawing ── */
    const completeDrawing = useCallback((pts: [number, number][], tool: ToolMode) => {
        if (pts.length < 2) return;
        if (tool === 'draw-zone' && pts.length >= 3) {
            setDrawnPolygon([...pts]);
            setIsDrawing(false);
            setPointCount(0);
            // Show final polygon
            if (map) {
                const src = map.getSource(DRAW_SOURCE) as maplibregl.GeoJSONSource | undefined;
                src?.setData(pointsToPolygonGeoJSON(pts));
                if (map.getLayer(DRAW_LINE_LAYER)) {
                    map.setPaintProperty(DRAW_LINE_LAYER, 'line-color', '#3b82f6');
                    map.setPaintProperty(DRAW_LINE_LAYER, 'line-dasharray', [1, 0]);
                }
                if (map.getLayer(DRAW_FILL_LAYER)) {
                    map.setPaintProperty(DRAW_FILL_LAYER, 'fill-opacity', 0.2);
                }
                const closeSrc = map.getSource(DRAW_CLOSE_SOURCE) as maplibregl.GeoJSONSource | undefined;
                closeSrc?.setData({ type: 'FeatureCollection', features: [] });
            }
        } else if (tool === 'draw-path' && pts.length >= 2) {
            setDrawnPath([...pts]);
            setIsDrawing(false);
            setPointCount(0);
            if (map) {
                const src = map.getSource(DRAW_SOURCE) as maplibregl.GeoJSONSource | undefined;
                src?.setData(pointsToLineGeoJSON(pts));
                if (map.getLayer(DRAW_LINE_LAYER)) map.setPaintProperty(DRAW_LINE_LAYER, 'line-dasharray', [1, 0]);
            }
        } else if (tool === 'measure') {
            setMeasurement(computeMeasurement(pts));
            setIsDrawing(false);
            setPointCount(0);
        }
        pointsRef.current = [];
    }, [map, computeMeasurement]);

    /* ── Clear drawing ── */
    const clearDrawing = useCallback(() => {
        pointsRef.current = [];
        if (map) clearDrawLayers(map);
        clearMeasureMarkers();
        setDrawnPolygon(null);
        setDrawnPath(null);
        setPlacedPoint(null);
        setMeasurement(null);
        setIsDrawing(false);
        setPointCount(0);
        if (clickTimerRef.current) { clearTimeout(clickTimerRef.current); clickTimerRef.current = null; }
        // Reset line style
        if (map) {
            if (map.getLayer(DRAW_LINE_LAYER)) map.setPaintProperty(DRAW_LINE_LAYER, 'line-dasharray', [4, 3]);
            if (map.getLayer(DRAW_FILL_LAYER)) map.setPaintProperty(DRAW_FILL_LAYER, 'fill-opacity', 0.1);
        }
    }, [map, clearMeasureMarkers]);

    /* ── Finish drawing ── */
    const finishDrawing = useCallback(() => {
        const pts = [...pointsRef.current];
        const tool = activeToolRef.current;
        if (pts.length < 2) return;
        completeDrawing(pts, tool);
    }, [completeDrawing]);

    /* ── Undo ── */
    const undo = useCallback(() => {
        if (pointsRef.current.length === 0) return;
        pointsRef.current.pop();
        const pts = [...pointsRef.current];
        setPointCount(pts.length);
        if (pts.length === 0) {
            clearDrawing();
        } else if (map) {
            updateDrawLayers(map, pts, activeToolRef.current);
            if (activeToolRef.current === 'measure') setMeasurement(computeMeasurement(pts));
        }
    }, [clearDrawing, map, computeMeasurement]);

    // Tool switch → clear old drawing + update cursor
    useEffect(() => {
        if (!map) return;
        clearDrawing();
        const canvas = map.getCanvas();
        if (activeTool === 'select' || activeTool === 'pan') {
            canvas.style.cursor = '';
            map.dragPan.enable();
        } else {
            canvas.style.cursor = 'crosshair';
            map.dragPan.enable();
        }
    }, [activeTool, map, clearDrawing]);

    // Main click/dblclick handler
    useEffect(() => {
        if (!map) return;

        const addPoint = (lngLat: maplibregl.LngLat) => {
            const tool = activeToolRef.current;
            if (tool === 'select' || tool === 'pan') return;

            const pt: [number, number] = [lngLat.lng, lngLat.lat];

            if (tool === 'place-asset') {
                clearDrawing();
                setPlacedPoint(pt);
                setIsDrawing(false);
                // Show a marker at placed point
                if (map) {
                    const ptsSrc = map.getSource(DRAW_POINTS_SOURCE) as maplibregl.GeoJSONSource | undefined;
                    ptsSrc?.setData(pointsToPointsGeoJSON([pt]));
                    map.setPaintProperty(DRAW_POINTS_LAYER, 'circle-color', '#7c3aed');
                    map.setPaintProperty(DRAW_POINTS_LAYER, 'circle-radius', 8);
                }
                return;
            }

            pointsRef.current.push(pt);
            const pts = [...pointsRef.current];
            setPointCount(pts.length);
            setIsDrawing(true);
            updateDrawLayers(map, pts, tool);
            if (tool === 'measure') {
                setMeasurement(computeMeasurement(pts));
                // Add measure labels
                clearMeasureMarkers();
                for (let i = 1; i < pts.length; i++) {
                    const d = haversineDist(pts[i - 1], pts[i]);
                    const b = bearingDeg(pts[i - 1], pts[i]);
                    const midLng = (pts[i - 1][0] + pts[i][0]) / 2;
                    const midLat = (pts[i - 1][1] + pts[i][1]) / 2;
                    const el = document.createElement('div');
                    el.innerHTML = `<div style="background:rgba(17,24,39,0.9);color:#f59e0b;padding:3px 8px;border-radius:4px;font-size:11px;font-family:'Inter',sans-serif;white-space:nowrap;border:1px solid rgba(245,158,11,0.3);pointer-events:none;">${fmtDist(d)} · ${b.toFixed(1)}°</div>`;
                    const marker = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([midLng, midLat]).addTo(map);
                    measureMarkersRef.current.push(marker);
                }
            }
        };

        const handleClick = (e: maplibregl.MapMouseEvent) => {
            const tool = activeToolRef.current;
            if (tool === 'select' || tool === 'pan') return;

            if (tool === 'place-asset') {
                addPoint(e.lngLat);
                return;
            }

            if (clickTimerRef.current) { clearTimeout(clickTimerRef.current); clickTimerRef.current = null; }
            const lngLat = e.lngLat;
            clickTimerRef.current = setTimeout(() => {
                clickTimerRef.current = null;
                addPoint(lngLat);
            }, 250);
        };

        const handleDblClick = (e: maplibregl.MapMouseEvent) => {
            const tool = activeToolRef.current;
            if (tool === 'select' || tool === 'pan' || tool === 'place-asset') return;

            if (clickTimerRef.current) { clearTimeout(clickTimerRef.current); clickTimerRef.current = null; }
            e.preventDefault();

            const pts = [...pointsRef.current];
            if (pts.length < 2) return;
            completeDrawing(pts, tool);
        };

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') clearDrawing();
            else if (e.key === 'z' && (e.ctrlKey || e.metaKey)) undo();
            else if (e.key === 'Enter') {
                const pts = [...pointsRef.current];
                if (pts.length >= 2) completeDrawing(pts, activeToolRef.current);
            }
        };

        map.on('click', handleClick);
        map.on('dblclick', handleDblClick);
        document.addEventListener('keydown', handleKeyDown);

        return () => {
            map.off('click', handleClick);
            map.off('dblclick', handleDblClick);
            document.removeEventListener('keydown', handleKeyDown);
            if (clickTimerRef.current) { clearTimeout(clickTimerRef.current); clickTimerRef.current = null; }
        };
    }, [map, clearDrawing, undo, computeMeasurement, completeDrawing, clearMeasureMarkers]);

    return {
        activeTool, setActiveTool, drawnPolygon, drawnPath, placedPoint, measurement,
        isDrawing, pointCount, clearDrawing, undo, finishDrawing,
    };
}
