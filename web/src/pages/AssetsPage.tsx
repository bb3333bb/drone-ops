import { useEffect, useMemo, useState } from "react";
import { apiGet } from "../api/http";
import { ASSET_API, SITE_ID } from "../api/clients";
import type { Asset, ListResp } from "../api/types";

function timeAgo(seconds: number): string {
    if (seconds < 0) return "Never";
    if (seconds < 60) return `${Math.floor(seconds)}s ago`;
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
    return `${Math.floor(seconds / 86400)}d ago`;
}

export default function AssetsPage() {
    const [assets, setAssets] = useState<Asset[]>([]);
    const [type, setType] = useState<string>("drone"); // default drone
    const [threshold, setThreshold] = useState<number>(180);
    const [err, setErr] = useState<string>("");

    const url = useMemo(() => {
        const qs = new URLSearchParams();
        qs.set("site_id", SITE_ID);
        qs.set("type", type);
        qs.set("threshold_seconds", String(threshold));
        qs.set("limit", "100");
        return `${ASSET_API}/assets/health?${qs.toString()}`;
    }, [type, threshold]);

    async function load() {
        setErr("");
        try {
            const res = await apiGet<ListResp<Asset>>(url);
            setAssets(res.items || []);
        } catch (e: any) {
            setErr(e.message || String(e));
        }
    }

    useEffect(() => { load(); }, [url]);

    // Format human readable last seen
    const getLastSeenText = (a: Asset) => {
        if (a.last_seen_ago_seconds < 0) return "Never";
        return timeAgo(a.last_seen_ago_seconds);
    };

    return (
        <div style={{ padding: 16 }}>
            <h2>Assets Health</h2>

            <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 12, flexWrap: "wrap" }}>
                <div>
                    <label style={{ marginRight: 6 }}>Type:</label>
                    <select value={type} onChange={(e) => setType(e.target.value)}>
                        <option value="drone">Drone</option>
                        <option value="station">Station</option>
                    </select>
                </div>
                <div>
                    <label style={{ marginRight: 6 }}>Offline Threshold (s):</label>
                    <input
                        type="number"
                        value={threshold}
                        onChange={(e) => setThreshold(Number(e.target.value))}
                        style={{ width: 80 }}
                    />
                </div>
                <button onClick={load}>Refresh</button>
            </div>

            {err && <div style={{ color: "crimson", marginBottom: 12 }}>{err}</div>}

            <table width="100%" cellPadding={8} style={{ borderCollapse: "collapse" }}>
                <thead>
                    <tr style={{ textAlign: "left", borderBottom: "1px solid #ddd" }}>
                        <th>Name</th>
                        <th>Type</th>
                        <th>Serial</th>
                        <th>Status</th>
                        <th>Connectivity</th>
                        <th>Last Seen</th>
                        <th>ID</th>
                    </tr>
                </thead>
                <tbody>
                    {assets.map((a) => (
                        <tr key={a.id} style={{ borderBottom: "1px solid #f0f0f0" }}>
                            <td>{a.name}</td>
                            <td>{a.type}</td>
                            <td>{a.serial}</td>
                            <td>{a.status}</td>
                            <td>
                                {a.online ? (
                                    <span style={{
                                        padding: "4px 8px",
                                        borderRadius: 12,
                                        background: "#d4edda",
                                        color: "#155724",
                                        fontWeight: "bold",
                                        fontSize: 12
                                    }}>
                                        ONLINE
                                    </span>
                                ) : (
                                    <span style={{
                                        padding: "4px 8px",
                                        borderRadius: 12,
                                        background: "#f8d7da",
                                        color: "#721c24",
                                        fontWeight: "bold",
                                        fontSize: 12
                                    }}>
                                        OFFLINE
                                    </span>
                                )}
                            </td>
                            <td>{getLastSeenText(a)}</td>
                            <td style={{ fontFamily: "monospace", fontSize: 12 }}>{a.id}</td>
                        </tr>
                    ))}
                    {assets.length === 0 && !err && (
                        <tr>
                            <td colSpan={7} style={{ textAlign: "center", fontStyle: "italic", padding: 20 }}>
                                No assets found.
                            </td>
                        </tr>
                    )}
                </tbody>
            </table>
        </div>
    );
}
