import { useState } from "react";
import { apiPost } from "../api/http";
import { ASSET_API, SITE_ID } from "../api/clients";
import type { Zone } from "../api/types";

const defaultPolygon = `{
  "type": "Polygon",
  "coordinates": [
    [
      [108.2001, 10.1001],
      [108.2101, 10.1001],
      [108.2101, 10.1101],
      [108.2001, 10.1101],
      [108.2001, 10.1001]
    ]
  ]
}`;

export default function CreateZonePage() {
    const [name, setName] = useState("Khu giám sát A");
    const [kind, setKind] = useState("monitoring");
    const [priority, setPriority] = useState<number>(10);
    const [tags, setTags] = useState("camera,port");
    const [geometryText, setGeometryText] = useState(defaultPolygon);

    const [err, setErr] = useState<string>("");
    const [msg, setMsg] = useState<string>("");

    async function submit() {
        setErr(""); setMsg("");
        let geometry: any;
        try {
            geometry = JSON.parse(geometryText);
        } catch (e: any) {
            setErr("Geometry must be valid JSON GeoJSON (Polygon/LineString/Point).");
            return;
        }

        const payload = {
            site_id: SITE_ID,
            name,
            kind,
            priority,
            tags: tags.split(",").map(s => s.trim()).filter(Boolean),
            geometry,
        };

        try {
            const created = await apiPost<Zone>(`${ASSET_API}/zones`, payload);
            setMsg(`Created zone: ${created.id}`);
        } catch (e: any) {
            setErr(e.message || String(e));
        }
    }

    return (
        <div style={{ padding: 16, maxWidth: 900 }}>
            <h2>Create Zone</h2>
            <div style={{ marginBottom: 8, opacity: 0.7 }}>site_id: <b>{SITE_ID}</b></div>

            {err && <div style={{ color: "crimson", marginBottom: 12 }}>{err}</div>}
            {msg && <div style={{ color: "green", marginBottom: 12 }}>{msg}</div>}

            <div style={{ display: "grid", gridTemplateColumns: "140px 1fr", gap: 10, alignItems: "center" }}>
                <label>Name</label>
                <input value={name} onChange={(e) => setName(e.target.value)} />

                <label>Kind</label>
                <select value={kind} onChange={(e) => setKind(e.target.value)}>
                    <option value="monitoring">monitoring</option>
                    <option value="critical">critical</option>
                    <option value="no_fly">no_fly</option>
                    <option value="corridor">corridor</option>
                </select>

                <label>Priority</label>
                <input type="number" value={priority} onChange={(e) => setPriority(Number(e.target.value))} />

                <label>Tags (csv)</label>
                <input value={tags} onChange={(e) => setTags(e.target.value)} />

                <label>Geometry (GeoJSON)</label>
                <textarea
                    value={geometryText}
                    onChange={(e) => setGeometryText(e.target.value)}
                    rows={14}
                    style={{ fontFamily: "monospace" }}
                />
            </div>

            <div style={{ marginTop: 12, display: "flex", gap: 8 }}>
                <button onClick={submit}>Create</button>
                <button onClick={() => setGeometryText(defaultPolygon)}>Reset Polygon sample</button>
            </div>

            <div style={{ marginTop: 12, opacity: 0.75, fontSize: 13 }}>
                Tip: dùng GeoJSON <code>Point</code> cho “khu vực điểm”, hoặc <code>Polygon</code> cho vùng.
            </div>
        </div>
    );
}
