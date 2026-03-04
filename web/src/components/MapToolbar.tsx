import type { ToolMode } from '../hooks/useMapTools';

interface MapToolbarProps {
    activeTool: ToolMode;
    onToolChange: (tool: ToolMode) => void;
    onFitBounds: () => void;
    onLayerToggle: () => void;
    isDrawing: boolean;
    pointCount: number;
    onUndo: () => void;
    onClearDrawing: () => void;
    onFinishDrawing: () => void;
    is3D: boolean;
    onToggle3D: () => void;
}

const toolGroups: { label: string; tools: { id: ToolMode; icon: string; label: string }[] }[] = [
    {
        label: 'Navigate',
        tools: [
            { id: 'select', icon: '🖱️', label: 'Select' },
            { id: 'pan', icon: '🖐️', label: 'Pan' },
        ],
    },
    {
        label: 'Draw',
        tools: [
            { id: 'draw-zone', icon: '⬡', label: 'Draw Zone' },
            { id: 'draw-path', icon: '✈️', label: 'Draw Flight Path' },
            { id: 'place-asset', icon: '🏠', label: 'Place Hub' },
        ],
    },
    {
        label: 'Measure',
        tools: [
            { id: 'measure', icon: '📐', label: 'Measure Distance' },
        ],
    },
];

export default function MapToolbar({
    activeTool, onToolChange, onFitBounds, onLayerToggle,
    isDrawing, pointCount, onUndo, onClearDrawing, onFinishDrawing,
    is3D, onToggle3D,
}: MapToolbarProps) {
    const canFinish = activeTool === 'draw-zone' ? pointCount >= 3 :
        (activeTool === 'draw-path' || activeTool === 'measure') ? pointCount >= 2 : false;

    return (
        <div style={{
            position: 'absolute',
            left: 12,
            top: 12,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            zIndex: 1000,
        }}>
            {toolGroups.map(group => (
                <div key={group.label} className="glass" style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 2,
                    padding: 4,
                }}>
                    {group.tools.map(t => (
                        <button
                            key={t.id}
                            className={`btn-icon ${activeTool === t.id ? 'active' : ''}`}
                            onClick={() => onToolChange(t.id)}
                            title={t.label}
                        >
                            {t.icon}
                        </button>
                    ))}
                </div>
            ))}

            {/* Map controls */}
            <div className="glass" style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: 4 }}>
                <button className="btn-icon" onClick={onLayerToggle} title="Toggle Satellite">🛰️</button>
                <button className="btn-icon" onClick={onFitBounds} title="Fit all zones">🎯</button>
                <button
                    className={`btn-icon ${is3D ? 'active' : ''}`}
                    onClick={onToggle3D}
                    title={is3D ? 'Switch to 2D view' : 'Switch to 2.5D view'}
                    style={{ fontWeight: 700, fontSize: 13 }}
                >
                    {is3D ? '3D' : '2D'}
                </button>
            </div>

            {/* Drawing actions */}
            {isDrawing && (
                <div className="glass" style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: 4 }}>
                    {canFinish && (
                        <button
                            className="btn-icon"
                            onClick={onFinishDrawing}
                            title="Finish drawing (Enter)"
                            style={{ fontSize: 14, color: 'var(--success)', fontWeight: 700 }}
                        >
                            ✓
                        </button>
                    )}
                    <button className="btn-icon" onClick={onUndo} title="Undo (Ctrl+Z)" style={{ fontSize: 14 }}>↩</button>
                    <button className="btn-icon" onClick={onClearDrawing} title="Cancel (Esc)" style={{ fontSize: 14, color: 'var(--danger)' }}>✕</button>
                </div>
            )}

            {/* Status hint */}
            {activeTool !== 'select' && activeTool !== 'pan' && (
                <div className="glass" style={{
                    padding: '6px 10px',
                    fontSize: 11,
                    color: 'var(--text-secondary)',
                    maxWidth: 160,
                    lineHeight: 1.4,
                }}>
                    {activeTool === 'draw-zone' && (
                        isDrawing
                            ? <>🔵 {pointCount} point{pointCount !== 1 ? 's' : ''}. {pointCount >= 3 ? 'Click ✓ Done or double-click to finish.' : 'Add more points.'}</>
                            : '🔵 Click on map to start drawing zone.'
                    )}
                    {activeTool === 'draw-path' && (
                        isDrawing
                            ? <>✈️ {pointCount} waypoint{pointCount !== 1 ? 's' : ''}. {pointCount >= 2 ? 'Click ✓ Done or double-click to finish.' : 'Add more points.'}</>
                            : '✈️ Click on map to start flight path.'
                    )}
                    {activeTool === 'place-asset' && '📍 Click on map to place an asset.'}
                    {activeTool === 'measure' && (
                        isDrawing
                            ? <>📐 {pointCount} point{pointCount !== 1 ? 's' : ''}. Click ✓ Done or double-click to finish.</>
                            : '📐 Click on map to start measuring.'
                    )}
                    <div style={{ marginTop: 4, color: 'var(--text-muted)', fontSize: 10 }}>
                        Esc=cancel · Ctrl+Z=undo · Enter=done
                    </div>
                </div>
            )}
        </div>
    );
}
