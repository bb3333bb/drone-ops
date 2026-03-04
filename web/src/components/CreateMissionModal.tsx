import { useState, useEffect } from 'react';
import { Modal } from './Modals';
import { apiGet } from '../api/http';
import { ASSET_API, SITE_ID } from '../api/clients';
import type { Zone, Hub, ListResp } from '../api/types';

interface Props {
    open: boolean;
    onClose: () => void;
    onSubmit: (data: { zone_id: string; hub_id: string; scheduled_at?: string }) => void;
}

export function CreateMissionModal({ open, onClose, onSubmit }: Props) {
    const [zones, setZones] = useState<Zone[]>([]);
    const [hubs, setHubs] = useState<Hub[]>([]);
    const [zoneId, setZoneId] = useState('');
    const [hubId, setHubId] = useState('');
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        if (!open) return;
        setLoading(true);
        Promise.all([
            apiGet<ListResp<Zone>>(`${ASSET_API}/zones?site_id=${SITE_ID}&limit=100`),
            apiGet<ListResp<Hub>>(`${ASSET_API}/assets/health?site_id=${SITE_ID}&limit=100`),
        ]).then(([zRes, hRes]) => {
            const z = zRes.items || [];
            const h = hRes.items || [];
            setZones(z);
            setHubs(h);
            if (z.length > 0 && !zoneId) setZoneId(z[0].id);
            if (h.length > 0 && !hubId) setHubId(h[0].id);
            setLoading(false);
        }).catch(() => setLoading(false));
    }, [open]);

    const handleSubmit = () => {
        if (!zoneId || !hubId) return;
        onSubmit({ zone_id: zoneId, hub_id: hubId });
    };

    const selectedZone = zones.find(z => z.id === zoneId);
    const selectedHub = hubs.find(h => h.id === hubId);

    const labelStyle: React.CSSProperties = { display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginBottom: 4 };

    return (
        <Modal open={open} onClose={onClose} title="🚁 Create Mission">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {loading ? (
                    <div style={{ color: 'var(--text-muted)', padding: 20, textAlign: 'center' }}>Loading...</div>
                ) : (
                    <>
                        {/* Zone selector */}
                        <div>
                            <label style={labelStyle}>Target Zone *</label>
                            <select value={zoneId} onChange={e => setZoneId(e.target.value)} style={{ width: '100%' }}>
                                {zones.filter(z => z.kind === 'monitoring').map(z => (
                                    <option key={z.id} value={z.id}>
                                        {z.name} ({z.kind})
                                    </option>
                                ))}
                                {zones.filter(z => z.kind !== 'monitoring').map(z => (
                                    <option key={z.id} value={z.id}>
                                        {z.name} ({z.kind})
                                    </option>
                                ))}
                            </select>
                            {selectedZone?.schedule && (
                                <div style={{ fontSize: 11, color: '#3b82f6', marginTop: 4 }}>
                                    📅 Schedule: {selectedZone.schedule.frequency.replace('_', ' ')} at {selectedZone.schedule.times_of_day.join(', ')}
                                </div>
                            )}
                        </div>

                        {/* Hub selector */}
                        <div>
                            <label style={labelStyle}>Hub / Drone *</label>
                            <select value={hubId} onChange={e => setHubId(e.target.value)} style={{ width: '100%' }}>
                                {hubs.map(h => (
                                    <option key={h.id} value={h.id}>
                                        {h.online ? '🟢' : '🔴'} {h.name} ({h.type} · {h.serial})
                                    </option>
                                ))}
                            </select>
                            {selectedHub && (
                                <div style={{
                                    fontSize: 11, marginTop: 4,
                                    color: selectedHub.online ? '#10b981' : '#94a3b8'
                                }}>
                                    Status: {selectedHub.online ? 'Ready' : 'Offline'} · {selectedHub.status}
                                </div>
                            )}
                        </div>

                        {/* Summary */}
                        {selectedZone && selectedHub && (
                            <div style={{
                                padding: 10,
                                borderRadius: 'var(--radius-md)',
                                background: 'rgba(16,185,129,0.08)',
                                border: '1px solid rgba(16,185,129,0.2)',
                                fontSize: 12,
                            }}>
                                <div style={{ fontWeight: 600, color: '#10b981', marginBottom: 4 }}>Mission Plan</div>
                                <div style={{ color: 'var(--text-secondary)' }}>
                                    🏠 {selectedHub.name} → ⬡ {selectedZone.name} → 🏠 {selectedHub.name}
                                </div>
                                <div style={{ color: 'var(--text-muted)', marginTop: 2 }}>
                                    Drone will fly from hub, scan zone boundary, and return at 10 m/s
                                </div>
                            </div>
                        )}

                        <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                            <button
                                className="btn btn-primary"
                                onClick={handleSubmit}
                                disabled={!zoneId || !hubId}
                                style={{ flex: 1 }}
                            >
                                🚁 Create Mission
                            </button>
                            <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
                        </div>
                    </>
                )}
            </div>
        </Modal>
    );
}
