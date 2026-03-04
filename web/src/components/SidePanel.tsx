import { useState, useEffect } from 'react';
import { apiGet, apiPost, apiDelete, apiPut } from '../api/http';
import { MISSION_API, ASSET_API, ALERT_API, SITE_ID } from '../api/clients';
import type { Mission, Hub, Alert, ListResp, Zone } from '../api/types';
import { ConfirmDialog } from './ConfirmDialog';

type Tab = 'missions' | 'hubs' | 'alerts' | 'zones';

interface SidePanelProps {
    open: boolean;
    onClose: () => void;
    onMissionSelect?: (mission: Mission) => void;
    onZoneSelect?: (zone: Zone) => void;
    onHubSelect?: (hub: Hub) => void;
    onAlertSelect?: (alert: Alert) => void;
    onCreateMission?: () => void;
    onViewReport?: (missionId: string) => void;
    onViewStream?: (mission: Mission) => void;
    onMissionStart?: (mission: Mission) => void;
    onEditHub?: (hub: Hub) => void;
    selectedMissionId?: string;
    selectedZoneId?: string;
    selectedHubId?: string;
    refreshKey?: number;
}

export default function SidePanel({
    open, onClose, onMissionSelect, onZoneSelect, onHubSelect, onAlertSelect,
    onCreateMission, onViewReport, onViewStream, onMissionStart, onEditHub,
    selectedMissionId, selectedZoneId, selectedHubId, refreshKey,
}: SidePanelProps) {
    const [tab, setTab] = useState<Tab>('missions');

    if (!open) return null;

    return (
        <div style={{
            position: 'absolute',
            right: 0,
            top: 0,
            bottom: 0,
            width: 'var(--sidepanel-w)',
            background: 'var(--bg-surface)',
            borderLeft: '1px solid var(--border)',
            zIndex: 1000,
            display: 'flex',
            flexDirection: 'column',
            animation: 'slide-in-right 0.25s var(--ease) forwards',
        }}>
            {/* Header */}
            <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 16px',
                borderBottom: '1px solid var(--border)',
            }}>
                <div style={{ display: 'flex', gap: 4 }}>
                    {(['missions', 'hubs', 'alerts', 'zones'] as Tab[]).map(t => (
                        <button
                            key={t}
                            onClick={() => setTab(t)}
                            style={{
                                padding: '6px 12px',
                                borderRadius: 'var(--radius-sm)',
                                fontSize: 12,
                                fontWeight: 500,
                                textTransform: 'capitalize',
                                background: tab === t ? 'var(--accent-dim)' : 'transparent',
                                color: tab === t ? 'var(--accent)' : 'var(--text-secondary)',
                                border: 'none',
                                cursor: 'pointer',
                            }}
                        >
                            {t}
                        </button>
                    ))}
                </div>
                <button className="btn-icon" onClick={onClose} title="Close">✕</button>
            </div>

            {/* Content */}
            <div style={{ flex: 1, overflowY: 'auto', padding: 12 }}>
                {tab === 'missions' && (
                    <MissionsTab
                        onSelect={onMissionSelect}
                        selectedId={selectedMissionId}
                        onCreateMission={onCreateMission}
                        onViewReport={onViewReport}
                        onViewStream={onViewStream}
                        onMissionStart={onMissionStart}
                        refreshKey={refreshKey}
                    />
                )}
                {tab === 'hubs' && <HubsTab onSelect={onHubSelect} selectedId={selectedHubId} onEdit={onEditHub} />}
                {tab === 'alerts' && <AlertsTab onSelect={onAlertSelect} />}
                {tab === 'zones' && <ZonesTab onSelect={onZoneSelect} selectedId={selectedZoneId} />}
            </div>
        </div>
    );
}

/* ---- Missions Tab ---- */
function MissionsTab({ onSelect, selectedId, onCreateMission, onViewReport, onViewStream, onMissionStart, refreshKey }: {
    onSelect?: (m: Mission) => void; selectedId?: string;
    onCreateMission?: () => void; onViewReport?: (id: string) => void;
    onViewStream?: (m: Mission) => void;
    onMissionStart?: (m: Mission) => void;
    refreshKey?: number;
}) {
    const [missions, setMissions] = useState<Mission[]>([]);
    const [loading, setLoading] = useState(true);
    const [dialog, setDialog] = useState<{
        isOpen: boolean; title: string; message: string; type: 'danger' | 'warning' | 'info' | 'success';
        isAlert?: boolean; onConfirm: () => void;
    }>({ isOpen: false, title: '', message: '', type: 'info', onConfirm: () => { } });

    const loadMissions = async () => {
        try {
            const res = await apiGet<ListResp<Mission>>(`${MISSION_API}/missions?site_id=${SITE_ID}&limit=50`);
            setMissions(res.items || []);
        } catch { /* */ }
        setLoading(false);
    };

    useEffect(() => { loadMissions(); }, [refreshKey]);

    const handleStart = async (e: React.MouseEvent, m: Mission) => {
        e.stopPropagation();
        try {
            await apiPost(`${MISSION_API}/missions/${m.id}/start`, {});
            const full = await apiGet<Mission>(`${MISSION_API}/missions/${m.id}`);
            loadMissions();
            onMissionStart?.(full);
        } catch (err: any) {
            setDialog({
                isOpen: true, title: 'Start Failed', message: err.message, type: 'danger', isAlert: true,
                onConfirm: () => setDialog(d => ({ ...d, isOpen: false }))
            });
        }
    };

    const handleCancel = (e: React.MouseEvent, m: Mission) => {
        e.stopPropagation();
        setDialog({
            isOpen: true, title: 'Cancel Mission', message: 'Are you sure you want to cancel this running mission?', type: 'warning',
            onConfirm: async () => {
                setDialog(d => ({ ...d, isOpen: false }));
                try {
                    await apiPut(`${MISSION_API}/missions/${m.id}/status`, { status: 'failed' });
                    loadMissions();
                } catch (err: any) {
                    setDialog({
                        isOpen: true, title: 'Cancel Failed', message: err.message, type: 'danger', isAlert: true,
                        onConfirm: () => setDialog(d => ({ ...d, isOpen: false }))
                    });
                }
            }
        });
    };

    const handleDelete = (e: React.MouseEvent, m: Mission) => {
        e.stopPropagation();
        setDialog({
            isOpen: true, title: 'Delete Mission', message: 'This action cannot be undone. Delete this mission permanently?', type: 'danger',
            onConfirm: async () => {
                setDialog(d => ({ ...d, isOpen: false }));
                try {
                    await apiDelete(`${MISSION_API}/missions/${m.id}`);
                    loadMissions();
                } catch (err: any) {
                    setDialog({
                        isOpen: true, title: 'Delete Failed', message: err.message, type: 'danger', isAlert: true,
                        onConfirm: () => setDialog(d => ({ ...d, isOpen: false }))
                    });
                }
            }
        });
    };

    const statusColor: Record<string, string> = {
        planned: 'badge-info',
        dispatched: 'badge-accent',
        running: 'badge-warning',
        completed: 'badge-success',
        failed: 'badge-danger',
    };

    if (loading) return <div style={{ color: 'var(--text-muted)', padding: 16 }}>Loading...</div>;

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {onCreateMission && (
                <button
                    className="btn btn-primary"
                    onClick={onCreateMission}
                    style={{ width: '100%', marginBottom: 4 }}
                >
                    🚁 New Mission
                </button>
            )}

            {missions.map(m => {
                const isSelected = m.id === selectedId;
                return (
                    <div
                        key={m.id}
                        className="glass-card"
                        style={{
                            padding: 12,
                            cursor: 'pointer',
                            border: isSelected ? '1px solid var(--accent)' : undefined,
                            boxShadow: isSelected ? '0 0 12px rgba(0,212,255,0.15)' : undefined,
                        }}
                        onClick={() => onSelect?.(m)}
                    >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                            <span className={`badge ${statusColor[m.status] || 'badge-muted'}`}>{m.status}</span>
                            <span style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'monospace' }}>
                                {m.id.substring(0, 8)}
                            </span>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                            {new Date(m.scheduled_at).toLocaleString()}
                        </div>
                        {(m.zone_id || m.hub_id) && (
                            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                                {m.zone_id && `Zone: ${m.zone_id.substring(0, 8)}…`}
                                {m.hub_id && ` · Hub: ${m.hub_id.substring(0, 8)}…`}
                            </div>
                        )}
                        {m.planned_route && (
                            <div style={{ fontSize: 11, color: 'var(--accent)', marginTop: 4 }}>📍 Has flight path</div>
                        )}
                        {m.execution_summary && (
                            <div style={{ fontSize: 11, color: '#10b981', marginTop: 2 }}>
                                ✅ {(m.execution_summary.distance_meters! / 1000).toFixed(1)} km · {Math.round(m.execution_summary.duration_seconds / 60)}min
                            </div>
                        )}

                        {/* Action buttons */}
                        <div style={{ display: 'flex', gap: 4, marginTop: 8 }}>
                            {m.status === 'planned' && (
                                <button
                                    className="btn btn-primary"
                                    style={{ flex: 1, padding: '4px 8px', fontSize: 11 }}
                                    onClick={(e) => handleStart(e, m)}
                                >
                                    ▶ Start
                                </button>
                            )}
                            {m.status === 'running' && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1 }}>
                                    <button
                                        className="btn btn-accent"
                                        style={{ width: '100%', padding: '4px 8px', fontSize: 11 }}
                                        onClick={(e) => { e.stopPropagation(); onViewStream?.(m); }}
                                    >
                                        🎥 View Stream
                                    </button>
                                    <button
                                        className="btn btn-ghost"
                                        style={{ width: '100%', padding: '4px 8px', fontSize: 11, color: '#f59e0b' }}
                                        onClick={(e) => handleCancel(e, m)}
                                    >
                                        ⏹ Cancel
                                    </button>
                                </div>
                            )}
                            {m.status === 'completed' && onViewReport && (
                                <button
                                    className="btn btn-ghost"
                                    style={{ flex: 1, padding: '4px 8px', fontSize: 11 }}
                                    onClick={(e) => { e.stopPropagation(); onViewReport(m.id); }}
                                >
                                    📊 Report
                                </button>
                            )}
                            <button
                                className="btn btn-ghost"
                                style={{ padding: '4px 8px', fontSize: 11, color: '#ef4444' }}
                                onClick={(e) => handleDelete(e, m)}
                            >
                                🗑
                            </button>
                        </div>
                    </div>
                );
            })}
            {missions.length === 0 && (
                <div style={{ color: 'var(--text-muted)', textAlign: 'center', padding: 20 }}>No missions found</div>
            )}

            <ConfirmDialog
                isOpen={dialog.isOpen}
                title={dialog.title}
                message={dialog.message}
                type={dialog.type}
                isAlert={dialog.isAlert}
                onConfirm={dialog.onConfirm}
                onCancel={() => setDialog(d => ({ ...d, isOpen: false }))}
            />
        </div>
    );
}

/* ---- Hubs Tab ---- */
function HubsTab({ onSelect, selectedId, onEdit }: { onSelect?: (h: Hub) => void; selectedId?: string; onEdit?: (h: Hub) => void }) {
    const [hubs, setHubs] = useState<Hub[]>([]);
    const [loading, setLoading] = useState(true);
    const [dialog, setDialog] = useState<{
        isOpen: boolean; title: string; message: string; type: 'danger' | 'warning' | 'info' | 'success';
        isAlert?: boolean; onConfirm: () => void;
    }>({ isOpen: false, title: '', message: '', type: 'info', onConfirm: () => { } });

    const loadHubs = async () => {
        try {
            const res = await apiGet<ListResp<Hub>>(`${ASSET_API}/assets/health?site_id=${SITE_ID}&type=drone&threshold_seconds=180&limit=100`);
            setHubs(res.items || []);
        } catch { /* */ }
        setLoading(false);
    };

    useEffect(() => { loadHubs(); }, []);

    const handleDeleteHub = (e: React.MouseEvent, h: Hub) => {
        e.stopPropagation();
        setDialog({
            isOpen: true, title: 'Delete Hub', message: `Are you sure you want to delete hub "${h.name}"? This action cannot be undone.`, type: 'danger',
            onConfirm: async () => {
                setDialog(d => ({ ...d, isOpen: false }));
                try {
                    await apiDelete(`${ASSET_API}/assets/${h.id}`);
                    loadHubs();
                } catch (err: any) {
                    setDialog({
                        isOpen: true, title: 'Delete Failed', message: err.message, type: 'danger', isAlert: true,
                        onConfirm: () => setDialog(d => ({ ...d, isOpen: false }))
                    });
                }
            }
        });
    };

    if (loading) return <div style={{ color: 'var(--text-muted)', padding: 16 }}>Loading...</div>;

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {hubs.map(h => {
                const isSelected = h.id === selectedId;
                return (
                    <div
                        key={h.id}
                        className="glass-card"
                        style={{
                            padding: 12,
                            cursor: 'pointer',
                            border: isSelected ? '1px solid var(--violet)' : undefined,
                            boxShadow: isSelected ? '0 0 12px rgba(139,92,246,0.15)' : undefined,
                        }}
                        onClick={() => onSelect?.(h)}
                    >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                            <span className={`dot ${h.online ? 'dot-online' : 'dot-offline'}`} />
                            <span style={{ fontWeight: 600, fontSize: 13 }}>🏠 {h.name}</span>
                            <span className={`badge ${h.status === 'active' ? 'badge-success' : h.status === 'repair' ? 'badge-warning' : 'badge-muted'}`} style={{ marginLeft: 'auto' }}>
                                {h.status === 'active' ? 'Ready' : h.status === 'repair' ? 'Maintenance' : 'Offline'}
                            </span>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                            {h.type} · {h.serial}
                        </div>
                        {h.location && (
                            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                                📍 Has location
                            </div>
                        )}
                        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 6, gap: 4 }}>
                            <button
                                className="btn btn-ghost"
                                style={{ padding: '3px 8px', fontSize: 11, color: 'var(--violet)' }}
                                onClick={(e) => { e.stopPropagation(); onEdit?.(h); }}
                            >
                                ✏️ Edit
                            </button>
                            <button
                                className="btn btn-ghost"
                                style={{ padding: '3px 8px', fontSize: 11, color: '#ef4444' }}
                                onClick={(e) => handleDeleteHub(e, h)}
                            >
                                🗑 Delete
                            </button>
                        </div>
                    </div>
                );
            })}
            {hubs.length === 0 && (
                <div style={{ color: 'var(--text-muted)', textAlign: 'center', padding: 20 }}>No hubs found</div>
            )}

            <ConfirmDialog
                isOpen={dialog.isOpen}
                title={dialog.title}
                message={dialog.message}
                type={dialog.type}
                isAlert={dialog.isAlert}
                onConfirm={dialog.onConfirm}
                onCancel={() => setDialog(d => ({ ...d, isOpen: false }))}
            />
        </div>
    );
}

/* ---- Alerts Tab ---- */
function AlertsTab({ onSelect }: { onSelect?: (a: Alert) => void }) {
    const [alerts, setAlerts] = useState<Alert[]>([]);
    const [loading, setLoading] = useState(true);
    const [dialog, setDialog] = useState<{
        isOpen: boolean; title: string; message: string; type: 'danger' | 'warning' | 'info' | 'success';
        isAlert?: boolean; onConfirm: () => void;
    }>({ isOpen: false, title: '', message: '', type: 'info', onConfirm: () => { } });

    const loadAlerts = async () => {
        try {
            const res = await apiGet<ListResp<Alert>>(`${ALERT_API}/alerts?site_id=${SITE_ID}&limit=50`);
            setAlerts(res.items || []);
        } catch { /* */ }
        setLoading(false);
    };

    useEffect(() => { loadAlerts(); }, []);

    const handleAck = async (e: React.MouseEvent, a: Alert) => {
        e.stopPropagation();
        try {
            await apiPost(`${ALERT_API}/alerts/${a.id}/ack`, { ack_by: 'operator' });
            loadAlerts();
        } catch (err: any) {
            setDialog({
                isOpen: true, title: 'Error', message: err.message, type: 'danger', isAlert: true,
                onConfirm: () => setDialog(d => ({ ...d, isOpen: false }))
            });
        }
    };

    const sevClass: Record<string, string> = {
        critical: 'badge-danger',
        warning: 'badge-warning',
        info: 'badge-info',
    };

    if (loading) return <div style={{ color: 'var(--text-muted)', padding: 16 }}>Loading...</div>;

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {alerts.map(a => (
                <div
                    key={a.id}
                    className="glass-card"
                    style={{
                        padding: 12,
                        cursor: onSelect ? 'pointer' : undefined,
                        borderLeft: `3px solid ${a.severity === 'critical' ? 'var(--danger)' : a.severity === 'warning' ? 'var(--warning)' : 'var(--info)'}`,
                        opacity: a.status === 'acknowledged' ? 0.5 : 1,
                    }}
                    onClick={() => onSelect?.(a)}
                >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                        <span className={`badge ${sevClass[a.severity] || 'badge-muted'}`}>{a.severity}</span>
                        <span className={`badge ${a.status === 'open' ? 'badge-danger' : 'badge-muted'}`}>{a.status}</span>
                    </div>
                    <div style={{ fontSize: 13 }}>{a.message}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                        {new Date(a.created_at).toLocaleString()}
                    </div>
                    {a.status === 'open' && (
                        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 6 }}>
                            <button
                                className="btn btn-ghost"
                                style={{ padding: '3px 10px', fontSize: 11, color: '#10b981' }}
                                onClick={(e) => handleAck(e, a)}
                            >
                                ✓ Acknowledge
                            </button>
                        </div>
                    )}
                </div>
            ))}
            {alerts.length === 0 && (
                <div style={{ color: 'var(--text-muted)', textAlign: 'center', padding: 20 }}>No alerts</div>
            )}

            <ConfirmDialog
                isOpen={dialog.isOpen}
                title={dialog.title}
                message={dialog.message}
                type={dialog.type}
                isAlert={dialog.isAlert}
                onConfirm={dialog.onConfirm}
                onCancel={() => setDialog(d => ({ ...d, isOpen: false }))}
            />
        </div>
    );
}

/* ---- Zones Tab ---- */
function ZonesTab({ onSelect, selectedId }: { onSelect?: (z: Zone) => void; selectedId?: string }) {
    const [zones, setZones] = useState<Zone[]>([]);
    const [loading, setLoading] = useState(true);
    const [dialog, setDialog] = useState<{
        isOpen: boolean; title: string; message: string; type: 'danger' | 'warning' | 'info' | 'success';
        isAlert?: boolean; onConfirm: () => void;
    }>({ isOpen: false, title: '', message: '', type: 'info', onConfirm: () => { } });

    const loadZones = async () => {
        try {
            const res = await apiGet<ListResp<Zone>>(`${ASSET_API}/zones?site_id=${SITE_ID}&limit=100`);
            setZones(res.items || []);
        } catch { /* */ }
        setLoading(false);
    };

    useEffect(() => { loadZones(); }, []);

    const handleDeleteZone = (e: React.MouseEvent, z: Zone) => {
        e.stopPropagation();
        setDialog({
            isOpen: true, title: 'Delete Zone', message: `Are you sure you want to delete zone "${z.name}"? This action cannot be undone.`, type: 'danger',
            onConfirm: async () => {
                setDialog(d => ({ ...d, isOpen: false }));
                try {
                    await apiDelete(`${ASSET_API}/zones/${z.id}`);
                    loadZones();
                } catch (err: any) {
                    setDialog({
                        isOpen: true, title: 'Delete Failed', message: err.message, type: 'danger', isAlert: true,
                        onConfirm: () => setDialog(d => ({ ...d, isOpen: false }))
                    });
                }
            }
        });
    };

    const kindColor: Record<string, string> = {
        monitoring: 'badge-info',
        critical: 'badge-danger',
        no_fly: 'badge-warning',
        corridor: 'badge-accent',
    };

    if (loading) return <div style={{ color: 'var(--text-muted)', padding: 16 }}>Loading...</div>;

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {zones.map(z => {
                const isSelected = z.id === selectedId;
                return (
                    <div
                        key={z.id}
                        className="glass-card"
                        style={{
                            padding: 12,
                            cursor: 'pointer',
                            border: isSelected ? '1px solid var(--accent)' : undefined,
                            boxShadow: isSelected ? '0 0 12px rgba(0,212,255,0.15)' : undefined,
                        }}
                        onClick={() => onSelect?.(z)}
                    >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                            <span style={{ fontWeight: 600, fontSize: 13 }}>{z.name}</span>
                            <span className={`badge ${kindColor[z.kind] || 'badge-muted'}`}>{z.kind}</span>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                            Priority: {z.priority}
                        </div>
                        {z.schedule && (
                            <div style={{ fontSize: 11, color: '#3b82f6', marginTop: 4 }}>
                                📅 {z.schedule.frequency.replace('_', ' ')} at {z.schedule.times_of_day.join(', ')}
                            </div>
                        )}
                        {z.tags && z.tags.length > 0 && (
                            <div style={{ display: 'flex', gap: 4, marginTop: 6, flexWrap: 'wrap' }}>
                                {z.tags.map(tag => (
                                    <span key={tag} style={{
                                        fontSize: 10,
                                        padding: '2px 8px',
                                        borderRadius: 99,
                                        background: 'rgba(255,255,255,0.06)',
                                        color: 'var(--text-muted)',
                                    }}>{tag}</span>
                                ))}
                            </div>
                        )}
                        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 6 }}>
                            <button
                                className="btn btn-ghost"
                                style={{ padding: '3px 8px', fontSize: 11, color: '#ef4444' }}
                                onClick={(e) => handleDeleteZone(e, z)}
                            >
                                🗑 Delete
                            </button>
                        </div>
                    </div>
                );
            })}
            {zones.length === 0 && (
                <div style={{ color: 'var(--text-muted)', textAlign: 'center', padding: 20 }}>No zones found</div>
            )}

            <ConfirmDialog
                isOpen={dialog.isOpen}
                title={dialog.title}
                message={dialog.message}
                type={dialog.type}
                isAlert={dialog.isAlert}
                onConfirm={dialog.onConfirm}
                onCancel={() => setDialog(d => ({ ...d, isOpen: false }))}
            />
        </div>
    );
}
