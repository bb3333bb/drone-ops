import { Modal } from './Modals';
import type { MissionReport } from '../api/types';

interface Props {
    open: boolean;
    onClose: () => void;
    report: MissionReport | null;
    loading?: boolean;
}

const fmtTime = (iso: string) => {
    try { return new Date(iso).toLocaleString(); } catch { return iso; }
};

const fmtDuration = (sec: number) => {
    if (sec < 60) return `${sec.toFixed(0)}s`;
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    return `${m}m ${s}s`;
};

const fmtDist = (m: number) => m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${m.toFixed(0)} m`;

const eventIcon: Record<string, string> = {
    takeoff: '🛫',
    enter_zone: '📍',
    waypoint: '📌',
    photo: '📸',
    exit_zone: '📍',
    land: '🛬',
};

export function MissionReportModal({ open, onClose, report, loading }: Props) {
    if (!open) return null;

    return (
        <Modal open={open} onClose={onClose} title="📊 Mission Report">
            {loading && (
                <div style={{ color: 'var(--text-muted)', padding: 20, textAlign: 'center' }}>
                    Loading report...
                </div>
            )}
            {!loading && !report && (
                <div style={{ color: 'var(--text-muted)', padding: 20, textAlign: 'center' }}>
                    No report available yet. Mission may still be running.
                </div>
            )}
            {!loading && report && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    {/* Summary stats */}
                    <div style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 1fr 1fr',
                        gap: 8,
                    }}>
                        {[
                            { label: 'Status', value: report.status, color: report.status === 'success' ? '#10b981' : '#ef4444' },
                            { label: 'Duration', value: fmtDuration(report.execution_time_sec), color: '#00d4ff' },
                            { label: 'Distance', value: fmtDist(report.distance_meters), color: '#f59e0b' },
                        ].map((s, i) => (
                            <div key={i} style={{
                                background: 'rgba(255,255,255,0.03)',
                                padding: '10px 8px',
                                borderRadius: 'var(--radius-sm)',
                                textAlign: 'center',
                            }}>
                                <div style={{ fontSize: 10, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: 0.5 }}>
                                    {s.label}
                                </div>
                                <div style={{ fontSize: 16, fontWeight: 700, color: s.color, marginTop: 2 }}>
                                    {s.value}
                                </div>
                            </div>
                        ))}
                    </div>

                    {/* Time info */}
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <div>🕐 Start: <strong>{fmtTime(report.start_time)}</strong></div>
                        <div>🕐 End: <strong>{fmtTime(report.end_time)}</strong></div>
                    </div>

                    {/* Event timeline */}
                    <div>
                        <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8 }}>
                            🕑 Event Timeline ({report.events.length} events)
                        </div>
                        <div style={{
                            maxHeight: 200, overflowY: 'auto',
                            display: 'flex', flexDirection: 'column', gap: 4,
                        }}>
                            {report.events.map((evt, i) => (
                                <div key={i} style={{
                                    display: 'flex', alignItems: 'flex-start', gap: 8,
                                    fontSize: 12, padding: '4px 0',
                                    borderLeft: '2px solid rgba(255,255,255,0.1)',
                                    paddingLeft: 10,
                                }}>
                                    <span style={{ fontSize: 14, flexShrink: 0 }}>
                                        {eventIcon[evt.type] || '📌'}
                                    </span>
                                    <div style={{ flex: 1 }}>
                                        <div style={{ color: 'var(--text-primary)' }}>{evt.message}</div>
                                        <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                                            {fmtTime(evt.timestamp)}
                                            {evt.location && ` · [${evt.location[0]?.toFixed(4)}, ${evt.location[1]?.toFixed(4)}]`}
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Images */}
                    {report.images.length > 0 && (
                        <div>
                            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8 }}>
                                📸 Captured Images ({report.images.length})
                            </div>
                            <div style={{
                                display: 'grid',
                                gridTemplateColumns: 'repeat(2, 1fr)',
                                gap: 8,
                            }}>
                                {report.images.map((img, i) => (
                                    <div key={i} style={{
                                        borderRadius: 'var(--radius-sm)',
                                        overflow: 'hidden',
                                        background: 'rgba(255,255,255,0.03)',
                                    }}>
                                        <img
                                            src={img.url}
                                            alt={img.label}
                                            style={{ width: '100%', height: 100, objectFit: 'cover', display: 'block' }}
                                        />
                                        <div style={{ padding: '4px 8px', fontSize: 10, color: 'var(--text-muted)' }}>
                                            {img.label}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    <button className="btn btn-ghost" onClick={onClose} style={{ marginTop: 4 }}>
                        Close
                    </button>
                </div>
            )}
        </Modal>
    );
}
