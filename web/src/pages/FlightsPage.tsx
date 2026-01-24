import { useEffect, useState } from "react";
import { TELEMETRY_API, SITE_ID } from "../api/clients";
import type { Flight } from "../api/types";
import { apiGet } from "../api/http";

export default function FlightsPage() {
    const [flights, setFlights] = useState<Flight[]>([]);

    useEffect(() => {
        apiGet<Flight[]>(`${TELEMETRY_API}/flights?site_id=${SITE_ID}`)
            .then(setFlights)
            .catch(console.error);
    }, []);

    return (
        <div style={{ padding: 20 }}>
            <h2>Recent Flights</h2>
            <div style={{ display: "grid", gap: 10 }}>
                {(flights || []).map((f) => (
                    <div key={f.id} style={{ border: "1px solid #ccc", padding: 10, borderRadius: 8 }}>
                        <div><strong>Asset:</strong> {f.asset_id}</div>
                        <div><strong>Start:</strong> {new Date(f.started_at).toLocaleString()}</div>
                        <div><strong>End:</strong> {f.ended_at ? new Date(f.ended_at).toLocaleString() : "Active"}</div>
                        <div><strong>Mission:</strong> {f.mission_id ? <span style={{ fontFamily: "monospace" }}>{f.mission_id}</span> : "-"}</div>
                        <div><strong>Points:</strong> {f.track?.coordinates?.length || 0}</div>
                    </div>
                ))}
            </div>
        </div>
    );
}
