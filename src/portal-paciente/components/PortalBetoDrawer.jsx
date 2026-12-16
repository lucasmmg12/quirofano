import { useState, useRef, useEffect } from 'react';
import { X, Send, Sparkles, Download, QrCode, Calendar, Loader2 } from 'lucide-react';
import { portalBetoApi } from '../services/portalClient';

function renderFormattedText(text) {
    const str = String(text || '');
    const parts = str.split(/(\*\*[^*]+\*\*|\*[^*\n]+\*)/g);
    return parts.map((part, i) => {
        if (part.startsWith('**') && part.endsWith('**')) {
            return <strong key={i}>{part.slice(2, -2)}</strong>;
        }
        if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
            return <strong key={i}>{part.slice(1, -1)}</strong>;
        }
        return part;
    });
}

export default function PortalBetoDrawer({ open, onClose, activeProfile, onAction }) {
    const [messages, setMessages] = useState([]);
    const [input, setInput] = useState('');
    const [loading, setLoading] = useState(false);
    const endRef = useRef(null);

    useEffect(() => {
        if (open) {
            setMessages([{
                role: 'assistant',
                content: `¡Hola! Soy *Beto*, tu asistente personal de salud en Sanatorio Argentino.\n\nEstoy viendo el perfil de **${activeProfile?.nombre || 'tu cuenta'}**. Podés preguntarme sobre tus turnos, cirugías, estudios, **qué obras sociales recibe un médico o cuánto sale una consulta particular**, o pedirme tu **resumen de historia clínica en PDF**.`,
                suggestedActions: [
                    { id: 'download_hc_pdf', label: 'Descargar Resumen de HC (PDF)' },
                    { id: 'open_cartilla', label: 'Ver Cartilla y Aranceles' },
                    { id: 'open_doctor_qr', label: 'Generar QR Modo Médico' },
                ],
            }]);
        }
    }, [open, activeProfile?.dni, activeProfile?.nombre]);

    useEffect(() => {
        endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages, loading]);

    if (!open) return null;

    const handleSend = async (customText) => {
        const text = String(customText ?? input).trim();
        if (!text || loading) return;
        const prevHistory = messages.slice(-8).map((m) => ({ role: m.role, content: m.content }));
        const nextHistory = [...messages, { role: 'user', content: text }];
        setMessages(nextHistory);
        setInput('');
        setLoading(true);
        try {
            const res = await portalBetoApi.sendMessage(
                activeProfile?.dni,
                text,
                prevHistory
            );
            setMessages((prev) => [...prev, {
                role: 'assistant',
                content: res.reply,
                suggestedActions: res.suggestedActions || [],
            }]);
        } catch (err) {
            setMessages((prev) => [...prev, {
                role: 'assistant',
                content: err.message || 'Tuve un inconveniente momentáneo. Intentá de nuevo.',
            }]);
        } finally {
            setLoading(false);
        }
    };

    const actionIcon = (id) => {
        if (id === 'download_hc_pdf') return <Download size={13} />;
        if (id === 'open_doctor_qr') return <QrCode size={13} />;
        return <Calendar size={13} />;
    };

    return (
        <div
            onClick={onClose}
            style={{
                position: 'fixed', inset: 0, zIndex: 10080,
                background: 'rgba(15, 23, 42, 0.42)', backdropFilter: 'blur(3px)',
                display: 'flex', justifyContent: 'flex-end',
            }}
        >
            <div
                onClick={(e) => e.stopPropagation()}
                style={{
                    width: '100%', maxWidth: '430px', height: '100%',
                    background: '#FFFFFF', display: 'flex', flexDirection: 'column',
                    boxShadow: '-12px 0 40px rgba(15, 23, 42, 0.2)',
                }}
            >
                {/* Header */}
                <div style={{
                    padding: '16px 18px',
                    background: 'linear-gradient(135deg, #0D3B66 0%, #1E40AF 100%)',
                    color: '#FFFFFF',
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <img
                            src="/beto.jpg"
                            alt="Beto"
                            style={{ width: '38px', height: '38px', borderRadius: '50%', objectFit: 'cover', border: '2px solid #93C5FD' }}
                        />
                        <div>
                            <div style={{ fontSize: '0.94rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '6px' }}>
                                Beto <Sparkles size={13} color="#FDE047" />
                            </div>
                            <div style={{ fontSize: '0.7rem', color: '#BFDBFE' }}>
                                Perfil activo: {activeProfile?.nombre}
                            </div>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        style={{
                            width: '32px', height: '32px', borderRadius: '8px',
                            border: '1px solid rgba(255,255,255,0.2)', background: 'rgba(255,255,255,0.1)',
                            color: '#FFFFFF', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                        }}
                    >
                        <X size={16} />
                    </button>
                </div>

                {/* Mensajes */}
                <div style={{ flex: 1, overflowY: 'auto', padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px', background: '#F8FAFC' }}>
                    {messages.map((m, idx) => (
                        <div key={idx} style={{ display: 'flex', flexDirection: 'column', alignItems: m.role === 'user' ? 'flex-end' : 'flex-start', gap: '6px' }}>
                            <div style={{
                                maxWidth: '88%',
                                padding: '10px 13px',
                                borderRadius: m.role === 'user' ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                                background: m.role === 'user' ? '#0D3B66' : '#FFFFFF',
                                color: m.role === 'user' ? '#FFFFFF' : '#0F172A',
                                border: m.role === 'user' ? 'none' : '1px solid #E2E8F0',
                                fontSize: '0.83rem',
                                lineHeight: 1.5,
                                whiteSpace: 'pre-line',
                                boxShadow: '0 2px 6px rgba(15, 23, 42, 0.05)',
                            }}>
                                {renderFormattedText(m.content)}
                            </div>
                            {m.role === 'assistant' && Array.isArray(m.suggestedActions) && m.suggestedActions.length > 0 && (
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                                    {m.suggestedActions.map((act) => (
                                        <button
                                            key={act.id}
                                            type="button"
                                            onClick={() => onAction?.(act.id)}
                                            style={{
                                                display: 'inline-flex', alignItems: 'center', gap: '5px',
                                                padding: '6px 10px', borderRadius: '999px',
                                                border: '1px solid #BFDBFE', background: '#EFF6FF',
                                                color: '#1E40AF', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer',
                                            }}
                                        >
                                            {actionIcon(act.id)} {act.label}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    ))}
                    {loading && (
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', fontSize: '0.78rem', color: '#475569' }}>
                            <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> Beto está revisando tu ficha...
                        </div>
                    )}
                    <div ref={endRef} />
                </div>

                {/* Sugerencias rápidas + Input */}
                <div style={{ padding: '10px 14px 14px', borderTop: '1px solid #E2E8F0', background: '#FFFFFF' }}>
                    <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '8px' }}>
                        {[
                            '¿Qué turnos próximos tengo?',
                            'Resumime mi historia clínica',
                            '¿Cómo comparto mi ficha con mi médico?',
                        ].map((q) => (
                            <button
                                key={q}
                                type="button"
                                onClick={() => handleSend(q)}
                                style={{
                                    padding: '5px 10px', borderRadius: '999px', border: '1px solid #CBD5E1',
                                    background: '#F8FAFC', color: '#334155', fontSize: '0.7rem',
                                    fontWeight: 600, whiteSpace: 'nowrap', cursor: 'pointer',
                                }}
                            >
                                {q}
                            </button>
                        ))}
                    </div>
                    <form onSubmit={(e) => { e.preventDefault(); handleSend(); }} style={{ display: 'flex', gap: '8px' }}>
                        <input
                            type="text"
                            value={input}
                            onChange={(e) => setInput(e.target.value)}
                            placeholder="Preguntale a Beto sobre tu salud o turnos..."
                            style={{
                                flex: 1, padding: '10px 12px', borderRadius: '10px',
                                border: '1.5px solid #CBD5E1', fontSize: '0.83rem', outline: 'none',
                            }}
                        />
                        <button
                            type="submit"
                            disabled={loading || !input.trim()}
                            style={{
                                width: '40px', height: '40px', borderRadius: '10px', border: 'none',
                                background: '#0D3B66', color: '#FFFFFF', cursor: 'pointer',
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                            }}
                        >
                            <Send size={16} />
                        </button>
                    </form>
                </div>
            </div>
        </div>
    );
}
