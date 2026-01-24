import { Navigate, Route, Routes } from "react-router-dom";
import Nav from "./components/Nav";
import ZonesPage from "./pages/ZonesPage";
import TasksPage from "./pages/TasksPage";
import MissionsPage from "./pages/MissionsPage";
import AlertsPage from "./pages/AlertsPage";
import CreateZonePage from "./pages/CreateZonePage";
import CreateRulePage from "./pages/CreateRulePage";

import FlightsPage from "./pages/FlightsPage";
import AssetsPage from "./pages/AssetsPage";

export default function App() {
  return (
    <div>
      <Nav />
      <Routes>
        <Route path="/" element={<Navigate to="/tasks" replace />} />

        <Route path="/zones" element={<ZonesPage />} />
        <Route path="/zones/new" element={<CreateZonePage />} />

        <Route path="/tasks" element={<TasksPage />} />
        <Route path="/rules/new" element={<CreateRulePage />} />

        <Route path="/missions" element={<MissionsPage />} />
        <Route path="/flights" element={<FlightsPage />} />
        <Route path="/alerts" element={<AlertsPage />} />
        <Route path="/assets" element={<AssetsPage />} />
      </Routes>
    </div>
  );
}
