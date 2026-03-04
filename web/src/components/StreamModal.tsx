import { useEffect, useRef } from 'react';
import { Modal } from './Modals';
import mpegts from 'mpegts.js';

interface StreamModalProps {
    open: boolean;
    onClose: () => void;
    title: string;
    streamUrl?: string;
    status?: string;
}

export function StreamModal({ open, onClose, title, streamUrl, status = 'active' }: StreamModalProps) {
    const videoRef = useRef<HTMLVideoElement>(null);
    const playerRef = useRef<mpegts.Player | null>(null);

    useEffect(() => {
        let isDestroyed = false;

        if (open && streamUrl && videoRef.current) {
            console.log("Connecting to stream:", streamUrl);

            let finalUrl = streamUrl;
            if (streamUrl.startsWith('rtmp://')) {
                try {
                    const url = streamUrl.replace('rtmp://', 'http://');
                    const parts = new URL(url);
                    finalUrl = `http://${parts.hostname}:8080${parts.pathname}.flv`;
                    console.log("Converted RTMP to HTTP-FLV:", finalUrl);
                } catch (e) {
                    console.error("Failed to parse RTMP URL for conversion:", e);
                }
            }

            if (mpegts.isSupported() && (finalUrl.endsWith('.flv') || finalUrl.includes('.flv'))) {
                playerRef.current = mpegts.createPlayer({
                    type: 'flv',
                    isLive: true,
                    url: finalUrl,
                    cors: true
                }, {
                    enableWorker: true,
                    enableStashBuffer: false,
                    stashInitialSize: 128,
                    lazyLoad: false,
                });
                playerRef.current.attachMediaElement(videoRef.current);
                playerRef.current.load();

                const playPromise = playerRef.current.play();
                if (playPromise !== undefined) {
                    playPromise.catch((e: any) => {
                        // Suppress AbortError which occurs when play() is interrupted by pause() during re-mounts
                        if (isDestroyed || (e && (e.name === 'AbortError' || e.message?.includes('pause')))) {
                            return;
                        }
                        console.error("mpegts play error:", e);
                    });
                }
            }
        }

        return () => {
            isDestroyed = true;
            if (playerRef.current) {
                // If play() was pending and we pause(), it throws AbortError.
                // We've already added a catch to handle it above if we're destruirng.
                try {
                    playerRef.current.pause();
                    playerRef.current.unload();
                    playerRef.current.detachMediaElement();
                    playerRef.current.destroy();
                } catch (e) {
                    // Ignore errors during disposal
                }
                playerRef.current = null;
            }
        };
    }, [open, streamUrl]);

    if (!open) return null;

    const isRunning = status === 'active';

    return (
        <Modal open={open} onClose={onClose} title={`🎥 Live Feed: ${title}`}>
            <div style={{
                width: '100%',
                aspectRatio: '16/9',
                background: '#0a0a0a',
                borderRadius: 'var(--radius-md)',
                overflow: 'hidden',
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: '1px solid var(--border)',
            }}>
                {streamUrl ? (
                    <>
                        <video
                            ref={videoRef}
                            muted
                            playsInline
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                            // Only set src for native formats (HLS/MP4) if not using mpegts
                            src={!streamUrl.includes('.flv') && !streamUrl.startsWith('rtmp') ? streamUrl : undefined}
                        />

                        {/* Overlay: Status */}
                        <div style={{
                            position: 'absolute',
                            top: 12,
                            left: 12,
                            display: 'flex',
                            gap: 8,
                            alignItems: 'center',
                            zIndex: 10
                        }}>
                            <div style={{
                                background: 'rgba(239, 68, 68, 0.8)',
                                color: 'white',
                                padding: '2px 8px',
                                borderRadius: 4,
                                fontSize: 10,
                                fontWeight: 800,
                                textTransform: 'uppercase',
                                display: 'flex',
                                alignItems: 'center',
                                gap: 4,
                                animation: 'pulse 2s infinite'
                            }}>
                                <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'white' }} />
                                Live
                            </div>
                            <div style={{
                                background: 'rgba(0, 0, 0, 0.5)',
                                color: 'rgba(255, 255, 255, 0.9)',
                                padding: '2px 8px',
                                borderRadius: 4,
                                fontSize: 10,
                                fontWeight: 600,
                                backdropFilter: 'blur(4px)',
                            }}>
                                {isRunning ? 'LOW LATENCY' : 'Connecting...'}
                            </div>
                        </div>

                        {/* Overlay: Drone Info */}
                        <div style={{
                            position: 'absolute',
                            bottom: 12,
                            right: 12,
                            textAlign: 'right',
                            zIndex: 10
                        }}>
                            <div style={{ color: 'white', fontSize: 12, fontWeight: 600, textShadow: '0 2px 4px rgba(0,0,0,0.5)' }}>
                                Drone ID: {title.split(' ')[1] || 'DR-702'}
                            </div>
                            <div style={{ color: 'rgba(255,255,255,0.7)', fontSize: 10 }}>
                                LAT: 21.0285° N | LNG: 105.8542° E
                            </div>
                        </div>
                    </>
                ) : (
                    <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 20 }}>
                        <div style={{ fontSize: 40, marginBottom: 12 }}>📷</div>
                        <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>No Stream Configured</div>
                        <div style={{ fontSize: 12, marginTop: 4 }}>Configure an RTMP/FLV URL in Hub settings to enable live monitoring.</div>
                    </div>
                )}

                {/* Visual Interlacing Effect */}
                <div style={{
                    position: 'absolute',
                    inset: 0,
                    pointerEvents: 'none',
                    background: 'linear-gradient(rgba(18, 16, 16, 0) 50%, rgba(0, 0, 0, 0.1) 50%), linear-gradient(90deg, rgba(255, 0, 0, 0.03), rgba(0, 255, 0, 0.01), rgba(0, 0, 255, 0.03))',
                    backgroundSize: '100% 2px, 3px 100%',
                    zIndex: 5
                }} />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 16 }}>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {streamUrl ? (
                        <span>Connected to <code>{streamUrl.length > 40 ? streamUrl.substring(0, 40) + '...' : streamUrl}</code></span>
                    ) : (
                        <span>Camera source not found</span>
                    )}
                </div>
                <button className="btn btn-primary" onClick={onClose} style={{ padding: '6px 20px' }}>Done</button>
            </div>

            <style>{`
                @keyframes pulse {
                    0% { opacity: 1; }
                    50% { opacity: 0.6; }
                    100% { opacity: 1; }
                }
            `}</style>
        </Modal>
    );
}
