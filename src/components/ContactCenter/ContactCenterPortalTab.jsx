import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
    HeartPulse, Search, Send, UserCheck, CheckCircle2, Clock, RefreshCw,
    Phone, Mail, Calendar, ShieldCheck, Copy, Users, Unlock, ArrowLeft,
    MessageSquare, Sparkles, FileCheck
} from 'lucide-react';
import {
    fetchPortalConversations,
    fetchPortalMessages,
    assignPortalConversation,
    unassignPortalConversation,
    sendPortalAgentMessage,
    closePortalConversation,
    subscribeToPortalContactCenter,
} from '../../services/portalContactCenterService';
import { playContactCenterChime } from '../../services/contactCenterService';

const QUICK_REPLIES = [
    '¡Hola! Soy del Contact Center de Sanatorio Argentino. ¿En qué puedo ayudarte?',
    'Aguardame un momento por favor mientras verifico tu ficha en SALUS.',
    '¡Listo! Ya quedó gestionada tu solicitud. ¿Necesitás algo más?',
    'Recordá presentarte 15 minutos antes con DNI y credencial de obra social.',
];

const RESOLUTION_REASONS = [
    'Consulta resuelta',
    'Turno gestionado / reprogramado',
    'Información de cobertura / autorización',
    'Derivado a sector correspondiente',
    'Sin respuesta del paciente',
];

function formatTime(iso) {
    if (!iso) return '';
    try {
        return new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
    } catch {
        return '';
    }
}

function formatDateTime(iso) {
    if (!iso) return '—';
    try {
        return new Date(iso).toLocaleString('es-AR', {
            day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
        });
    } catch {
        return '—';
    }
}

function calcAge(fechaNac) {
    if (!fechaNac) return null;
    const d = new Date(String(fechaNac).slice(0, 10));
    if (isNaN(d.getTime())) return null;
    const now = new Date();
    let age = now.getFullYear() - d.getFullYear();
    const m = now.getMonth() - d.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age--;
    return age >= 0 && age < 130 ? age : null;
}

export default function ContactCenterPortalTab({
    activeAgent,
    addToast,
    soundEnabled = true,
    onBackToConsole,
    onOpenChatWithPhone,
    onPendingCountChange,
}) {
    const [conversations, setConversations] = useState([]);
    const [loading, setLoading] = useState(true);
    const [filter, setFilter] = useState('waiting'); // waiting | mine | all_active | closed
    const [search, setSearch] = useState('');
    const [selectedId, setSelectedId] = useState(null);
    const [messages, setMessages] = useState([]);
    const [loadingMsgs, setLoadingMsgs] = useState(false);
    const [draft, setDraft] = useState('');
    const [sending, setSending] = useState(false);
    const [closingModal, setClosingModal] = useState(false);
    const [closeReason, setCloseReason] = useState(RESOLUTION_REASONS[0]);
    const bottomRef = useRef(null);
    const isNearBottomRef = useRef(true);
    const prevSelectedIdRef = useRef(null);
    const selectedIdRef = useRef(selectedId);
    selectedIdRef.current = selectedId;

    const loadConversations = useCallback(async (silent = false) => {
        if (!silent) setLoading(true);
        try {
            const list = await fetchPortalConversations();
            setConversations(list);
            const waitingList = list.filter((c) => c.status === 'waiting');
            if (onPendingCountChange) onPendingCountChange(waitingList.length);
            if (!selectedIdRef.current && list.length > 0) {
                const firstTarget = waitingList[0] || list.find((c) => c.status !== 'closed') || list[0];
                if (firstTarget?.id) setSelectedId(firstTarget.id);
            }
        } finally {
            if (!silent) setLoading(false);
        }
    }, [onPendingCountChange]);

    const loadMessages = useCallback(async (convId, silent = false) => {
        if (!convId) {
            setMessages([]);
            return;
        }
        if (!silent) setLoadingMsgs(true);
        try {
            const list = await fetchPortalMessages(convId, true);
            setMessages(list);
            setConversations((prev) =>
                prev.map((c) => (c.id === convId ? { ...c, unread_agent_count: 0 } : c))
            );
        } finally {
            if (!silent) setLoadingMsgs(false);
        }
    }, []);

    useEffect(() => {
        loadConversations(false);
        const unsub = subscribeToPortalContactCenter((type, payload) => {
            if (type === 'message' && payload?.new?.sender_type === 'patient') {
                if (soundEnabled) {
                    try { playContactCenterChime(); } catch { /* ignore */ }
                }
                if (payload.new.conversation_id === selectedIdRef.current) {
                    loadMessages(selectedIdRef.current, true);
                }
            }
            loadConversations(true);
        });
        const poll = setInterval(() => {
            loadConversations(true);
            if (selectedIdRef.current) loadMessages(selectedIdRef.current, true);
        }, 12000);
        return () => {
            unsub();
            clearInterval(poll);
        };
    }, [loadConversations, loadMessages, soundEnabled]);

    useEffect(() => {
        if (selectedId) loadMessages(selectedId, false);
        else setMessages([]);
    }, [selectedId, loadMessages]);

    useEffect(() => {
        const chatChanged = selectedId !== prevSelectedIdRef.current;
        if (chatChanged) {
            prevSelectedIdRef.current = selectedId;
            isNearBottomRef.current = true;
        }
        if (bottomRef.current && (chatChanged || isNearBottomRef.current)) {
            bottomRef.current.scrollIntoView({ behavior: chatChanged ? 'auto' : 'smooth' });
        }
    }, [messages.length, selectedId]);

    const counts = useMemo(() => {
        const myId = (activeAgent?.id || '').toLowerCase();
        return {
            waiting: conversations.filter((c) => c.status === 'waiting').length,
            mine: conversations.filter(
                (c) => c.status === 'assigned' && (c.assigned_agent_id || '').toLowerCase() === myId
            ).length,
            all_active: conversations.filter((c) => c.status !== 'closed').length,
            closed: conversations.filter((c) => c.status === 'closed').length,
        };
    }, [conversations, activeAgent?.id]);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        const myId = (activeAgent?.id || '').toLowerCase();
        return conversations.filter((c) => {
            if (filter === 'waiting' && c.status !== 'waiting') return false;
            if (filter === 'mine' && !(c.status === 'assigned' && (c.assigned_agent_id || '').toLowerCase() === myId)) return false;
            if (filter === 'all_active' && c.status === 'closed') return false;
            if (filter === 'closed' && c.status !== 'closed') return false;
            if (!q) return true;
            const hay = `${c.patient_nombre || ''} ${c.patient_dni || ''} ${c.patient_nhc || ''} ${c.patient_obra_social || ''} ${c.account_nombre || ''} ${c.last_message_text || ''}`.toLowerCase();
            return hay.includes(q);
        });
    }, [conversations, filter, search, activeAgent?.id]);

    const selectedConv = useMemo(
        () => conversations.find((c) => c.id === selectedId) || null,
        [conversations, selectedId]
    );

    const handleCopy = (val, label) => {
        if (!val) return;
        navigator.clipboard?.writeText(String(val));
        addToast && addToast(`${label} copiado: ${val}`, 'info');
    };

    const handleAssign = async () => {
        if (!selectedConv) return;
        try {
            const updated = await assignPortalConversation(selectedConv.id, activeAgent);
            setConversations((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
            await loadMessages(selectedConv.id, true);
            addToast && addToast(`Tomaste el chat de ${selectedConv.patient_nombre}`, 'success');
        } catch (err) {
            addToast && addToast(err.message || 'No se pudo asignar el chat', 'error');
        }
    };

    const handleUnassign = async () => {
        if (!selectedConv) return;
        try {
            const updated = await unassignPortalConversation(selectedConv.id);
            setConversations((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
            addToast && addToast('Conversación devuelta a En espera', 'info');
        } catch (err) {
            addToast && addToast(err.message || 'Error al liberar', 'error');
        }
    };

    const handleSend = async (customText) => {
        const text = String(customText !== undefined ? customText : draft).trim();
        if (!text || !selectedConv || sending) return;
        setSending(true);
        if (customText === undefined) setDraft('');
        try {
            const { message, conversation } = await sendPortalAgentMessage({
                conversation: selectedConv,
                content: text,
                agent: activeAgent,
            });
            setMessages((prev) => [...prev, message]);
            setConversations((prev) => prev.map((c) => (c.id === conversation.id ? conversation : c)));
        } catch (err) {
            addToast && addToast(err.message || 'Error al enviar mensaje', 'error');
            if (customText === undefined) setDraft(text);
        } finally {
            setSending(false);
        }
    };

    const handleClose = async () => {
        if (!selectedConv) return;
        try {
            const updated = await closePortalConversation({
                conversationId: selectedConv.id,
                agent: activeAgent,
                reason: closeReason,
            });
            setConversations((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
            await loadMessages(selectedConv.id, true);
            setClosingModal(false);
            addToast && addToast('Conversación del Portal finalizada', 'success');
        } catch (err) {
            addToast && addToast(err.message || 'Error al finalizar conversación', 'error');
        }
    };

    const patientAge = calcAge(selectedConv?.patient_fecha_nacimiento);

    return (
        <div style={{
            display: 'flex',
            flexDirection: 'column',
            height: 'calc(100vh - 86px)',
            background: '#FFFFFF',
            borderRadius: '14px',
            border: '1px solid #E2E8F0',
            boxShadow: '0 4px 16px rgba(15, 23, 42, 0.04)',
            overflow: 'hidden',
        }}>
            {/* Barra superior institucional */}
            <div style={{
                padding: '12px 18px',
                borderBottom: '1px solid #E2E8F0',
                background: 'linear-gradient(135deg, #F8FAFC 0%, #EFF6FF 100%)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                flexWrap: 'wrap',
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    {onBackToConsole && (
                        <button
                            type="button"
                            onClick={onBackToConsole}
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                padding: '6px 10px',
                                borderRadius: '8px',
                                border: '1px solid #CBD5E1',
                                background: '#FFFFFF',
                                color: '#334155',
                                fontSize: '0.76rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                            }}
                        >
                            <ArrowLeft size={14} /> WhatsApp
                        </button>
                    )}
                    <div style={{
                        width: '34px',
                        height: '34px',
                        borderRadius: '10px',
                        background: 'linear-gradient(135deg, #003B73 0%, #0071E3 100%)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#FFFFFF',
                    }}>
                        <HeartPulse size={18} />
                    </div>
                    <div>
                        <div style={{ fontSize: '0.96rem', fontWeight: 800, color: '#0F172A', display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span>Portal del Paciente — Atención en Vivo</span>
                            {counts.waiting > 0 && (
                                <span style={{
                                    padding: '2px 8px',
                                    borderRadius: '999px',
                                    background: '#FEF3C7',
                                    color: '#B45309',
                                    border: '1px solid #FDE68A',
                                    fontSize: '0.7rem',
                                    fontWeight: 800,
                                }}>
                                    {counts.waiting} en espera
                                </span>
                            )}
                        </div>
                        <div style={{ fontSize: '0.74rem', color: '#64748B' }}>
                            Consultas directas desde /portal con ficha de paciente (DNI, NHC, Obra Social) pre-cargada
                        </div>
                    </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{
                        padding: '5px 10px',
                        borderRadius: '8px',
                        background: '#FFFFFF',
                        border: '1px solid #E2E8F0',
                        fontSize: '0.74rem',
                        fontWeight: 700,
                        color: '#003B73',
                    }}>
                        Agente activa: {activeAgent?.name || 'Operador'}
                    </span>
                    <button
                        type="button"
                        onClick={() => loadConversations(false)}
                        style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '6px 11px',
                            borderRadius: '8px',
                            border: '1px solid #CBD5E1',
                            background: '#FFFFFF',
                            color: '#334155',
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                        }}
                    >
                        <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Actualizar
                    </button>
                </div>
            </div>

            {/* Cuerpo 3 columnas */}
            <div style={{
                flex: 1,
                display: 'grid',
                gridTemplateColumns: selectedConv ? '310px 1fr 300px' : '340px 1fr',
                minHeight: 0,
                overflow: 'hidden',
            }}>
                {/* Columna 1: Lista de conversaciones del Portal */}
                <div style={{
                    borderRight: '1px solid #E2E8F0',
                    display: 'flex',
                    flexDirection: 'column',
                    minHeight: 0,
                    background: '#F8FAFC',
                }}>
                    {/* Filtros */}
                    <div style={{ padding: '10px', borderBottom: '1px solid #E2E8F0', background: '#FFFFFF' }}>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '5px', marginBottom: '8px' }}>
                            {[
                                { id: 'waiting', label: 'En espera', count: counts.waiting, accent: '#D97706' },
                                { id: 'mine', label: 'Mis chats', count: counts.mine, accent: '#0071E3' },
                                { id: 'all_active', label: 'Activas', count: counts.all_active, accent: '#059669' },
                                { id: 'closed', label: 'Finalizadas', count: counts.closed, accent: '#64748B' },
                            ].map((t) => {
                                const active = filter === t.id;
                                return (
                                    <button
                                        key={t.id}
                                        type="button"
                                        onClick={() => setFilter(t.id)}
                                        style={{
                                            padding: '6px 8px',
                                            borderRadius: '8px',
                                            border: active ? `1px solid ${t.accent}` : '1px solid #E2E8F0',
                                            background: active ? `${t.accent}14` : '#FFFFFF',
                                            color: active ? t.accent : '#475569',
                                            fontSize: '0.73rem',
                                            fontWeight: 700,
                                            cursor: 'pointer',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                        }}
                                    >
                                        <span>{t.label}</span>
                                        <span style={{
                                            padding: '1px 6px',
                                            borderRadius: '999px',
                                            background: active ? t.accent : '#E2E8F0',
                                            color: active ? '#FFFFFF' : '#475569',
                                            fontSize: '0.67rem',
                                            fontWeight: 800,
                                        }}>
                                            {t.count}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>

                        <div style={{ position: 'relative' }}>
                            <Search size={14} color="#94A3B8" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
                            <input
                                type="text"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Buscar paciente, DNI, NHC u obra social..."
                                style={{
                                    width: '100%',
                                    padding: '7px 10px 7px 30px',
                                    borderRadius: '8px',
                                    border: '1px solid #CBD5E1',
                                    fontSize: '0.76rem',
                                    outline: 'none',
                                    boxSizing: 'border-box',
                                }}
                            />
                        </div>
                    </div>

                    {/* Items */}
                    <div style={{ flex: 1, overflowY: 'auto', padding: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        {loading && conversations.length === 0 ? (
                            <div style={{ textAlign: 'center', padding: '28px 12px', color: '#64748B', fontSize: '0.78rem' }}>
                                Cargando consultas del Portal...
                            </div>
                        ) : filtered.length === 0 ? (
                            <div style={{ textAlign: 'center', padding: '32px 14px', color: '#94A3B8', fontSize: '0.78rem' }}>
                                No hay conversaciones en esta vista.
                            </div>
                        ) : (
                            filtered.map((c) => {
                                const isSel = c.id === selectedId;
                                const isWaiting = c.status === 'waiting';
                                return (
                                    <button
                                        key={c.id}
                                        type="button"
                                        onClick={() => setSelectedId(c.id)}
                                        style={{
                                            textAlign: 'left',
                                            padding: '10px 11px',
                                            borderRadius: '10px',
                                            border: isSel ? '1.5px solid #0071E3' : '1px solid #E2E8F0',
                                            background: isSel ? '#EFF6FF' : '#FFFFFF',
                                            cursor: 'pointer',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '4px',
                                            boxShadow: isSel ? '0 2px 8px rgba(0, 113, 227, 0.12)' : 'none',
                                        }}
                                    >
                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                                            <span style={{
                                                fontSize: '0.8rem',
                                                fontWeight: 800,
                                                color: '#0F172A',
                                                overflow: 'hidden',
                                                textOverflow: 'ellipsis',
                                                whiteSpace: 'nowrap',
                                            }}>
                                                {c.patient_nombre}
                                            </span>
                                            <span style={{ fontSize: '0.67rem', color: '#64748B', flexShrink: 0 }}>
                                                {formatTime(c.last_message_at)}
                                            </span>
                                        </div>

                                        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                                            <span style={{ fontSize: '0.67rem', fontWeight: 700, color: '#475569' }}>
                                                DNI {c.patient_dni}
                                            </span>
                                            {c.patient_obra_social && (
                                                <span style={{
                                                    fontSize: '0.64rem',
                                                    fontWeight: 700,
                                                    color: '#0369A1',
                                                    background: '#E0F2FE',
                                                    padding: '1px 6px',
                                                    borderRadius: '6px',
                                                    maxWidth: '150px',
                                                    overflow: 'hidden',
                                                    textOverflow: 'ellipsis',
                                                    whiteSpace: 'nowrap',
                                                }}>
                                                    {c.patient_obra_social}
                                                </span>
                                            )}
                                        </div>

                                        <div style={{
                                            fontSize: '0.73rem',
                                            color: '#475569',
                                            overflow: 'hidden',
                                            textOverflow: 'ellipsis',
                                            whiteSpace: 'nowrap',
                                        }}>
                                            {c.last_message_text || 'Sin mensajes'}
                                        </div>

                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '2px' }}>
                                            <span style={{
                                                fontSize: '0.64rem',
                                                fontWeight: 700,
                                                padding: '2px 7px',
                                                borderRadius: '999px',
                                                background: isWaiting ? '#FEF3C7' : c.status === 'assigned' ? '#DCFCE7' : '#F1F5F9',
                                                color: isWaiting ? '#B45309' : c.status === 'assigned' ? '#166534' : '#475569',
                                            }}>
                                                {isWaiting ? 'En espera' : c.status === 'assigned' ? `Atiende: ${c.assigned_agent_name}` : 'Finalizada'}
                                            </span>
                                            {(c.unread_agent_count || 0) > 0 && (
                                                <span style={{
                                                    minWidth: '19px',
                                                    height: '19px',
                                                    padding: '0 5px',
                                                    borderRadius: '999px',
                                                    background: '#DC2626',
                                                    color: '#FFFFFF',
                                                    fontSize: '0.66rem',
                                                    fontWeight: 800,
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                }}>
                                                    {c.unread_agent_count}
                                                </span>
                                            )}
                                        </div>
                                    </button>
                                );
                            })
                        )}
                    </div>
                </div>

                {/* Columna 2: Hilo de conversación */}
                {!selectedConv ? (
                    <div style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '10px',
                        color: '#64748B',
                        padding: '32px',
                        textAlign: 'center',
                    }}>
                        <div style={{
                            width: '56px',
                            height: '56px',
                            borderRadius: '16px',
                            background: '#EFF6FF',
                            color: '#0071E3',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                        }}>
                            <MessageSquare size={26} />
                        </div>
                        <div style={{ fontSize: '0.96rem', fontWeight: 800, color: '#0F172A' }}>
                            Seleccioná una consulta del Portal del Paciente
                        </div>
                        <div style={{ fontSize: '0.8rem', maxWidth: '380px', lineHeight: 1.5 }}>
                            Cada conversación llega automáticamente con el DNI, NHC, Obra Social y vínculo familiar del paciente para que puedas responder de inmediato.
                        </div>
                    </div>
                ) : (
                    <>
                        <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, background: '#FFFFFF' }}>
                            {/* Cabecera del chat */}
                            <div style={{
                                padding: '11px 16px',
                                borderBottom: '1px solid #E2E8F0',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '10px',
                                flexWrap: 'wrap',
                            }}>
                                <div>
                                    <div style={{ fontSize: '0.9rem', fontWeight: 800, color: '#0F172A', display: 'flex', alignItems: 'center', gap: '7px' }}>
                                        <span>{selectedConv.patient_nombre}</span>
                                        <span style={{
                                            fontSize: '0.65rem',
                                            fontWeight: 700,
                                            padding: '2px 7px',
                                            borderRadius: '999px',
                                            background: '#EFF6FF',
                                            color: '#0071E3',
                                            border: '1px solid #BFDBFE',
                                        }}>
                                            Portal del Paciente
                                        </span>
                                    </div>
                                    <div style={{ fontSize: '0.73rem', color: '#64748B', marginTop: '2px' }}>
                                        DNI {selectedConv.patient_dni} · NHC {selectedConv.patient_nhc || '—'} · {selectedConv.patient_obra_social || 'Sin obra social informada'}
                                    </div>
                                </div>

                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                    {selectedConv.status === 'waiting' && (
                                        <button
                                            type="button"
                                            onClick={handleAssign}
                                            style={{
                                                display: 'inline-flex', alignItems: 'center', gap: '5px',
                                                padding: '6px 12px', borderRadius: '8px', border: 'none',
                                                background: '#0071E3', color: '#FFFFFF',
                                                fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer',
                                            }}
                                        >
                                            <UserCheck size={14} /> Tomar chat
                                        </button>
                                    )}
                                    {selectedConv.status === 'assigned' && (
                                        <button
                                            type="button"
                                            onClick={handleUnassign}
                                            style={{
                                                display: 'inline-flex', alignItems: 'center', gap: '5px',
                                                padding: '6px 10px', borderRadius: '8px', border: '1px solid #CBD5E1',
                                                background: '#FFFFFF', color: '#475569',
                                                fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer',
                                            }}
                                        >
                                            <Unlock size={13} /> Liberar
                                        </button>
                                    )}
                                    {selectedConv.status !== 'closed' && (
                                        <button
                                            type="button"
                                            onClick={() => setClosingModal(true)}
                                            style={{
                                                display: 'inline-flex', alignItems: 'center', gap: '5px',
                                                padding: '6px 11px', borderRadius: '8px', border: '1px solid #A7F3D0',
                                                background: '#ECFDF5', color: '#047857',
                                                fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer',
                                            }}
                                        >
                                            <CheckCircle2 size={14} /> Finalizar
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Mensajes */}
                            <div
                                onScroll={(e) => {
                                    const el = e.currentTarget;
                                    if (!el) return;
                                    isNearBottomRef.current = (el.scrollHeight - el.scrollTop - el.clientHeight) <= 120;
                                }}
                                style={{
                                flex: 1,
                                overflowY: 'auto',
                                padding: '16px',
                                background: '#F1F5F9',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '10px',
                            }}>
                                {loadingMsgs && messages.length === 0 ? (
                                    <div style={{ textAlign: 'center', color: '#64748B', fontSize: '0.8rem', padding: '24px' }}>
                                        Cargando historial...
                                    </div>
                                ) : (
                                    messages.map((m) => {
                                        if (m.sender_type === 'system') {
                                            return (
                                                <div key={m.id} style={{
                                                    alignSelf: 'center',
                                                    background: '#E2E8F0',
                                                    color: '#334155',
                                                    fontSize: '0.72rem',
                                                    padding: '6px 12px',
                                                    borderRadius: '999px',
                                                    maxWidth: '85%',
                                                    textAlign: 'center',
                                                }}>
                                                    {m.content}
                                                </div>
                                            );
                                        }
                                        const isAgent = m.sender_type === 'agent';
                                        return (
                                            <div
                                                key={m.id}
                                                style={{
                                                    alignSelf: isAgent ? 'flex-end' : 'flex-start',
                                                    maxWidth: '78%',
                                                    display: 'flex',
                                                    flexDirection: 'column',
                                                    alignItems: isAgent ? 'flex-end' : 'flex-start',
                                                }}
                                            >
                                                <span style={{ fontSize: '0.67rem', fontWeight: 700, color: '#64748B', marginBottom: '2px', padding: '0 4px' }}>
                                                    {isAgent ? (m.sender_name || 'Agente') : (m.sender_name || selectedConv.patient_nombre)}
                                                </span>
                                                <div style={{
                                                    padding: '9px 13px',
                                                    borderRadius: isAgent ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                                                    background: isAgent ? '#003B73' : '#FFFFFF',
                                                    color: isAgent ? '#FFFFFF' : '#0F172A',
                                                    border: isAgent ? 'none' : '1px solid #E2E8F0',
                                                    fontSize: '0.83rem',
                                                    lineHeight: 1.45,
                                                    whiteSpace: 'pre-wrap',
                                                    wordBreak: 'break-word',
                                                    boxShadow: '0 1px 2px rgba(15, 23, 42, 0.06)',
                                                }}>
                                                    {m.content}
                                                </div>
                                                <span style={{ fontSize: '0.64rem', color: '#94A3B8', marginTop: '2px', padding: '0 4px' }}>
                                                    {formatTime(m.created_at)}
                                                </span>
                                            </div>
                                        );
                                    })
                                )}
                                <div ref={bottomRef} />
                            </div>

                            {/* Respuestas rápidas + Input */}
                            {selectedConv.status !== 'closed' ? (
                                <div style={{ borderTop: '1px solid #E2E8F0', background: '#FFFFFF', padding: '10px 14px' }}>
                                    <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '8px' }}>
                                        {QUICK_REPLIES.map((qr, i) => (
                                            <button
                                                key={i}
                                                type="button"
                                                onClick={() => setDraft(qr)}
                                                style={{
                                                    padding: '4px 10px',
                                                    borderRadius: '999px',
                                                    border: '1px solid #DBEAFE',
                                                    background: '#F0F9FF',
                                                    color: '#0369A1',
                                                    fontSize: '0.7rem',
                                                    fontWeight: 600,
                                                    whiteSpace: 'nowrap',
                                                    cursor: 'pointer',
                                                    flexShrink: 0,
                                                }}
                                            >
                                                <Sparkles size={10} style={{ marginRight: '4px', verticalAlign: '-1px' }} />
                                                {qr.slice(0, 38)}...
                                            </button>
                                        ))}
                                    </div>
                                    <form
                                        onSubmit={(e) => {
                                            e.preventDefault();
                                            handleSend();
                                        }}
                                        style={{ display: 'flex', gap: '8px', alignItems: 'center' }}
                                    >
                                        <input
                                            type="text"
                                            value={draft}
                                            onChange={(e) => setDraft(e.target.value)}
                                            placeholder="Escribí una respuesta al paciente en el Portal..."
                                            disabled={sending}
                                            style={{
                                                flex: 1,
                                                padding: '10px 14px',
                                                borderRadius: '10px',
                                                border: '1px solid #CBD5E1',
                                                fontSize: '0.83rem',
                                                outline: 'none',
                                            }}
                                        />
                                        <button
                                            type="submit"
                                            disabled={sending || !draft.trim()}
                                            style={{
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: '6px',
                                                padding: '10px 16px',
                                                borderRadius: '10px',
                                                border: 'none',
                                                background: sending || !draft.trim() ? '#CBD5E1' : '#003B73',
                                                color: '#FFFFFF',
                                                fontSize: '0.8rem',
                                                fontWeight: 700,
                                                cursor: sending || !draft.trim() ? 'not-allowed' : 'pointer',
                                            }}
                                        >
                                            <Send size={15} /> Enviar
                                        </button>
                                    </form>
                                </div>
                            ) : (
                                <div style={{
                                    padding: '12px 16px',
                                    background: '#F8FAFC',
                                    borderTop: '1px solid #E2E8F0',
                                    fontSize: '0.77rem',
                                    color: '#475569',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '8px',
                                }}>
                                    <FileCheck size={15} color="#059669" />
                                    <span>
                                        Finalizada por <strong>{selectedConv.closed_by_agent_name || 'Agente'}</strong> · Motivo: {selectedConv.resolution_reason || 'Resuelta'} ({formatDateTime(selectedConv.closed_at)})
                                    </span>
                                </div>
                            )}
                        </div>

                        {/* Columna 3: Ficha del Paciente Pre-Cargada */}
                        <div style={{
                            borderLeft: '1px solid #E2E8F0',
                            background: '#F8FAFC',
                            overflowY: 'auto',
                            padding: '14px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '12px',
                        }}>
                            <div style={{
                                background: '#FFFFFF',
                                borderRadius: '12px',
                                border: '1px solid #E2E8F0',
                                padding: '14px',
                            }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
                                    <ShieldCheck size={16} color="#0071E3" />
                                    <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#003B73', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                                        Ficha del Paciente
                                    </span>
                                </div>

                                <div style={{ fontSize: '0.92rem', fontWeight: 800, color: '#0F172A', marginBottom: '4px' }}>
                                    {selectedConv.patient_nombre}
                                </div>
                                <span style={{
                                    display: 'inline-block',
                                    fontSize: '0.67rem',
                                    fontWeight: 700,
                                    padding: '2px 8px',
                                    borderRadius: '999px',
                                    background: selectedConv.parentesco === 'Titular' ? '#ECFDF5' : '#FEF3C7',
                                    color: selectedConv.parentesco === 'Titular' ? '#047857' : '#B45309',
                                    marginBottom: '12px',
                                }}>
                                    Perfil: {selectedConv.parentesco || 'Titular'}
                                </span>

                                <div style={{ display: 'flex', flexDirection: 'column', gap: '9px', fontSize: '0.77rem' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                                        <span style={{ color: '#64748B' }}>DNI</span>
                                        <span style={{ fontWeight: 800, color: '#0F172A', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                                            {selectedConv.patient_dni}
                                            <button type="button" onClick={() => handleCopy(selectedConv.patient_dni, 'DNI')} style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#64748B', padding: 0 }}>
                                                <Copy size={12} />
                                            </button>
                                        </span>
                                    </div>

                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                                        <span style={{ color: '#64748B' }}>NHC (SALUS)</span>
                                        <span style={{ fontWeight: 800, color: '#0F172A', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                                            {selectedConv.patient_nhc || '—'}
                                            {selectedConv.patient_nhc && (
                                                <button type="button" onClick={() => handleCopy(selectedConv.patient_nhc, 'NHC')} style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#64748B', padding: 0 }}>
                                                    <Copy size={12} />
                                                </button>
                                            )}
                                        </span>
                                    </div>

                                    <div style={{ borderTop: '1px solid #F1F5F9', paddingTop: '8px' }}>
                                        <div style={{ color: '#64748B', fontSize: '0.7rem', marginBottom: '2px' }}>Obra Social / Cobertura</div>
                                        <div style={{ fontWeight: 700, color: '#0369A1' }}>
                                            {selectedConv.patient_obra_social || 'No informada'}
                                        </div>
                                    </div>

                                    {selectedConv.patient_fecha_nacimiento && (
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#334155' }}>
                                            <Calendar size={13} color="#64748B" />
                                            <span>
                                                Nac.: {String(selectedConv.patient_fecha_nacimiento).slice(0, 10)}
                                                {patientAge !== null ? ` (${patientAge} años)` : ''}
                                            </span>
                                        </div>
                                    )}

                                    {selectedConv.patient_telefono && (
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#334155' }}>
                                            <Phone size={13} color="#64748B" />
                                            <span>{selectedConv.patient_telefono}</span>
                                        </div>
                                    )}

                                    {selectedConv.patient_email && (
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#334155', wordBreak: 'break-all' }}>
                                            <Mail size={13} color="#64748B" />
                                            <span>{selectedConv.patient_email}</span>
                                        </div>
                                    )}
                                </div>

                                {selectedConv.patient_telefono && onOpenChatWithPhone && (
                                    <button
                                        type="button"
                                        onClick={() => onOpenChatWithPhone(selectedConv.patient_telefono, {
                                            name: selectedConv.patient_nombre,
                                            dni: selectedConv.patient_dni,
                                        })}
                                        style={{
                                            marginTop: '12px',
                                            width: '100%',
                                            padding: '8px 10px',
                                            borderRadius: '8px',
                                            border: '1px solid #BBF7D0',
                                            background: '#F0FDF4',
                                            color: '#15803D',
                                            fontSize: '0.75rem',
                                            fontWeight: 700,
                                            cursor: 'pointer',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            gap: '6px',
                                        }}
                                    >
                                        <Phone size={13} /> Abrir WhatsApp del paciente
                                    </button>
                                )}
                            </div>

                            {/* Si el chat lo inició un familiar titular por un menor/familiar */}
                            {selectedConv.account_dni && selectedConv.account_dni !== selectedConv.patient_dni && (
                                <div style={{
                                    background: '#FFFBEB',
                                    borderRadius: '12px',
                                    border: '1px solid #FDE68A',
                                    padding: '12px',
                                    fontSize: '0.75rem',
                                    color: '#92400E',
                                }}>
                                    <div style={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                                        <Users size={14} /> Gestionado por Titular
                                    </div>
                                    <div><strong>{selectedConv.account_nombre || 'Titular'}</strong></div>
                                    <div>DNI {selectedConv.account_dni}</div>
                                </div>
                            )}

                            {/* Info de tiempos */}
                            <div style={{
                                background: '#FFFFFF',
                                borderRadius: '12px',
                                border: '1px solid #E2E8F0',
                                padding: '12px',
                                fontSize: '0.73rem',
                                color: '#475569',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '6px',
                            }}>
                                <div style={{ fontWeight: 800, color: '#334155', display: 'flex', alignItems: 'center', gap: '5px' }}>
                                    <Clock size={13} /> Trazabilidad
                                </div>
                                <div>Inicio: {formatDateTime(selectedConv.created_at)}</div>
                                <div>Último mensaje: {formatDateTime(selectedConv.last_message_at)}</div>
                                {selectedConv.assigned_agent_name && (
                                    <div>Agente asignada: <strong>{selectedConv.assigned_agent_name}</strong></div>
                                )}
                            </div>
                        </div>
                    </>
                )}
            </div>

            {/* Modal Finalizar */}
            {closingModal && (
                <div style={{
                    position: 'fixed',
                    inset: 0,
                    background: 'rgba(15, 23, 42, 0.45)',
                    zIndex: 10090,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '16px',
                }}>
                    <div style={{
                        background: '#FFFFFF',
                        borderRadius: '14px',
                        padding: '20px',
                        width: '100%',
                        maxWidth: '400px',
                        boxShadow: '0 20px 50px rgba(15, 23, 42, 0.25)',
                    }}>
                        <div style={{ fontSize: '0.96rem', fontWeight: 800, color: '#0F172A', marginBottom: '6px' }}>
                            Finalizar conversación del Portal
                        </div>
                        <div style={{ fontSize: '0.78rem', color: '#64748B', marginBottom: '12px' }}>
                            Elegí el motivo de resolución para cerrar la atención de <strong>{selectedConv?.patient_nombre}</strong>.
                        </div>
                        <select
                            value={closeReason}
                            onChange={(e) => setCloseReason(e.target.value)}
                            style={{
                                width: '100%',
                                padding: '9px 11px',
                                borderRadius: '8px',
                                border: '1px solid #CBD5E1',
                                fontSize: '0.82rem',
                                marginBottom: '14px',
                            }}
                        >
                            {RESOLUTION_REASONS.map((r) => (
                                <option key={r} value={r}>{r}</option>
                            ))}
                        </select>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                            <button
                                type="button"
                                onClick={() => setClosingModal(false)}
                                style={{
                                    padding: '8px 14px', borderRadius: '8px', border: '1px solid #CBD5E1',
                                    background: '#FFFFFF', color: '#475569', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer',
                                }}
                            >
                                Cancelar
                            </button>
                            <button
                                type="button"
                                onClick={handleClose}
                                style={{
                                    padding: '8px 14px', borderRadius: '8px', border: 'none',
                                    background: '#059669', color: '#FFFFFF', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer',
                                }}
                            >
                                Confirmar cierre
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
