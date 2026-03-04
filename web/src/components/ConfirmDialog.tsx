import React from 'react';

interface ConfirmDialogProps {
    isOpen: boolean;
    title: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    type?: 'danger' | 'warning' | 'info' | 'success';
    isAlert?: boolean;
    onConfirm: () => void;
    onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
    isOpen,
    title,
    message,
    confirmText = 'Confirm',
    cancelText = 'Cancel',
    type = 'info',
    isAlert = false,
    onConfirm,
    onCancel,
}) => {
    if (!isOpen) return null;

    const accentColor = {
        danger: '#ef4444',
        warning: '#f59e0b',
        info: '#00d4ff',
        success: '#10b981',
    }[type];

    const icon = {
        danger: '⚠️',
        warning: '🔔',
        info: 'ℹ️',
        success: '✅',
    }[type];

    return (
        <div style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(0, 0, 0, 0.6)',
            backdropFilter: 'blur(4px)',
            animation: 'fadeIn 0.2s ease-out',
        }}>
            <div style={{
                width: '100%',
                maxWidth: 400,
                background: 'rgba(17, 24, 39, 0.95)',
                border: `1px solid ${accentColor}44`,
                borderRadius: 16,
                padding: 24,
                boxShadow: `0 20px 50px rgba(0, 0, 0, 0.5), 0 0 20px ${accentColor}11`,
                animation: 'slideUp 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
                    <span style={{ fontSize: 24 }}>{icon}</span>
                    <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#fff' }}>{title}</h3>
                </div>

                <p style={{ margin: '0 0 24px 0', fontSize: 14, color: '#94a3b8', lineHeight: 1.6 }}>
                    {message}
                </p>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
                    {!isAlert && (
                        <button
                            onClick={onCancel}
                            style={{
                                padding: '10px 20px',
                                borderRadius: 8,
                                border: '1px solid rgba(255, 255, 255, 0.1)',
                                background: 'transparent',
                                color: '#fff',
                                fontSize: 14,
                                fontWeight: 600,
                                cursor: 'pointer',
                                transition: 'all 0.2s',
                            }}
                            onMouseOver={(e) => e.currentTarget.style.background = 'rgba(255, 255, 255, 0.05)'}
                            onMouseOut={(e) => e.currentTarget.style.background = 'transparent'}
                        >
                            {cancelText}
                        </button>
                    )}
                    <button
                        onClick={onConfirm}
                        style={{
                            padding: '10px 20px',
                            borderRadius: 8,
                            border: 'none',
                            background: accentColor,
                            color: type === 'warning' || type === 'info' ? '#000' : '#fff',
                            fontSize: 14,
                            fontWeight: 700,
                            cursor: 'pointer',
                            boxShadow: `0 4px 12px ${accentColor}44`,
                            transition: 'all 0.2s',
                        }}
                        onMouseOver={(e) => e.currentTarget.style.opacity = '0.9'}
                        onMouseOut={(e) => e.currentTarget.style.opacity = '1'}
                    >
                        {confirmText}
                    </button>
                </div>
            </div>

            <style>{`
                @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
                @keyframes slideUp { 
                    from { opacity: 0; transform: translateY(20px) scale(0.95); } 
                    to { opacity: 1; transform: translateY(0) scale(1); } 
                }
            `}</style>
        </div>
    );
};
