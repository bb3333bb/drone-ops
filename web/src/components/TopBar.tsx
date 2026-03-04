import { useEffect, useState } from 'react';
import { apiGet } from '../api/http';
import { MISSION_API, ASSET_API, ALERT_API, PLANNING_API, SITE_ID } from '../api/clients';
import type { Mission, Asset, Alert, ListResp } from '../api/types';

interface TopBarProps {
    onTogglePanel: () => void;
    panelOpen: boolean;
}

export default function TopBar({ onTogglePanel, panelOpen }: TopBarProps) {
    const [kpis, setKpis] = useState({
        activeMissions: 0,
        onlineDrones: 0,
        totalDrones: 0,
        pendingTasks: 0,
        openAlerts: 0,
    });

    useEffect(() => {
        const load = async () => {
            try {
                const [missions, assets, alerts, tasks] = await Promise.allSettled([
                    apiGet<ListResp<Mission>>(`${MISSION_API}/missions?site_id=${SITE_ID}&limit=200`),
                    apiGet<ListResp<Asset>>(`${ASSET_API}/assets/health?site_id=${SITE_ID}&type=drone&threshold_seconds=180&limit=100`),
                    apiGet<ListResp<Alert>>(`${ALERT_API}/alerts?site_id=${SITE_ID}&status=open&limit=100`),
                    apiGet<ListResp<any>>(`${PLANNING_API}/tasks?site_id=${SITE_ID}&status=pending&limit=500`),
                ]);

                const ms = missions.status === 'fulfilled' ? missions.value.items || [] : [];
                const as = assets.status === 'fulfilled' ? assets.value.items || [] : [];
                const al = alerts.status === 'fulfilled' ? alerts.value.items || [] : [];
                const ts = tasks.status === 'fulfilled' ? tasks.value.items || [] : [];

                setKpis({
                    activeMissions: ms.filter(m => m.status === 'running' || m.status === 'dispatched').length,
                    onlineDrones: as.filter(a => a.online).length,
                    totalDrones: as.length,
                    pendingTasks: ts.length,
                    openAlerts: al.length,
                });
            } catch { /* silent */ }
        };
        load();
        const interval = setInterval(load, 30000);
        return () => clearInterval(interval);
    }, []);

    return (
        <header style={{
            height: 'var(--topbar-h)',
            display: 'flex',
            alignItems: 'center',
            padding: '0 16px',
            background: 'var(--bg-surface)',
            borderBottom: '1px solid var(--border)',
            gap: 16,
            zIndex: 100,
            position: 'relative',
        }}>
            {/* Logo */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginRight: 8 }}>
                <span style={{ fontSize: 20 }}>🛩️</span>
                <span style={{ fontWeight: 700, fontSize: 16, color: 'var(--accent)', letterSpacing: '-0.5px' }}>
                    DroneOps
                </span>
            </div>

            {/* Divider */}
            <div style={{ width: 1, height: 24, background: 'var(--border)' }} />

            {/* KPI Pills */}
            <div style={{ display: 'flex', gap: 8, flex: 1 }}>
                <KpiPill icon="🎯" label="Active" value={kpis.activeMissions} color="var(--accent)" />
                <KpiPill icon="🛩️" label="Drones" value={`${kpis.onlineDrones}/${kpis.totalDrones}`} color="var(--success)" />
                <KpiPill icon="⏳" label="Tasks" value={kpis.pendingTasks} color="var(--warning)" />
                <KpiPill icon="🔔" label="Alerts" value={kpis.openAlerts} color={kpis.openAlerts > 0 ? 'var(--danger)' : 'var(--text-muted)'} />
            </div>

            {/* Site badge */}
            <div className="badge badge-muted" style={{ fontSize: 11 }}>
                📍 {SITE_ID}
            </div>

            {/* Panel Toggle */}
            <button
                className="btn-icon"
                onClick={onTogglePanel}
                title={panelOpen ? 'Close panel' : 'Open panel'}
                style={panelOpen ? { background: 'var(--accent-dim)', color: 'var(--accent)' } : {}}
            >
                ☰
            </button>
        </header>
    );
}

function KpiPill({ icon, label, value, color }: { icon: string; label: string; value: number | string; color: string }) {
    return (
        <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '4px 12px',
            borderRadius: 99,
            background: 'rgba(255,255,255,0.04)',
            border: '1px solid var(--border)',
            fontSize: 12,
            whiteSpace: 'nowrap',
        }}>
            <span>{icon}</span>
            <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
            <span style={{ fontWeight: 700, color }}>{value}</span>
        </div>
    );
}
