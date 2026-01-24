import { useEffect, useMemo, useState } from "react";
import { apiGet, apiPut } from "../api/http";
import { MISSION_API, SITE_ID } from "../api/clients";
import type { ListResp, Mission } from "../api/types";

function isoStartOfTodayUTC() {
    const now = new Date();
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0));
    return d.toISOString();
}
function isoPlusDaysUTC(days: number) {
    const now = new Date();
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + days, 0, 0, 0));
    return d.toISOString();
}

export default function MissionsPage() {
    const [missions, setMissions] = useState<Mission[]>([]);
    const [status, setStatus] = useState<string>("");
    const [days, setDays] = useState<number>(7);
    const [err, setErr] = useState<string>("");
    const [msg, setMsg] = useState<string>("");

    const url = useMemo(() => {
        const qs = new URLSearchParams();
        qs.set("site_id", SITE_ID);
        if (status) qs.set("status", status);
        qs.set("from", isoStartOfTodayUTC());
        qs.set("to", isoPlusDaysUTC(days));
        qs.set("limit", "200");
        return `${MISSION_API}/missions?${qs.toString()}`;
    }, [status, days]);

    async function load() {
        setErr(""); setMsg("");
        try {
            const res = await apiGet<ListResp<Mission>>(url);
            setMissions(res.items || []);
        } catch (e: any) {
            setErr(e.message || String(e));
        }
    }

    async function setMissionStatus(id: string, st: string) {
        setErr(""); setMsg("");
        try {
            const updated = await apiPut<Mission>(`${MISSION_API}/missions/${id}/status`, { status: st });
            setMsg(`Updated: ${updated.id} -> ${updated.status}`);
            await load();
        } catch (e: any) {
            setErr(e.message || String(e));
        }
    }

    useEffect(() => { load(); }, [url]);

    return (
        <div style={{ padding: 16 }}>
            <h2>Missions</h2>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginBottom: 12 }}>
                <div>site_id: <b>{SITE_ID}</b></div>

                <label>Status:</label>
                <select value={status} onChange={(e) => setStatus(e.target.value)}>
                    <option value="">(all)</option>
                    <option value="planned">planned</option>
                    <option value="dispatched">dispatched</option>
                    <option value="running">running</option>
                    <option value="completed">completed</option>
                    <option value="failed">failed</option>
                </select>

                <label>Days:</label>
                <input type="number" min={1} max={60} value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ width: 80 }} />
                <button onClick={load}>Refresh</button>
            </div>

            {err && <div style={{ color: "crimson", marginBottom: 12 }}>{err}</div>}
            {msg && <div style={{ color: "green", marginBottom: 12 }}>{msg}</div>}

            <table width="100%" cellPadding={8} style={{ borderCollapse: "collapse" }}>
                <thead>
                    <tr style={{ textAlign: "left", borderBottom: "1px solid #ddd" }}>
                        <th>ScheduledAt</th>
                        <th>Status</th>
                        <th>Asset</th>
                        <th>Tasks</th>
                        <th>Execution</th>
                        <th>Actions</th>
                        <th>ID</th>
                    </tr>
                </thead>
                <tbody>
                    {missions.map((m) => (
                        <tr key={m.id} style={{ borderBottom: "1px solid #f0f0f0" }}>
                            <td>{new Date(m.scheduled_at).toLocaleString()}</td>
                            <td>{m.status}</td>
                            <td>{m.asset_id || "-"}</td>
                            <td>{m.task_ids.length}</td>
                            <td>
                                {m.flight_id ? (
                                    <div style={{ fontSize: 12 }}>
                                        <div>FID: {m.flight_id.substring(0, 8)}...</div>
                                        {m.actual_started_at && <div>Start: {new Date(m.actual_started_at).toLocaleTimeString()}</div>}
                                        {m.execution_summary && (
                                            <div>
                                                {m.execution_summary.duration_seconds}s, {m.execution_summary.points_count} pts
                                            </div>
                                        )}
                                    </div>
                                ) : "-"}
                            </td>
                            <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                                <button onClick={() => setMissionStatus(m.id, "dispatched")}>dispatched</button>
                                <button onClick={() => setMissionStatus(m.id, "running")}>running</button>
                                <button onClick={() => setMissionStatus(m.id, "completed")}>completed</button>
                                <button onClick={() => setMissionStatus(m.id, "failed")}>failed</button>
                            </td>
                            <td style={{ fontFamily: "monospace", fontSize: 12 }}>{m.id}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
