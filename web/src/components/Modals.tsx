import { useState, useEffect } from 'react';
import type { MonitorSchedule } from '../api/types';

interface ModalProps {
    open: boolean;
    onClose: () => void;
    title: string;
    children: React.ReactNode;
}

export function Modal({ open, onClose, title, children }: ModalProps) {
    if (!open) return null;
    return (
        <div
            style={{
                position: 'fixed',
                inset: 0,
                zIndex: 2000,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'rgba(0,0,0,0.6)',
                backdropFilter: 'blur(4px)',
            }}
            onClick={onClose}
        >
            <div
                className="glass-card animate-fade-in"
                style={{
                    minWidth: 380,
                    maxWidth: 520,
                    padding: 24,
                    background: 'var(--bg-surface)',
                    maxHeight: '85vh',
                    overflowY: 'auto',
                }}
                onClick={e => e.stopPropagation()}
            >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                    <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>{title}</h3>
                    <button className="btn-icon" onClick={onClose}>✕</button>
                </div>
                {children}
            </div>
        </div>
    );
}

const fieldLabel: React.CSSProperties = { display: 'block', fontSize: 12, color: 'var(--text-secondary)', marginBottom: 4 };
const fieldInput: React.CSSProperties = { width: '100%' };

/* ── Create Zone Modal ── */
interface CreateZoneModalProps {
    open: boolean;
    onClose: () => void;
    onSubmit: (data: { name: string; kind: string; priority: number; tags: string[]; schedule?: MonitorSchedule }) => void;
}

export function CreateZoneModal({ open, onClose, onSubmit }: CreateZoneModalProps) {
    const [name, setName] = useState('');
    const [kind, setKind] = useState('monitoring');
    const [priority, setPriority] = useState(10);
    const [tags, setTags] = useState('');
    const [frequency, setFrequency] = useState('once_daily');
    const [time1, setTime1] = useState('08:00');
    const [time2, setTime2] = useState('14:00');

    const handleSubmit = () => {
        if (!name.trim()) return;
        const times = frequency === 'twice_daily' ? [time1, time2] : [time1];
        onSubmit({
            name: name.trim(),
            kind,
            priority,
            tags: tags.split(',').map(s => s.trim()).filter(Boolean),
            schedule: kind === 'monitoring' ? { frequency, times_of_day: times } : undefined,
        });
        setName('');
        setTags('');
    };

    return (
        <Modal open={open} onClose={onClose} title="Create Zone">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div>
                    <label style={fieldLabel}>Name *</label>
                    <input
                        value={name}
                        onChange={e => setName(e.target.value)}
                        placeholder="e.g. Industrial Area A"
                        style={fieldInput}
                        autoFocus
                    />
                </div>
                <div>
                    <label style={fieldLabel}>Kind</label>
                    <select value={kind} onChange={e => setKind(e.target.value)} style={fieldInput}>
                        <option value="monitoring">Monitoring</option>
                        <option value="critical">Critical</option>
                        <option value="no_fly">No-Fly Zone</option>
                        <option value="corridor">Corridor</option>
                    </select>
                </div>
                <div>
                    <label style={fieldLabel}>Priority</label>
                    <input type="number" value={priority} onChange={e => setPriority(Number(e.target.value))} style={fieldInput} />
                </div>
                <div>
                    <label style={fieldLabel}>Tags (comma separated)</label>
                    <input value={tags} onChange={e => setTags(e.target.value)} placeholder="camera, port" style={fieldInput} />
                </div>

                {/* Monitoring schedule */}
                {kind === 'monitoring' && (
                    <div style={{
                        padding: 12,
                        borderRadius: 'var(--radius-md)',
                        background: 'rgba(59,130,246,0.08)',
                        border: '1px solid rgba(59,130,246,0.2)',
                    }}>
                        <div style={{ fontSize: 12, fontWeight: 600, color: '#3b82f6', marginBottom: 10 }}>
                            📅 Monitoring Schedule
                        </div>
                        <div style={{ marginBottom: 8 }}>
                            <label style={fieldLabel}>Frequency</label>
                            <select value={frequency} onChange={e => setFrequency(e.target.value)} style={fieldInput}>
                                <option value="once_daily">Once a day</option>
                                <option value="twice_daily">Twice a day</option>
                            </select>
                        </div>
                        <div style={{ display: 'flex', gap: 8 }}>
                            <div style={{ flex: 1 }}>
                                <label style={fieldLabel}>
                                    {frequency === 'twice_daily' ? 'Time #1' : 'Monitor Time'}
                                </label>
                                <input type="time" value={time1} onChange={e => setTime1(e.target.value)} style={fieldInput} />
                            </div>
                            {frequency === 'twice_daily' && (
                                <div style={{ flex: 1 }}>
                                    <label style={fieldLabel}>Time #2</label>
                                    <input type="time" value={time2} onChange={e => setTime2(e.target.value)} style={fieldInput} />
                                </div>
                            )}
                        </div>
                    </div>
                )}

                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                    <button className="btn btn-primary" onClick={handleSubmit} style={{ flex: 1 }}>Create Zone</button>
                    <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
                </div>
            </div>
        </Modal>
    );
}

/* ── Create Hub Modal ── */
interface CreateHubModalProps {
    open: boolean;
    onClose: () => void;
    onSubmit: (data: { name: string; type: string; serial: string; status: string; stream_url?: string }) => void;
}

export function CreateHubModal({ open, onClose, onSubmit }: CreateHubModalProps) {
    const [name, setName] = useState('');
    const [type, setType] = useState('drone');
    const [serial, setSerial] = useState('');
    const [status, setStatus] = useState('active');
    const [streamUrl, setStreamUrl] = useState('');

    const handleSubmit = () => {
        if (!name.trim()) return;
        onSubmit({
            name: name.trim(),
            type,
            serial: serial.trim() || `SN-${Date.now()}`,
            status,
            stream_url: streamUrl.trim() || undefined,
        });
        setName('');
        setSerial('');
        setStreamUrl('');
    };

    return (
        <Modal open={open} onClose={onClose} title="🏠 Place Hub">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div>
                    <label style={fieldLabel}>Hub Name *</label>
                    <input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Hub Alpha" style={fieldInput} autoFocus />
                </div>
                <div>
                    <label style={fieldLabel}>Type</label>
                    <select value={type} onChange={e => setType(e.target.value)} style={fieldInput}>
                        <option value="drone">Drone Hub</option>
                        <option value="station">Base Station</option>
                    </select>
                </div>
                <div>
                    <label style={fieldLabel}>Serial Number</label>
                    <input value={serial} onChange={e => setSerial(e.target.value)} placeholder="Auto-generated if empty" style={fieldInput} />
                </div>
                <div>
                    <label style={fieldLabel}>Camera Stream URL (RTMP/FLV/HLS)</label>
                    <input
                        value={streamUrl}
                        onChange={e => setStreamUrl(e.target.value)}
                        placeholder="rtmp://localhost/live/livestream"
                        style={fieldInput}
                    />
                </div>
                <div>
                    <label style={fieldLabel}>Drone Status</label>
                    <div style={{ display: 'flex', gap: 8 }}>
                        {[
                            { val: 'active', label: '🟢 Ready', color: '#10b981' },
                            { val: 'inactive', label: '🔴 Offline', color: '#ef4444' },
                            { val: 'repair', label: '🟡 Maintenance', color: '#f59e0b' },
                        ].map(opt => (
                            <button
                                key={opt.val}
                                onClick={() => setStatus(opt.val)}
                                style={{
                                    flex: 1,
                                    padding: '8px 4px',
                                    borderRadius: 'var(--radius-sm)',
                                    fontSize: 12,
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                    border: status === opt.val
                                        ? `2px solid ${opt.color}`
                                        : '2px solid var(--border)',
                                    background: status === opt.val
                                        ? `${opt.color}15`
                                        : 'transparent',
                                    color: status === opt.val ? opt.color : 'var(--text-muted)',
                                }}
                            >
                                {opt.label}
                            </button>
                        ))}
                    </div>
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                    <button className="btn btn-primary" onClick={handleSubmit} style={{ flex: 1 }}>Create Hub</button>
                    <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
                </div>
            </div>
        </Modal>
    );
}

/* ── Edit Hub Modal ── */
interface EditHubModalProps {
    open: boolean;
    onClose: () => void;
    hub: import('../api/types').Hub | null;
    onSubmit: (id: string, data: { name: string; type: string; serial: string; status: string; stream_url?: string }) => void;
}

export function EditHubModal({ open, onClose, hub, onSubmit }: EditHubModalProps) {
    const [name, setName] = useState('');
    const [type, setType] = useState('drone');
    const [serial, setSerial] = useState('');
    const [status, setStatus] = useState('active');
    const [streamUrl, setStreamUrl] = useState('');

    useEffect(() => {
        if (hub && open) {
            setName(hub.name || '');
            setType(hub.type || 'drone');
            setSerial(hub.serial || '');
            setStatus(hub.status || 'active');
            setStreamUrl(hub.stream_url || '');
        }
    }, [hub, open]);

    const handleSubmit = () => {
        if (!hub || !name.trim()) return;
        onSubmit(hub.id, {
            name: name.trim(),
            type,
            serial: serial.trim(),
            status,
            stream_url: streamUrl.trim() || undefined,
        });
    };

    return (
        <Modal open={open} onClose={onClose} title="✏️ Edit Hub">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div>
                    <label style={fieldLabel}>Hub Name *</label>
                    <input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Hub Alpha" style={fieldInput} autoFocus />
                </div>
                <div>
                    <label style={fieldLabel}>Type</label>
                    <select value={type} onChange={e => setType(e.target.value)} style={fieldInput}>
                        <option value="drone">Drone Hub</option>
                        <option value="station">Base Station</option>
                    </select>
                </div>
                <div>
                    <label style={fieldLabel}>Serial Number</label>
                    <input value={serial} onChange={e => setSerial(e.target.value)} placeholder="SN-12345" style={fieldInput} />
                </div>
                <div>
                    <label style={fieldLabel}>Camera Stream URL (RTMP/FLV/HLS)</label>
                    <input
                        value={streamUrl}
                        onChange={e => setStreamUrl(e.target.value)}
                        placeholder="rtmp://localhost/live/livestream"
                        style={fieldInput}
                    />
                </div>
                <div>
                    <label style={fieldLabel}>Drone Status</label>
                    <div style={{ display: 'flex', gap: 8 }}>
                        {[
                            { val: 'active', label: 'Ready', color: '#10b981' },
                            { val: 'inactive', label: 'Offline', color: '#ef4444' },
                            { val: 'repair', label: 'Maint.', color: '#f59e0b' },
                        ].map(opt => (
                            <button
                                key={opt.val}
                                onClick={() => setStatus(opt.val)}
                                style={{
                                    flex: 1,
                                    padding: '8px 4px',
                                    borderRadius: 'var(--radius-sm)',
                                    fontSize: 12,
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                    border: status === opt.val
                                        ? `2px solid ${opt.color}`
                                        : '2px solid var(--border)',
                                    background: status === opt.val
                                        ? `${opt.color}15`
                                        : 'transparent',
                                    color: status === opt.val ? opt.color : 'var(--text-muted)',
                                }}
                            >
                                {opt.label}
                            </button>
                        ))}
                    </div>
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                    <button className="btn btn-primary" onClick={handleSubmit} style={{ flex: 1 }}>Save Changes</button>
                    <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
                </div>
            </div>
        </Modal>
    );
}

/* ── Flight Path Info Modal ── */
interface FlightPathInfoProps {
    open: boolean;
    onClose: () => void;
    pointCount: number;
    totalDistance: string;
    onSave: () => void;
    onCopy?: () => void;
}

export function FlightPathInfo({ open, onClose, pointCount, totalDistance, onSave, onCopy }: FlightPathInfoProps) {
    if (!open) return null;
    return (
        <Modal open={open} onClose={onClose} title="✈️ Flight Path Drawn">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                    <strong>{pointCount}</strong> waypoints · <strong>{totalDistance}</strong> total distance
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                    Save this path to keep it visible on the map, or copy the coordinates for mission planning.
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                    <button className="btn btn-primary" onClick={onSave} style={{ flex: 1 }}>
                        💾 Save to Map
                    </button>
                    {onCopy && (
                        <button className="btn btn-ghost" onClick={onCopy}>
                            📋 Copy
                        </button>
                    )}
                    <button className="btn btn-ghost" onClick={onClose}>Discard</button>
                </div>
            </div>
        </Modal>
    );
}
