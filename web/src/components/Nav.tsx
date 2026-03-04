import { NavLink } from "react-router-dom";

const linkStyle: React.CSSProperties = {
    padding: "8px 12px",
    borderRadius: 8,
    textDecoration: "none",
};

export default function Nav() {
    return (
        <div style={{ display: "flex", gap: 8, padding: 12, borderBottom: "1px solid #ddd", flexWrap: "wrap" }}>
            <NavLink to="/zones" style={({ isActive }) => ({ ...linkStyle, background: isActive ? "#eee" : "transparent" })}>
                Zones
            </NavLink>
            <NavLink to="/zones/new" style={({ isActive }) => ({ ...linkStyle, background: isActive ? "#eee" : "transparent" })}>
                Create Zone
            </NavLink>

            <NavLink to="/tasks" style={({ isActive }) => ({ ...linkStyle, background: isActive ? "#eee" : "transparent" })}>
                Tasks
            </NavLink>

            <NavLink to="/rules/new" style={({ isActive }) => ({ ...linkStyle, background: isActive ? "#eee" : "transparent" })}>
                Create Rule
            </NavLink>

            <NavLink to="/missions" style={({ isActive }) => ({ ...linkStyle, background: isActive ? "#eee" : "transparent" })}>
                Missions
            </NavLink>
            <NavLink to="/map" style={({ isActive }) => ({ ...linkStyle, background: isActive ? "#eee" : "transparent" })}>
                Map
            </NavLink>
            <NavLink to="/flights" style={({ isActive }) => ({ ...linkStyle, background: isActive ? "#eee" : "transparent" })}>
                Flights
            </NavLink>
            <NavLink to="/alerts" style={({ isActive }) => ({ ...linkStyle, background: isActive ? "#eee" : "transparent" })}>
                Alerts
            </NavLink>
            <NavLink to="/assets" style={({ isActive }) => ({ ...linkStyle, background: isActive ? "#eee" : "transparent" })}>
                Assets
            </NavLink>
        </div>
    );
}
