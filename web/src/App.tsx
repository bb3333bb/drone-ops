import { Route, Routes, Navigate } from "react-router-dom";
import MapPage from "./pages/MapPage";

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<MapPage />} />
      <Route path="/map" element={<MapPage />} />
      {/* All other views are now inside the SidePanel on the map page */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
