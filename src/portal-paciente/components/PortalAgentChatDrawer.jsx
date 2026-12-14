import { useState, useEffect, useRef, useCallback } from 'react';
import { Headphones, X, Send, Clock, CheckCircle2, ShieldCheck, UserCheck, MessageCircle } from 'lucide-react';
import { portalDataApi } from '../services/portalClient';

function formatTime(iso) {
    if (!iso) return '';
    try {
        return new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
    } catch {
        return '';
    }
}

function prettyFull(raw) {
    return String(raw || '')
        .toLowerCase()
        .replace(/(^|[\s,/-])([a-záéíóúñ])/g, (_, sep, ch) => sep + ch.toUpperCase())
        .trim();
}

const QUICK_TOPICS = [
    'Necesito ayuda con un turno',
    'Consulta sobre mi obra social',
    'Autorización de estudio / orden',
    'Consulta administrativa',
];

export default function PortalAgentChatDrawer({ activeDni, profile }) {
    const [open, setOpen] = useState(false);
    const [loading, setLoading] = useState(false);
    const [sending, setSending] = useState(false);
    const [schedule, setSchedule] = useState({
        isOpen: true,
        nextOpeningText: '',
        hoursSummary: 'Lunes a Viernes de 7:30 a 21:00 hs · Sábados de 8:00 a 12:00 hs',
        closedNote: 'Domingos y Feriados cerrado (Guardia Médica 24 hs en Sede Central — San Luis 432 Oeste)',
    });
    const [conversation, setConversation] = useState(null);
    const [messages, setMessages] = useState([]);
    const [input, setInput] = useState('');
    const [error, setError] = useState('');
    const bottomRef = useRef(null);

    const fetchStatus = useCallback(async (markRead = false, silent = false) => {
        if (!activeDni) return;
        if (!silent) setLoading(true);
        try {
            const res = await portalDataApi.getAgentChat(activeDni, markRead);
            if (res?.schedule) setSchedule(res.schedule);
            setConversation(res?.conversation || null);
            setMessages(res?.messages || []);
            setError('');
        } catch (err) {
            if (!silent) setError(err.message || 'No pudimos conectar con el Contact Center.');
        } finally {
            if (!silent) setLoading(false);
        }
    }, [activeDni]);

    // Cargar estado inicial al cambiar de perfil y refrescar en segundo plano
    useEffect(() => {
        fetchStatus(open, false);
    }, [activeDni]);

    // Polling rápido cuando el drawer está abierto, lento cuando está cerrado (para badge de no leídos)
    useEffect(() => {
        if (!activeDni) return;
        if (open) {
            fetchStatus(true, true);
        }
        const intervalMs = open ? 3500 : 25000;
        const timer = setInterval(() => {
            fetchStatus(open, true);
        }, intervalMs);
        return () => clearInterval(timer);
    }, [open, activeDni, fetchStatus]);

    useEffect(() => {
        if (open && bottomRef.current) {
            bottomRef.current.scrollIntoView({ behavior: 'smooth' });
        }
    }, [messages.length, open]);

    const handleSend = async (customText) => {
        const text = String(customText !== undefined ? customText : input).trim();
        if (!text || sending) return;
        setSending(true);
        setError('');
        if (customText === undefined) setInput('');

        try {
            const res = await portalDataApi.sendAgentChatMessage(activeDni, text);
            if (res?.schedule) setSchedule(res.schedule);
            if (res?.conversation) setConversation(res.conversation);
            // Si veníamos de una conversación cerrada, la nueva inicia limpia con el mensaje recién enviado
            const isFresh = conversation?.status === 'closed' || !conversation;
            const added = [res?.message, res?.autoSystemMsg].filter(Boolean);
            setMessages((prev) => (isFresh ? added : [...prev, ...added]));
        } catch (err) {
            setError(err.message || 'No se pudo enviar tu mensaje.');
            if (customText === undefined) setInput(text);
        } finally {
            setSending(false);
        }
    };

    const unreadCount = !open ? (conversation?.unread_patient_count || 0) : 0;
    const isClosedConv = conversation?.status === 'closed';
    const isAssigned = conversation?.status === 'assigned' && conversation?.assigned_agent_name;

    return (
        <>
            {/* Burbuja flotante "Hablar con un agente" */}
            {!open && (
                <button
                    type="button"
                    onClick={() => setOpen(true)}
                    className="portal-agent-fab"
                    aria-label="Hablar con un agente de Sanatorio Argentino"
                    style={{
                        position: 'fixed',
                        right: '22px',
                        bottom: '22px',
                        zIndex: 10050,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '10px',
                        padding: '12px 18px 12px 14px',
                        borderRadius: '999px',
                        border: '1px solid rgba(255, 255, 255, 0.28)',
                        background: 'linear-gradient(135deg, #003B73 0%, #0071E3 100%)',
                        color: '#FFFFFF',
                        fontSize: '0.84rem',
                        fontWeight: 600,
                        letterSpacing: '-0.01em',
                        cursor: 'pointer',
                        boxShadow: '0 10px 28px rgba(0, 59, 115, 0.30), 0 2px 6px rgba(0, 0, 0, 0.08)',
                        transition: 'transform 0.18s ease, box-shadow 0.18s ease',
                    }}
                >
                    <span style={{
                        position: 'relative',
                        width: '30px',
                        height: '30px',
                        borderRadius: '50%',
                        background: 'rgba(255, 255, 255, 0.16)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                    }}>
                        <Headphones size={16} color="#FFFFFF" />
                        <span
                            title={schedule.isOpen ? 'Contact Center en línea' : 'Fuera de horario'}
                            style={{
                                position: 'absolute',
                                right: '-1px',
                                bottom: '-1px',
                                width: '9px',
                                height: '9px',
                                borderRadius: '50%',
                                background: schedule.isOpen ? '#34C759' : '#FF9500',
                                border: '2px solid #003B73',
                            }}
                        />
                    </span>
                    <span>Hablar con un agente</span>
                    {unreadCount > 0 && (
                        <span style={{
                            minWidth: '20px',
                            height: '20px',
                            padding: '0 6px',
                            borderRadius: '999px',
                            background: '#FF3B30',
                            color: '#FFFFFF',
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                        }}>
                            {unreadCount}
                        </span>
                    )}
                </button>
            )}

            {/* Ventana de Chat en Vivo con Contact Center */}
            {open && (
                <div
                    role="dialog"
                    aria-label="Chat con Contact Center"
                    className="portal-agent-drawer"
                    style={{
                        position: 'fixed',
                        right: '20px',
                        bottom: '20px',
                        width: 'min(410px, calc(100vw - 24px))',
                        height: 'min(640px, calc(100vh - 36px))',
                        zIndex: 10080,
                        background: '#FFFFFF',
                        borderRadius: '22px',
                        border: '1px solid rgba(15, 23, 42, 0.10)',
                        boxShadow: '0 24px 64px rgba(15, 23, 42, 0.22), 0 4px 16px rgba(15, 23, 42, 0.08)',
                        display: 'flex',
                        flexDirection: 'column',
                        overflow: 'hidden',
                        fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", sans-serif',
                    }}
                >
                    {/* Header institucional */}
                    <div style={{
                        background: 'linear-gradient(135deg, #003B73 0%, #0A5299 100%)',
                        color: '#FFFFFF',
                        padding: '15px 16px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                        flexShrink: 0,
                    }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
                            <div style={{
                                width: '34px',
                                height: '34px',
                                borderRadius: '11px',
                                background: 'rgba(255, 255, 255, 0.16)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                            }}>
                                <Headphones size={17} color="#FFFFFF" />
                            </div>
                            <div style={{ minWidth: 0, flex: 1, overflow: 'hidden' }}>
                                <div style={{
                                    fontSize: '0.88rem',
                                    fontWeight: 700,
                                    letterSpacing: '-0.01em',
                                    lineHeight: 1.2,
                                    whiteSpace: 'nowrap',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                }}>
                                    Atención al Paciente
                                </div>
                                <div style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '5px',
                                    fontSize: '0.69rem',
                                    color: 'rgba(255, 255, 255, 0.88)',
                                    marginTop: '2px',
                                    whiteSpace: 'nowrap',
                                }}>
                                    <span style={{
                                        width: '7px',
                                        height: '7px',
                                        borderRadius: '50%',
                                        background: schedule.isOpen ? '#34C759' : '#FF9500',
                                        flexShrink: 0,
                                    }} />
                                    {schedule.isOpen ? 'En línea ahora' : 'Fuera de horario'}
                                </div>
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={() => setOpen(false)}
                            aria-label="Cerrar chat"
                            style={{
                                width: '30px',
                                height: '30px',
                                borderRadius: '50%',
                                border: 'none',
                                background: 'rgba(255, 255, 255, 0.16)',
                                color: '#FFFFFF',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                                flexShrink: 0,
                            }}
                        >
                            <X size={16} />
                        </button>
                    </div>

                    {/* Bloque visible de Horarios de Atención */}
                    <div style={{
                        padding: '10px 14px',
                        background: schedule.isOpen ? '#F0F9FF' : '#FFFBEB',
                        borderBottom: `1px solid ${schedule.isOpen ? '#BAE6FD' : '#FDE68A'}`,
                        flexShrink: 0,
                    }}>
                        <div style={{
                            display: 'flex',
                            alignItems: 'flex-start',
                            gap: '8px',
                            fontSize: '0.73rem',
                            lineHeight: 1.4,
                            color: schedule.isOpen ? '#0C4A6E' : '#92400E',
                        }}>
                            <Clock size={14} style={{ marginTop: '2px', flexShrink: 0 }} />
                            <div>
                                <div style={{ fontWeight: 700 }}>
                                    Horarios de atención del Contact Center
                                </div>
                                <div style={{ marginTop: '1px' }}>
                                    <strong>Lun a Vie:</strong> 7:30 a 21:00 hs · <strong>Sáb:</strong> 8:00 a 12:00 hs
                                </div>
                                <div style={{ fontSize: '0.68rem', opacity: 0.85, marginTop: '2px' }}>
                                    {schedule.isOpen
                                        ? 'Domingos y Feriados cerrado · Guardia Médica 24 hs (San Luis 432 Oeste).'
                                        : `En este momento estamos cerrados. Podés dejar tu consulta y una agente te responderá ${schedule.nextOpeningText}.`}
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Ficha del paciente pre-cargada */}
                    <div style={{
                        padding: '8px 14px',
                        background: '#F8FAFC',
                        borderBottom: '1px solid #E2E8F0',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        flexShrink: 0,
                    }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                            <ShieldCheck size={14} color="#0071E3" style={{ flexShrink: 0 }} />
                            <span style={{
                                fontSize: '0.71rem',
                                color: '#334155',
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                            }}>
                                <strong>{prettyFull(profile?.nombre || 'Paciente')}</strong> · DNI {profile?.dni || activeDni}
                                {profile?.obraSocial ? ` · ${prettyFull(profile.obraSocial)}` : ''}
                            </span>
                        </div>
                        <span style={{
                            fontSize: '0.65rem',
                            fontWeight: 600,
                            color: '#059669',
                            background: '#ECFDF5',
                            border: '1px solid #A7F3D0',
                            borderRadius: '999px',
                            padding: '2px 7px',
                            whiteSpace: 'nowrap',
                            flexShrink: 0,
                        }}>
                            Datos vinculados
                        </span>
                    </div>

                    {/* Estado de agente asignada */}
                    {isAssigned && (
                        <div style={{
                            padding: '6px 14px',
                            background: '#ECFDF5',
                            borderBottom: '1px solid #D1FAE5',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            color: '#065F46',
                            flexShrink: 0,
                        }}>
                            <UserCheck size={13} />
                            <span>Te está atendiendo <strong>{conversation.assigned_agent_name}</strong></span>
                        </div>
                    )}

                    {/* Cuerpo de mensajes */}
                    <div style={{
                        flex: 1,
                        overflowY: 'auto',
                        padding: '14px',
                        background: '#F5F7FA',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '10px',
                    }}>
                        {loading && messages.length === 0 ? (
                            <div style={{ textAlign: 'center', color: '#64748B', fontSize: '0.8rem', padding: '24px 10px' }}>
                                Conectando con Contact Center...
                            </div>
                        ) : messages.length === 0 ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', paddingTop: '6px' }}>
                                <div style={{
                                    background: '#FFFFFF',
                                    borderRadius: '16px',
                                    padding: '13px 14px',
                                    border: '1px solid #E2E8F0',
                                    fontSize: '0.82rem',
                                    color: '#1E293B',
                                    lineHeight: 1.48,
                                    boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
                                }}>
                                    <div style={{ fontWeight: 700, color: '#003B73', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <MessageCircle size={14} /> ¡Hola! ¿En qué podemos ayudarte?
                                    </div>
                                    Escribinos tu consulta y una agente del Sanatorio la recibirá junto con tu ficha de paciente (DNI, NHC y cobertura) para resolverla más rápido.
                                </div>

                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                                    {QUICK_TOPICS.map((topic) => (
                                        <button
                                            key={topic}
                                            type="button"
                                            disabled={sending}
                                            onClick={() => handleSend(topic)}
                                            style={{
                                                padding: '7px 11px',
                                                borderRadius: '999px',
                                                border: '1px solid rgba(0, 113, 227, 0.25)',
                                                background: '#FFFFFF',
                                                color: '#0071E3',
                                                fontSize: '0.74rem',
                                                fontWeight: 600,
                                                cursor: 'pointer',
                                                transition: 'background 0.15s ease',
                                            }}
                                        >
                                            {topic}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        ) : (
                            <>
                                {messages.map((m) => {
                                    if (m.sender_type === 'system') {
                                        return (
                                            <div key={m.id} style={{
                                                alignSelf: 'center',
                                                maxWidth: '92%',
                                                background: '#E2E8F0',
                                                color: '#334155',
                                                fontSize: '0.72rem',
                                                lineHeight: 1.4,
                                                padding: '7px 12px',
                                                borderRadius: '12px',
                                                textAlign: 'center',
                                            }}>
                                                {m.content}
                                            </div>
                                        );
                                    }
                                    const isPatient = m.sender_type === 'patient';
                                    return (
                                        <div
                                            key={m.id}
                                            style={{
                                                alignSelf: isPatient ? 'flex-end' : 'flex-start',
                                                maxWidth: '84%',
                                                display: 'flex',
                                                flexDirection: 'column',
                                                alignItems: isPatient ? 'flex-end' : 'flex-start',
                                            }}
                                        >
                                            {!isPatient && (
                                                <span style={{
                                                    fontSize: '0.67rem',
                                                    fontWeight: 700,
                                                    color: '#003B73',
                                                    marginBottom: '3px',
                                                    marginLeft: '4px',
                                                }}>
                                                    {m.sender_name || 'Agente Contact Center'}
                                                </span>
                                            )}
                                            <div style={{
                                                padding: '9px 13px',
                                                borderRadius: isPatient ? '18px 18px 4px 18px' : '18px 18px 18px 4px',
                                                background: isPatient ? '#0071E3' : '#FFFFFF',
                                                color: isPatient ? '#FFFFFF' : '#1D1D1F',
                                                border: isPatient ? 'none' : '1px solid #E2E8F0',
                                                fontSize: '0.83rem',
                                                lineHeight: 1.45,
                                                whiteSpace: 'pre-wrap',
                                                wordBreak: 'break-word',
                                                boxShadow: isPatient
                                                    ? '0 2px 8px rgba(0, 113, 227, 0.22)'
                                                    : '0 1px 2px rgba(15, 23, 42, 0.05)',
                                            }}>
                                                {m.content}
                                            </div>
                                            <span style={{
                                                fontSize: '0.64rem',
                                                color: '#94A3B8',
                                                marginTop: '3px',
                                                padding: '0 4px',
                                            }}>
                                                {formatTime(m.created_at)}
                                            </span>
                                        </div>
                                    );
                                })}

                                {isClosedConv && (
                                    <div style={{
                                        alignSelf: 'center',
                                        marginTop: '6px',
                                        padding: '8px 12px',
                                        borderRadius: '12px',
                                        background: '#ECFDF5',
                                        border: '1px solid #A7F3D0',
                                        color: '#065F46',
                                        fontSize: '0.72rem',
                                        fontWeight: 600,
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '6px',
                                        textAlign: 'center',
                                    }}>
                                        <CheckCircle2 size={14} />
                                        <span>Consulta finalizada · Escribí abajo si necesitás iniciar otra.</span>
                                    </div>
                                )}
                            </>
                        )}
                        <div ref={bottomRef} />
                    </div>

                    {error && (
                        <div style={{
                            padding: '7px 14px',
                            background: '#FEF2F2',
                            color: '#B91C1C',
                            fontSize: '0.73rem',
                            fontWeight: 600,
                            borderTop: '1px solid #FECACA',
                        }}>
                            {error}
                        </div>
                    )}

                    {/* Input de envío */}
                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            handleSend();
                        }}
                        style={{
                            padding: '10px 12px',
                            background: '#FFFFFF',
                            borderTop: '1px solid #E2E8F0',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            flexShrink: 0,
                        }}
                    >
                        <input
                            type="text"
                            value={input}
                            onChange={(e) => setInput(e.target.value)}
                            placeholder="Escribí tu consulta para una agente..."
                            disabled={sending}
                            maxLength={1500}
                            style={{
                                flex: 1,
                                padding: '10px 14px',
                                borderRadius: '999px',
                                border: '1px solid #CBD5E1',
                                background: '#F8FAFC',
                                fontSize: '0.83rem',
                                color: '#0F172A',
                                outline: 'none',
                            }}
                        />
                        <button
                            type="submit"
                            disabled={sending || !input.trim()}
                            aria-label="Enviar mensaje"
                            style={{
                                width: '38px',
                                height: '38px',
                                borderRadius: '50%',
                                border: 'none',
                                background: sending || !input.trim() ? '#CBD5E1' : '#0071E3',
                                color: '#FFFFFF',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: sending || !input.trim() ? 'not-allowed' : 'pointer',
                                flexShrink: 0,
                                transition: 'background 0.15s ease',
                            }}
                        >
                            <Send size={16} />
                        </button>
                    </form>
                </div>
            )}
        </>
    );
}
