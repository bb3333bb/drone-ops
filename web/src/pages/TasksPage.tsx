import { useEffect, useMemo, useState } from "react";
import { apiGet, apiPost } from "../api/http";
import { MISSION_API, PLANNING_API, SITE_ID } from "../api/clients";
import type { ListResp, Task, Mission } from "../api/types";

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

export default function TasksPage() {
    const [tasks, setTasks] = useState<Task[]>([]);
    const [status, setStatus] = useState<string>("pending");
    const [days, setDays] = useState<number>(3);
    const [selected, setSelected] = useState<Record<string, boolean>>({});
    const [assetId, setAssetId] = useState<string>("");
    const [err, setErr] = useState<string>("");
    const [msg, setMsg] = useState<string>("");

    const url = useMemo(() => {
        const qs = new URLSearchParams();
        qs.set("site_id", SITE_ID);
        if (status) qs.set("status", status);
        qs.set("from", isoStartOfTodayUTC());
        qs.set("to", isoPlusDaysUTC(days));
        qs.set("limit", "500");
        return `${PLANNING_API}/tasks?${qs.toString()}`;
    }, [status, days]);

    async function load() {
        setErr(""); setMsg("");
        try {
            const res = await apiGet<ListResp<Task>>(url);
            setTasks(res.items || []);
            setSelected({});
        } catch (e: any) {
            setErr(e.message || String(e));
        }
    }

    async function generate() {
        setErr(""); setMsg("");
        try {
            const res = await apiPost<{ created: number }>(`${PLANNING_API}/tasks/generate?days=${days}`, {});
            setMsg(`Generated: ${res.created}`);
            await load();
        } catch (e: any) {
            setErr(e.message || String(e));
        }
    }

    function toggle(id: string) {
        setSelected((prev) => ({ ...prev, [id]: !prev[id] }));
    }

    async function createMission() {
        setErr(""); setMsg("");
        const taskIds = Object.keys(selected).filter((k) => selected[k]);
        if (taskIds.length === 0) {
            setErr("Select at least 1 task");
            return;
        }
        try {
            const created = await apiPost<Mission>(`${MISSION_API}/missions/from-tasks`, {
                site_id: SITE_ID,
                task_ids: taskIds,
                asset_id: assetId || undefined,
            });
            setMsg(`Mission created: ${created.id}`);
            setSelected({});
        } catch (e: any) {
            setErr(e.message || String(e));
        }
    }

    useEffect(() => { load(); }, [url]);

    const selectedCount = Object.values(selected).filter(Boolean).length;

    return (
        <div style={{ padding: 16 }}>
            <h2>Tasks</h2>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginBottom: 12 }}>
                <div>site_id: <b>{SITE_ID}</b></div>

                <label>Status:</label>
                <select value={status} onChange={(e) => setStatus(e.target.value)}>
                    <option value="">(all)</option>
                    <option value="pending">pending</option>
                    <option value="scheduled">scheduled</option>
                    <option value="done">done</option>
                    <option value="overdue">overdue</option>
                </select>

                <label>Horizon days:</label>
                <input type="number" min={1} max={30} value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ width: 80 }} />

                <button onClick={load}>Refresh</button>
                <button onClick={generate}>Generate tasks</button>

                <div style={{ marginLeft: "auto", display: "flex", gap: 8, alignItems: "center" }}>
                    <input
                        placeholder="asset_id (optional)"
                        value={assetId}
                        onChange={(e) => setAssetId(e.target.value)}
                        style={{ width: 220 }}
                    />
                    <button onClick={createMission} disabled={selectedCount === 0}>
                        Create mission from selected ({selectedCount})
                    </button>
                </div>
            </div>

            {err && <div style={{ color: "crimson", marginBottom: 12 }}>{err}</div>}
            {msg && <div style={{ color: "green", marginBottom: 12 }}>{msg}</div>}

            <table width="100%" cellPadding={8} style={{ borderCollapse: "collapse" }}>
                <thead>
                    <tr style={{ textAlign: "left", borderBottom: "1px solid #ddd" }}>
                        <th></th>
                        <th>DueAt</th>
                        <th>Window</th>
                        <th>Status</th>
                        <th>ZoneID</th>
                        <th>TaskID</th>
                    </tr>
                </thead>
                <tbody>
                    {tasks.map((t) => (
                        <tr key={t.id} style={{ borderBottom: "1px solid #f0f0f0" }}>
                            <td>
                                <input type="checkbox" checked={!!selected[t.id]} onChange={() => toggle(t.id)} />
                            </td>
                            <td>{new Date(t.due_at).toLocaleString()}</td>
                            <td>{t.window}</td>
                            <td>{t.status}{t.mission_id ? ` (mission:${t.mission_id})` : ""}</td>
                            <td style={{ fontFamily: "monospace", fontSize: 12 }}>{t.zone_id}</td>
                            <td style={{ fontFamily: "monospace", fontSize: 12 }}>{t.id}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
