import { useEffect, useMemo, useState } from "react";
import { apiGet, apiPost } from "../api/http";
import { ALERT_API, SITE_ID } from "../api/clients";
import type { Alert, ListResp } from "../api/types";

export default function AlertsPage() {
    const [alerts, setAlerts] = useState<Alert[]>([]);
    const [status, setStatus] = useState<string>("open");
    const [err, setErr] = useState<string>("");
    const [msg, setMsg] = useState<string>("");

    const url = useMemo(() => {
        const qs = new URLSearchParams();
        qs.set("site_id", SITE_ID);
        if (status) qs.set("status", status);
        qs.set("limit", "200");
        return `${ALERT_API}/alerts?${qs.toString()}`;
    }, [status]);

    async function load() {
        setErr(""); setMsg("");
        try {
            const res = await apiGet<ListResp<Alert>>(url);
            setAlerts(res.items || []);
        } catch (e: any) {
            setErr(e.message || String(e));
        }
    }

    async function ack(id: string) {
        setErr(""); setMsg("");
        try {
            await apiPost(`${ALERT_API}/alerts/${id}/ack`, { ack_by: "operator" });
            setMsg(`Acked ${id}`);
            await load();
        } catch (e: any) {
            setErr(e.message || String(e));
        }
    }

    useEffect(() => { load(); }, [url]);

    return (
        <div style={{ padding: 16 }}>
            <h2>Alerts</h2>

            <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 12 }}>
                <div>site_id: <b>{SITE_ID}</b></div>
                <label>Status:</label>
                <select value={status} onChange={(e) => setStatus(e.target.value)}>
                    <option value="">(all)</option>
                    <option value="open">open</option>
                    <option value="ack">ack</option>
                    <option value="closed">closed</option>
                </select>
                <button onClick={load}>Refresh</button>
            </div>

            {err && <div style={{ color: "crimson", marginBottom: 12 }}>{err}</div>}
            {msg && <div style={{ color: "green", marginBottom: 12 }}>{msg}</div>}

            <table width="100%" cellPadding={8} style={{ borderCollapse: "collapse" }}>
                <thead>
                    <tr style={{ textAlign: "left", borderBottom: "1px solid #ddd" }}>
                        <th>CreatedAt</th>
                        <th>Type</th>
                        <th>Severity</th>
                        <th>Status</th>
                        <th>Entity</th>
                        <th>Message</th>
                        <th>Action</th>
                    </tr>
                </thead>
                <tbody>
                    {alerts.map((a) => (
                        <tr key={a.id} style={{ borderBottom: "1px solid #f0f0f0" }}>
                            <td>{new Date(a.created_at).toLocaleString()}</td>
                            <td>{a.type}</td>
                            <td>{a.severity}</td>
                            <td>{a.status}</td>
                            <td style={{ fontFamily: "monospace", fontSize: 12 }}>
                                {(a.entity_type || "-") + ":" + (a.entity_id || "-")}
                            </td>
                            <td>{a.message}</td>
                            <td>
                                {a.status === "open" ? <button onClick={() => ack(a.id)}>Ack</button> : "-"}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
