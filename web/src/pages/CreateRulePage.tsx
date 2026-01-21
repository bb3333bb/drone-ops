import { useEffect, useMemo, useState } from "react";
import { apiGet, apiPost } from "../api/http";
import { ASSET_API, PLANNING_API, SITE_ID } from "../api/clients";
import type { ListResp, Rule, Zone } from "../api/types";

export default function CreateRulePage() {
    const [zones, setZones] = useState<Zone[]>([]);
    const [zoneId, setZoneId] = useState<string>("");

    const [frequency, setFrequency] = useState<string>("daily");
    const [windows, setWindows] = useState<Record<string, boolean>>({
        MORNING: true,
        AFTERNOON: false,
        SHIFT_START: false,
    });
    const [toleranceHr, setToleranceHr] = useState<number>(2);

    const [err, setErr] = useState<string>("");
    const [msg, setMsg] = useState<string>("");

    const zonesUrl = useMemo(() => {
        const qs = new URLSearchParams();
        qs.set("site_id", SITE_ID);
        qs.set("limit", "500");
        return `${ASSET_API}/zones?${qs.toString()}`;
    }, []);

    async function loadZones() {
        setErr(""); setMsg("");
        try {
            const res = await apiGet<ListResp<Zone>>(zonesUrl);
            const items = res.items || [];
            setZones(items);
            if (!zoneId && items.length > 0) setZoneId(items[0].id);
        } catch (e: any) {
            setErr(e.message || String(e));
        }
    }

    useEffect(() => { loadZones(); }, []);

    function toggleWindow(k: string) {
        setWindows(prev => ({ ...prev, [k]: !prev[k] }));
    }

    async function submit() {
        setErr(""); setMsg("");
        if (!zoneId) {
            setErr("Please select a zone");
            return;
        }

        const winArr = Object.keys(windows).filter(k => windows[k]);
        if (winArr.length === 0) {
            setErr("Select at least one window (MORNING/AFTERNOON/SHIFT_START)");
            return;
        }

        const payload = {
            site_id: SITE_ID,
            zone_id: zoneId,
            frequency,
            windows: winArr,
            tolerance_hr: toleranceHr,
        };

        try {
            const created = await apiPost<Rule>(`${PLANNING_API}/rules`, payload);
            setMsg(`Created rule: ${created.id}`);
        } catch (e: any) {
            setErr(e.message || String(e));
        }
    }

    return (
        <div style={{ padding: 16, maxWidth: 900 }}>
            <h2>Create Rule</h2>
            <div style={{ marginBottom: 8, opacity: 0.7 }}>site_id: <b>{SITE_ID}</b></div>

            {err && <div style={{ color: "crimson", marginBottom: 12 }}>{err}</div>}
            {msg && <div style={{ color: "green", marginBottom: 12 }}>{msg}</div>}

            <div style={{ display: "grid", gridTemplateColumns: "140px 1fr", gap: 10, alignItems: "center" }}>
                <label>Zone</label>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <select value={zoneId} onChange={(e) => setZoneId(e.target.value)} style={{ width: 420 }}>
                        {zones.map(z => (
                            <option key={z.id} value={z.id}>
                                {z.name} ({z.kind}) - {z.id.slice(0, 6)}…
                            </option>
                        ))}
                    </select>
                    <button onClick={loadZones}>Reload zones</button>
                </div>

                <label>Frequency</label>
                <select value={frequency} onChange={(e) => setFrequency(e.target.value)} style={{ width: 200 }}>
                    <option value="daily">daily</option>
                    <option value="3days">3days</option>
                    <option value="weekly">weekly</option>
                </select>

                <label>Windows</label>
                <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
                    {["MORNING", "AFTERNOON", "SHIFT_START"].map(w => (
                        <label key={w} style={{ display: "flex", gap: 6, alignItems: "center" }}>
                            <input type="checkbox" checked={!!windows[w]} onChange={() => toggleWindow(w)} />
                            {w}
                        </label>
                    ))}
                </div>

                <label>Tolerance (hr)</label>
                <input type="number" min={0} max={24} value={toleranceHr} onChange={(e) => setToleranceHr(Number(e.target.value))} style={{ width: 120 }} />
            </div>

            <div style={{ marginTop: 12 }}>
                <button onClick={submit}>Create Rule</button>
            </div>

            <div style={{ marginTop: 12, opacity: 0.75, fontSize: 13 }}>
                Sau khi tạo rule, qua trang <b>Tasks</b> bấm <b>Generate tasks</b> để sinh task cho vài ngày tới.
            </div>
        </div>
    );
}
