
import React, { useEffect, useState, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import MapboxMap, { type MapboxMapRef } from '../components/MapboxMap';
import { listMissions, getMissionMedia, getMission } from '../api/mission';
import type { Mission, MissionMedia } from '../api/types';
import mapboxgl from 'mapbox-gl';

export default function OpsConsole() {
    const [searchParams] = useSearchParams();
    const [missions, setMissions] = useState<Mission[]>([]);
    const [selectedMissionId, setSelectedMissionId] = useState<string>(searchParams.get('mission_id') || '');
    const [selectedMission, setSelectedMission] = useState<Mission | null>(null);
    const [mediaItems, setMediaItems] = useState<MissionMedia[]>([]);
    const [is3d, setIs3d] = useState(false);

    // Layers visibility
    const [showZones, setShowZones] = useState(true);
    const [showRoute, setShowRoute] = useState(true);
    const [showTrack, setShowTrack] = useState(true);
    const [showMedia, setShowMedia] = useState(true);

    const mapRef = useRef<MapboxMapRef>(null);

    // Load missions list
    useEffect(() => {
        listMissions({ limit: "50" } as any).then(setMissions).catch(console.error);
    }, []);

    // Load selected mission details & media
    useEffect(() => {
        if (!selectedMissionId) {
            setSelectedMission(null);
            setMediaItems([]);
            return;
        }
        getMission(selectedMissionId).then(setSelectedMission).catch(console.error);
        getMissionMedia(selectedMissionId).then(setMediaItems).catch(console.error);

        // Poll for new media
        const interval = setInterval(() => {
            getMissionMedia(selectedMissionId).then(setMediaItems).catch(console.error);
        }, 10000);
        return () => clearInterval(interval);
    }, [selectedMissionId]);

    // Handle map layers update when mission/media changes
    useEffect(() => {
        const map = mapRef.current?.getMap();
        if (!map || !selectedMission) return;

        // Clean previous layers if needed (simplified: just add new sources for now)
        // In proper impl, strict cleanup
        if (map.getSource('planned-route')) {
            (map.getSource('planned-route') as mapboxgl.GeoJSONSource).setData(selectedMission.planned_route as any || { type: 'FeatureCollection', features: [] });
        } else if (selectedMission.planned_route) {
            map.addSource('planned-route', {
                type: 'geojson',
                data: selectedMission.planned_route as any
            });
            map.addLayer({
                id: 'planned-route-line',
                type: 'line',
                source: 'planned-route',
                layout: { 'line-join': 'round', 'line-cap': 'round', visibility: showRoute ? 'visible' : 'none' },
                paint: { 'line-color': '#00ff00', 'line-width': 4 }
            });
        }

    }, [selectedMission, showRoute]); // Simplified dependency

    // Media Markers
    useEffect(() => {
        const map = mapRef.current?.getMap();
        if (!map) return;

        // Remove old markers (tricky with React + Mapbox explicit generic usage, stick to clear logic if wrapper was richer)
        // For MVP, simplistic approach: Clear markers by ID if stored? 
        // Or just mapboxgl-marker interactions.
        // Let's use Source + Symbol layer for performance instead of DOM markers?
        // Actually requirement: "Video markers (Point) ... Clicking marker opens popup"

        // We will maintain a dedicated 'media-layer'
        const features = mediaItems.filter(m => m.location).map(m => ({
            type: 'Feature',
            geometry: m.location,
            properties: { id: m.id, type: m.type, url: m.url }
        }));

        const sourceData = { type: 'FeatureCollection', features } as any;

        if (map.getSource('media-points')) {
            (map.getSource('media-points') as mapboxgl.GeoJSONSource).setData(sourceData);
        } else {
            map.addSource('media-points', { type: 'geojson', data: sourceData });
            map.addLayer({
                id: 'media-points-circle',
                type: 'circle',
                source: 'media-points',
                paint: {
                    'circle-radius': 8,
                    'circle-color': '#ff0000',
                    'circle-stroke-width': 2,
                    'circle-stroke-color': '#ffffff'
                },
                layout: { visibility: showMedia ? 'visible' : 'none' }
            });

            // Popup logic
            map.on('click', 'media-points-circle', (e) => {
                if (e.features && e.features[0]) {
                    const props = e.features[0].properties;
                    new mapboxgl.Popup()
                        .setLngLat(e.lngLat)
                        .setHTML(`
                            <div style="min-width:300px">
                                <h3>${props?.type}</h3>
                                <video controls src="${props?.url}" style="width:100%"></video>
                            </div>
                        `)
                        .addTo(map);
                }
            });

            map.on('mouseenter', 'media-points-circle', () => map.getCanvas().style.cursor = 'pointer');
            map.on('mouseleave', 'media-points-circle', () => map.getCanvas().style.cursor = '');
        }
    }, [mediaItems, showMedia]);

    const handleMissionChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        setSelectedMissionId(e.target.value);
    };

    return (
        <div style={{ display: 'flex', height: 'calc(100vh - 60px)', width: '100%' }}>
            {/* Left Panel */}
            <div style={{ width: '300px', padding: '10px', background: '#f4f4f4', borderRight: '1px solid #ccc', overflowY: 'auto' }}>
                <h2>Ops Console</h2>

                <div style={{ marginBottom: '20px' }}>
                    <label>Select Mission:</label>
                    <select value={selectedMissionId} onChange={handleMissionChange} style={{ width: '100%', padding: '5px' }}>
                        <option value="">-- Choose --</option>
                        {missions.map(m => <option key={m.id} value={m.id}>{m.site_id} / {m.status}</option>)}
                    </select>
                </div>

                <div style={{ marginBottom: '20px' }}>
                    <button onClick={() => setIs3d(!is3d)} style={{ padding: '8px', width: '100%' }}>
                        Toggle 2D / 3D ({is3d ? '3D' : '2D'})
                    </button>
                </div>

                <div>
                    <h3>Layers</h3>
                    <div><label><input type="checkbox" checked={showZones} onChange={e => setShowZones(e.target.checked)} /> Zones</label></div>
                    <div><label><input type="checkbox" checked={showRoute} onChange={e => setShowRoute(e.target.checked)} /> Planned Route</label></div>
                    <div><label><input type="checkbox" checked={showTrack} onChange={e => setShowTrack(e.target.checked)} /> Actual Track</label></div>
                    <div><label><input type="checkbox" checked={showMedia} onChange={e => setShowMedia(e.target.checked)} /> Media</label></div>
                </div>
            </div>

            {/* Main Map */}
            <div style={{ flex: 1, position: 'relative' }}>
                <MapboxMap ref={mapRef} is3d={is3d} />
            </div>

            {/* Right Panel */}
            <div style={{ width: '300px', padding: '10px', background: '#f4f4f4', borderLeft: '1px solid #ccc', overflowY: 'auto' }}>
                <h3>Details</h3>
                {selectedMission ? (
                    <div>
                        <p><strong>ID:</strong> {selectedMission.id}</p>
                        <p><strong>Status:</strong> {selectedMission.status}</p>
                        <p><strong>Asset:</strong> {selectedMission.asset_id || 'N/A'}</p>
                        <p><strong>Scheduled:</strong> {selectedMission.scheduled_at}</p>
                    </div>
                ) : <p>No mission selected</p>}

                <h3>Media ({mediaItems.length})</h3>
                <ul>
                    {mediaItems.map(m => (
                        <li key={m.id || m.url} style={{ marginBottom: '10px', borderBottom: '1px solid #eee' }}>
                            <div><strong>Type:</strong> {m.type}</div>
                            <div style={{ fontSize: '0.8em' }}>{m.captured_at_start}</div>
                            <button onClick={() => {
                                const map = mapRef.current?.getMap();
                                if (map && m.location) {
                                    map.flyTo({ center: m.location.coordinates as any, zoom: 18 });
                                }
                            }}>Show on Map</button>
                        </li>
                    ))}
                </ul>
            </div>
        </div>
    );
}
