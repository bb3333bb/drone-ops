import { useState, useEffect, useMemo } from 'react';
import { Modal } from './Modals';
import { apiGet } from '../api/http';
import { ASSET_API, SITE_ID } from '../api/clients';
import { generateScanPath, type ScanPathResult } from '../utils/scanPathGenerator';
import type { Hub, Zone, ListResp } from '../api/types';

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

function fmtDist(m: number): string {
    if (!Number.isFinite(m)) return '—';
    return m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${m.toFixed(0)} m`;
}

interface MonitorZoneModalProps {
    open: boolean;
    onClose: () => void;
    zone: Zone | null;
    hubLocation?: [number, number] | null; // Currently placed hub on map
    onCreateMission: (data: {
        zone: Zone;
        hub: Hub;
        scanPath: ScanPathResult;
        altitude: number;
    }) => void;
}

export function MonitorZoneModal({ open, onClose, zone, hubLocation, onCreateMission }: MonitorZoneModalProps) {
    const [hubs, setHubs] = useState<Hub[]>([]);
    const [selectedHubId, setSelectedHubId] = useState<string>('');
    const [altitude, setAltitude] = useState(50);
    const [swathM, setSwathM] = useState(20);
    const [loading, setLoading] = useState(true);

    // Load available hubs
    useEffect(() => {
        if (!open) return;
        (async () => {
            try {
                const res = await apiGet<ListResp<Hub>>(`${ASSET_API}/assets/health?site_id=${SITE_ID}&type=drone&threshold_seconds=180&limit=100`);
                setHubs(res.items || []);
                if (res.items?.length) setSelectedHubId(res.items[0].id);
            } catch { /* */ }
            setLoading(false);
        })();
    }, [open]);

    // Extract zone polygon coordinates
    const zoneCoords = useMemo((): [number, number][] | null => {
        if (!zone?.geometry) return null;
        const geo = normalizeBsonDoc(zone.geometry);
        const t = (geo.type || '').toLowerCase();
        if (t === 'polygon' && geo.coordinates?.[0]) {
            // Ensure coordinates are numbers (BSON may return strings)
            return (geo.coordinates[0] as any[]).map((c: any) => [Number(c[0]), Number(c[1])] as [number, number])
                .filter(([lng, lat]) => Number.isFinite(lng) && Number.isFinite(lat));
        }
        return null;
    }, [zone]);

    // Selected hub
    const selectedHub = useMemo(() => hubs.find(h => h.id === selectedHubId), [hubs, selectedHubId]);

    // Hub location: either the selected hub's stored location or the provided placement point
    const hubPos = useMemo((): [number, number] | null => {
        if (selectedHub?.location) return selectedHub.location;
        if (hubLocation) return hubLocation;
        // Fallback: use a position near the zone centroid
        if (zoneCoords && zoneCoords.length > 0) {
            let lng = 0, lat = 0;
            zoneCoords.forEach(c => { lng += c[0]; lat += c[1]; });
            lng /= zoneCoords.length; lat /= zoneCoords.length;
            // Offset slightly to simulate a hub position
            return [lng - 0.005, lat - 0.005];
        }
        return null;
    }, [selectedHub, hubLocation, zoneCoords]);

    // Generate scan path
    const scanResult = useMemo((): ScanPathResult | null => {
        if (!zoneCoords || !hubPos) return null;
        try {
            return generateScanPath(zoneCoords, hubPos, swathM);
        } catch (err) {
            console.error('[DroneOps] Scan path generation error:', err);
            return null;
        }
    }, [zoneCoords, hubPos, swathM]);

    if (!zone || !open) return null;

    return (
        <Modal open={open} onClose={onClose} title="📡 Monitor Zone">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {/* Zone info */}
                <div style={{
                    padding: '10px 14px', borderRadius: 8,
                    background: 'rgba(59,130,246,0.08)', border: '1px solid rgba(59,130,246,0.2)',
                }}>
                    <div style={{ fontSize: 14, fontWeight: 600 }}>⬡ {zone.name}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                        {zone.kind} · Priority {zone.priority}
                    </div>
                </div>

                {/* Hub selection */}
                <div>
                    <label style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginBottom: 4 }}>
                        🏠 Assign Hub
                    </label>
                    {loading ? (
                        <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>Loading hubs...</div>
                    ) : hubs.length === 0 ? (
                        <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>No hubs available. Place a hub on the map first.</div>
                    ) : (
                        <select
                            value={selectedHubId}
                            onChange={e => setSelectedHubId(e.target.value)}
                            style={{ width: '100%' }}
                        >
                            {hubs.map(h => (
                                <option key={h.id} value={h.id}>
                                    {h.name} ({h.online ? '🟢 Online' : '🔴 Offline'})
                                </option>
                            ))}
                        </select>
                    )}
                </div>

                {/* Settings */}
                <div style={{ display: 'flex', gap: 12 }}>
                    <div style={{ flex: 1 }}>
                        <label style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginBottom: 4 }}>
                            Altitude (m)
                        </label>
                        <input type="number" value={altitude} onChange={e => setAltitude(Number(e.target.value))}
                            min={10} max={500} step={5} style={{ width: '100%' }} />
                    </div>
                    <div style={{ flex: 1 }}>
                        <label style={{ display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginBottom: 4 }}>
                            Swath Width (m)
                        </label>
                        <input type="number" value={swathM} onChange={e => setSwathM(Number(e.target.value))}
                            min={5} max={100} step={1} style={{ width: '100%' }} />
                    </div>
                </div>

                {/* Scan path preview stats */}
                {scanResult && (
                    <div style={{
                        padding: '10px 14px', borderRadius: 8,
                        background: 'rgba(16,185,129,0.08)', border: '1px solid rgba(16,185,129,0.2)',
                    }}>
                        <div style={{ fontSize: 13, fontWeight: 600, color: '#10b981', marginBottom: 6 }}>
                            ✈️ Generated Flight Path
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px 16px', fontSize: 12 }}>
                            <span style={{ color: 'var(--text-secondary)' }}>Total Distance</span>
                            <span style={{ fontWeight: 600 }}>{fmtDist(scanResult.stats.totalDistanceM)}</span>
                            <span style={{ color: 'var(--text-secondary)' }}>Scan Distance</span>
                            <span>{fmtDist(scanResult.stats.scanDistanceM)}</span>
                            <span style={{ color: 'var(--text-secondary)' }}>Transit Distance</span>
                            <span>{fmtDist(scanResult.stats.transitDistanceM)}</span>
                            <span style={{ color: 'var(--text-secondary)' }}>Scan Lines</span>
                            <span>{scanResult.stats.numScanLines}</span>
                            <span style={{ color: 'var(--text-secondary)' }}>Est. Time</span>
                            <span style={{ fontWeight: 600 }}>{scanResult.stats.estimatedTimeMinutes.toFixed(1)} min</span>
                            <span style={{ color: 'var(--text-secondary)' }}>Waypoints</span>
                            <span>{scanResult.path.length}</span>
                        </div>
                    </div>
                )}

                {!zoneCoords && (
                    <div style={{ color: '#ef4444', fontSize: 12 }}>
                        ⚠️ Zone has no polygon geometry — cannot generate scan path.
                    </div>
                )}

                {/* Actions */}
                <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                    <button
                        className="btn btn-primary"
                        style={{ flex: 1 }}
                        disabled={!scanResult || !selectedHub}
                        onClick={() => {
                            if (scanResult && selectedHub) {
                                onCreateMission({ zone, hub: selectedHub, scanPath: scanResult, altitude });
                            }
                        }}
                    >
                        📡 Create Mission
                    </button>
                    <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
                </div>
            </div>
        </Modal>
    );
}
