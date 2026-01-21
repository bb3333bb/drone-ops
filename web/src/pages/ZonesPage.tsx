import { useEffect, useMemo, useState } from "react";
import { apiGet } from "../api/http";
import { ASSET_API, SITE_ID } from "../api/clients";
import type { ListResp, Zone } from "../api/types";

export default function ZonesPage() {
    const [zones, setZones] = useState<Zone[]>([]);
    const [kind, setKind] = useState<string>("");
    const [err, setErr] = useState<string>("");

    const url = useMemo(() => {
        const qs = new URLSearchParams();
        qs.set("site_id", SITE_ID);
        if (kind) qs.set("kind", kind);
        qs.set("limit", "200");
        return `${ASSET_API}/zones?${qs.toString()}`;
    }, [kind]);

    async function load() {
        setErr("");
        try {
            const res = await apiGet<ListResp<Zone>>(url);
            setZones(res.items || []);
        } catch (e: any) {
            setErr(e.message || String(e));
        }
    }

    useEffect(() => { load(); }, [url]);

    return (
        <div style={{ padding: 16 }}>
            <h2>Zones</h2>

            <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 12 }}>
                <label>Kind:</label>
                <select value={kind} onChange={(e) => setKind(e.target.value)}>
                    <option value="">(all)</option>
                    <option value="monitoring">monitoring</option>
                    <option value="critical">critical</option>
                    <option value="no_fly">no_fly</option>
                    <option value="corridor">corridor</option>
                </select>
                <button onClick={load}>Refresh</button>
                <div style={{ marginLeft: "auto", opacity: 0.7 }}>site_id: <b>{SITE_ID}</b></div>
            </div>

            {err && <div style={{ color: "crimson", marginBottom: 12 }}>{err}</div>}

            <table width="100%" cellPadding={8} style={{ borderCollapse: "collapse" }}>
                <thead>
                    <tr style={{ textAlign: "left", borderBottom: "1px solid #ddd" }}>
                        <th>Name</th>
                        <th>Kind</th>
                        <th>Priority</th>
                        <th>Tags</th>
                        <th>ID</th>
                    </tr>
                </thead>
                <tbody>
                    {zones.map((z) => (
                        <tr key={z.id} style={{ borderBottom: "1px solid #f0f0f0" }}>
                            <td>{z.name}</td>
                            <td>{z.kind}</td>
                            <td>{z.priority}</td>
                            <td>{(z.tags || []).join(", ")}</td>
                            <td style={{ fontFamily: "monospace", fontSize: 12 }}>{z.id}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
