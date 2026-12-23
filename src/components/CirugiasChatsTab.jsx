/**
 * CirugiasChatsTab.jsx
 * Pestaña simplificada de Chats dentro de Control de Cirugías.
 *
 * Diseñada para el flujo ágil de Administración de Cirugías:
 *  - Filtro principal por Fecha de Cirugía (o "Todas las fechas" para seguimiento global)
 *  - Filtro rápido por Color / Estado Administrativo (SURGERY_STATUS_CONFIG)
 *  - Lista limpia a la izquierda (solo nombre, color/estado, último mensaje y no leídos)
 *  - Conversación directa a la derecha (WhatsApp line_b en tiempo real + cambio de color en 1 clic)
 */
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
    MessageSquare, Search, Send, ChevronLeft, ChevronRight, Calendar,
    RefreshCw, FileText, Image as ImageIcon, Mic, ExternalLink, Loader2,
    CheckCheck, Check, Filter, X, Sparkles, Maximize2
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { SURGERY_STATUS_CONFIG, getEffectiveSurgeryStatus } from '../utils/surgeryStatusConfig';
import {
    fetchMessages, saveOutgoingMessage, markAsRead,
    subscribeToMessages, subscribeToAllIncoming
} from '../services/chatService';
import { sendWhatsAppMessage, normalizeArgentinePhone } from '../services/builderbotApi';
import { manualOverride } from '../services/surgeryService';

function getTodayIso() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function addDaysIso(iso, delta) {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d + delta);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function formatShortDate(iso) {
    if (!iso) return '—';
    const [y, m, d] = iso.split('-');
    return `${d}/${m}`;
}

function formatMsgTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    if (sameDay) {
        return d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
    }
    return d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }) + ' ' +
        d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
}

function phoneKey(raw) {
    if (!raw) return '';
    const norm = normalizeArgentinePhone(raw) || String(raw).replace(/\D/g, '');
    return norm.slice(-10);
}

const FILTER_STATUS_KEYS = ['lila', 'enviado', 'amarillo', 'seguimiento', 'precaucion', 'verde', 'azul', 'rojo', 'suspendida'];
const EDITABLE_STATUS_KEYS = ['lila', 'enviado', 'amarillo', 'seguimiento', 'precaucion', 'verde', 'azul', 'rojo', 'fertilidad'];

export default function CirugiasChatsTab({
    currentUser,
    addToast,
    onStatusChanged,
    onOpenFullChat,
}) {
    const [selectedDate, setSelectedDate] = useState(getTodayIso);
    const [allDatesMode, setAllDatesMode] = useState(false);
    const [statusFilter, setStatusFilter] = useState('all');
    const [onlyWithMessages, setOnlyWithMessages] = useState(true);
    const [search, setSearch] = useState('');

    const [surgeries, setSurgeries] = useState([]);
    const [convByPhone, setConvByPhone] = useState({}); // phone10 -> { lastMsg, unreadCount, hasIncoming }
    const [loadingList, setLoadingList] = useState(true);

    const [activeSurgery, setActiveSurgery] = useState(null);
    const [messages, setMessages] = useState([]);
    const [loadingMsgs, setLoadingMsgs] = useState(false);
    const [replyText, setReplyText] = useState('');
    const [sending, setSending] = useState(false);
    const [updatingStatus, setUpdatingStatus] = useState(false);
    const [lightboxUrl, setLightboxUrl] = useState(null);

    const msgsEndRef = useRef(null);

    // Cargar cirugías (de la fecha seleccionada o todas las próximas/activas) + resumen de mensajes line_b
    const loadList = useCallback(async (silent = false) => {
        if (!silent) setLoadingList(true);
        try {
            const today = getTodayIso();
            let q = supabase
                .from('surgeries')
                .select('id, id_paciente, nombre, telefono, obra_social, fecha_cirugia, medico, modulo, descripcion, status, ausente, hora_inicio, sala_quirofano, ultimo_mensaje_at')
                .or('excluido.is.null,excluido.eq.false')
                .order('fecha_cirugia', { ascending: true })
                .order('hora_inicio', { ascending: true });

            if (allDatesMode) {
                q = q.gte('fecha_cirugia', addDaysIso(today, -3));
            } else {
                q = q.eq('fecha_cirugia', selectedDate);
            }

            const { data: surgRows, error: sErr } = await q;
            if (sErr) throw sErr;
            const list = surgRows || [];
            setSurgeries(list);

            // Cargar últimos mensajes de line_b (últimos 45 días para cubrir conversaciones activas)
            const sinceIso = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000).toISOString();
            const { data: msgRows, error: mErr } = await supabase
                .from('whatsapp_messages')
                .select('id, phone, direction, content, media_type, is_read, created_at, sender_name')
                .eq('line_id', 'line_b')
                .gte('created_at', sinceIso)
                .order('created_at', { ascending: false })
                .limit(2000);

            if (mErr) throw mErr;

            const map = {};
            for (const m of msgRows || []) {
                const pk = phoneKey(m.phone);
                if (!pk) continue;
                if (!map[pk]) {
                    map[pk] = {
                        lastMsg: m,
                        unreadCount: 0,
                        hasIncoming: false,
                        totalMsgs: 0,
                    };
                }
                map[pk].totalMsgs++;
                if (m.direction === 'incoming') {
                    map[pk].hasIncoming = true;
                    if (!m.is_read) map[pk].unreadCount++;
                }
            }
            setConvByPhone(map);

            // Refrescar activeSurgery si sigue en la lista
            setActiveSurgery((prev) => {
                if (!prev) return null;
                return list.find((s) => s.id === prev.id) || prev;
            });
        } catch (err) {
            console.error('[CirugiasChatsTab] Error cargando chats:', err);
            if (!silent) addToast?.('Error cargando chats de cirugías', 'error');
        } finally {
            if (!silent) setLoadingList(false);
        }
    }, [selectedDate, allDatesMode, addToast]);

    useEffect(() => {
        loadList(false);
    }, [loadList]);

    // Escuchar mensajes entrantes en tiempo real para actualizar badges y lista
    useEffect(() => {
        const unsub = subscribeToAllIncoming((newMsg) => {
            if (newMsg?.line_id === 'line_b') {
                loadList(true);
            }
        });
        return () => { unsub?.(); };
    }, [loadList]);

    // Cargar hilo del paciente seleccionado
    useEffect(() => {
        if (!activeSurgery?.telefono) {
            setMessages([]);
            return;
        }
        let cancelled = false;
        const phone = normalizeArgentinePhone(activeSurgery.telefono) || activeSurgery.telefono;
        setLoadingMsgs(true);

        fetchMessages(phone, 'line_b')
            .then((rows) => {
                if (cancelled) return;
                setMessages(rows || []);
                markAsRead(phone, 'line_b').then(() => {
                    const pk = phoneKey(phone);
                    setConvByPhone((prev) => prev[pk] ? { ...prev, [pk]: { ...prev[pk], unreadCount: 0 } } : prev);
                }).catch(() => {});
            })
            .catch((e) => console.warn('[CirugiasChatsTab] Error cargando mensajes:', e))
            .finally(() => { if (!cancelled) setLoadingMsgs(false); });

        const unsub = subscribeToMessages(phone, (msg) => {
            if (cancelled) return;
            if (msg?.line_id && msg.line_id !== 'line_b') return;
            setMessages((prev) => (prev.some((x) => x.id === msg.id) ? prev : [...prev, msg]));
            if (msg.direction === 'incoming') {
                markAsRead(phone, 'line_b').catch(() => {});
            }
        }, 'line_b');

        return () => {
            cancelled = true;
            unsub?.();
        };
    }, [activeSurgery?.id, activeSurgery?.telefono]);

    useEffect(() => {
        msgsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages]);

    // Enriquecer y filtrar lista de cirugías
    const enrichedItems = useMemo(() => {
        return surgeries.map((s) => {
            const pk = phoneKey(s.telefono);
            const conv = pk ? convByPhone[pk] : null;
            const effStatus = getEffectiveSurgeryStatus(s);
            return {
                ...s,
                _effStatus: effStatus,
                _conv: conv,
                _unread: conv?.unreadCount || 0,
                _lastMsg: conv?.lastMsg || null,
                _hasChat: Boolean(conv && conv.totalMsgs > 0),
                _hasIncoming: Boolean(conv?.hasIncoming),
            };
        });
    }, [surgeries, convByPhone]);

    // Contadores por color sobre los elementos visibles (según onlyWithMessages)
    const statusCounts = useMemo(() => {
        const base = onlyWithMessages ? enrichedItems.filter((x) => x._hasChat) : enrichedItems;
        const counts = { all: base.length };
        for (const item of base) {
            counts[item._effStatus] = (counts[item._effStatus] || 0) + 1;
        }
        return counts;
    }, [enrichedItems, onlyWithMessages]);

    const visibleItems = useMemo(() => {
        let list = enrichedItems;
        if (onlyWithMessages) {
            list = list.filter((x) => x._hasChat);
        }
        if (statusFilter !== 'all') {
            list = list.filter((x) => x._effStatus === statusFilter);
        }
        if (search.trim()) {
            const q = search.trim().toLowerCase();
            list = list.filter((x) =>
                (x.nombre || '').toLowerCase().includes(q) ||
                (x.telefono || '').includes(q) ||
                (x.medico || '').toLowerCase().includes(q) ||
                (x.obra_social || '').toLowerCase().includes(q)
            );
        }
        // Ordenar: no leídos primero → último mensaje más reciente → fecha cirugía ascendente
        return [...list].sort((a, b) => {
            if (b._unread !== a._unread) return b._unread - a._unread;
            const ta = a._lastMsg?.created_at ? new Date(a._lastMsg.created_at).getTime() : 0;
            const tb = b._lastMsg?.created_at ? new Date(b._lastMsg.created_at).getTime() : 0;
            if (tb !== ta) return tb - ta;
            return (a.fecha_cirugia || '').localeCompare(b.fecha_cirugia || '');
        });
    }, [enrichedItems, onlyWithMessages, statusFilter, search]);

    const handleSendReply = async (e) => {
        e?.preventDefault();
        const text = replyText.trim();
        if (!text || !activeSurgery?.telefono || sending) return;

        setSending(true);
        const phone = normalizeArgentinePhone(activeSurgery.telefono) || activeSurgery.telefono;
        const senderName = currentUser?.full_name || currentUser?.nombre || currentUser?.usuario || currentUser?.email || 'Administración';
        try {
            await sendWhatsAppMessage({ content: text, number: phone, lineId: 'line_b' });
            const saved = await saveOutgoingMessage({
                phone,
                content: text,
                mediaType: 'text',
                senderName,
                lineId: 'line_b',
            });
            setReplyText('');
            if (saved) {
                setMessages((prev) => (prev.some((x) => x.id === saved.id) ? prev : [...prev, saved]));
            }
            loadList(true);
        } catch (err) {
            console.error('[CirugiasChatsTab] Error enviando mensaje:', err);
            addToast?.('Error al enviar mensaje: ' + (err.message || err), 'error');
        } finally {
            setSending(false);
        }
    };

    const handleQuickStatusChange = async (newStatus) => {
        if (!activeSurgery || updatingStatus) return;
        setUpdatingStatus(true);
        try {
            const operatorName = currentUser?.full_name || currentUser?.nombre || 'admin';
            await manualOverride(activeSurgery.id, newStatus, `Cambio rápido desde pestaña Chats`, operatorName);
            setActiveSurgery((prev) => prev ? { ...prev, status: newStatus } : prev);
            setSurgeries((prev) => prev.map((s) => s.id === activeSurgery.id ? { ...s, status: newStatus } : s));
            onStatusChanged?.(activeSurgery.id, newStatus);
            const label = SURGERY_STATUS_CONFIG[newStatus]?.label || newStatus;
            addToast?.(`Estado cambiado a ${label}`, 'success');
        } catch (err) {
            console.error('[CirugiasChatsTab] Error cambiando estado:', err);
            addToast?.('No se pudo cambiar el estado', 'error');
        } finally {
            setUpdatingStatus(false);
        }
    };

    const todayIso = getTodayIso();
    const tomorrowIso = addDaysIso(todayIso, 1);

    return (
        <div style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            background: '#FFFFFF',
            borderRadius: '12px',
            border: '1px solid #E2E8F0',
            overflow: 'hidden',
            boxShadow: '0 2px 10px rgba(15, 23, 42, 0.04)',
        }}>
            {/* ─── BARRA DE FILTROS SIMPLIFICADA (FECHA DE CIRUGÍA + COLORES) ─── */}
            <div style={{
                padding: '12px 16px',
                background: '#F8FAFC',
                borderBottom: '1px solid #E2E8F0',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
            }}>
                {/* Fila 1: Selector de Fecha de Cirugía + Buscador + Switch */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#0D3B66', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <Calendar size={14} /> Fecha Cirugía:
                        </span>

                        <div style={{
                            display: 'inline-flex', alignItems: 'center', gap: '3px',
                            padding: '2px', borderRadius: '8px', background: '#FFFFFF', border: '1px solid #CBD5E1',
                            opacity: allDatesMode ? 0.55 : 1,
                        }}>
                            <button
                                type="button"
                                onClick={() => { setAllDatesMode(false); setSelectedDate((d) => addDaysIso(d, -1)); }}
                                title="Día anterior"
                                style={{ width: '26px', height: '26px', borderRadius: '6px', border: 'none', background: 'transparent', color: '#0D3B66', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                            >
                                <ChevronLeft size={15} />
                            </button>
                            <button
                                type="button"
                                onClick={() => { setAllDatesMode(false); setSelectedDate(todayIso); }}
                                style={{
                                    height: '26px', padding: '0 9px', borderRadius: '6px', border: 'none', cursor: 'pointer',
                                    background: !allDatesMode && selectedDate === todayIso ? '#0D3B66' : 'transparent',
                                    color: !allDatesMode && selectedDate === todayIso ? '#FFFFFF' : '#334155',
                                    fontSize: '0.73rem', fontWeight: 700,
                                }}
                            >
                                Hoy
                            </button>
                            <button
                                type="button"
                                onClick={() => { setAllDatesMode(false); setSelectedDate(tomorrowIso); }}
                                style={{
                                    height: '26px', padding: '0 9px', borderRadius: '6px', border: 'none', cursor: 'pointer',
                                    background: !allDatesMode && selectedDate === tomorrowIso ? '#0D3B66' : 'transparent',
                                    color: !allDatesMode && selectedDate === tomorrowIso ? '#FFFFFF' : '#334155',
                                    fontSize: '0.73rem', fontWeight: 700,
                                }}
                            >
                                Mañana
                            </button>
                            <input
                                type="date"
                                value={selectedDate}
                                onChange={(e) => { if (e.target.value) { setAllDatesMode(false); setSelectedDate(e.target.value); } }}
                                style={{
                                    height: '26px', padding: '0 6px', borderRadius: '6px',
                                    border: '1px solid #E2E8F0', fontSize: '0.75rem', fontWeight: 700, color: '#0F172A',
                                }}
                            />
                            <button
                                type="button"
                                onClick={() => { setAllDatesMode(false); setSelectedDate((d) => addDaysIso(d, 1)); }}
                                title="Día siguiente"
                                style={{ width: '26px', height: '26px', borderRadius: '6px', border: 'none', background: 'transparent', color: '#0D3B66', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                            >
                                <ChevronRight size={15} />
                            </button>
                        </div>

                        <button
                            type="button"
                            onClick={() => setAllDatesMode((v) => !v)}
                            style={{
                                height: '30px', padding: '0 11px', borderRadius: '8px', cursor: 'pointer',
                                border: `1.5px solid ${allDatesMode ? '#0D3B66' : '#CBD5E1'}`,
                                background: allDatesMode ? '#0D3B66' : '#FFFFFF',
                                color: allDatesMode ? '#FFFFFF' : '#334155',
                                fontSize: '0.74rem', fontWeight: 700,
                            }}
                        >
                            Todas las fechas
                        </button>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <label style={{
                            display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer',
                            fontSize: '0.74rem', fontWeight: 600, color: '#334155',
                            padding: '4px 10px', borderRadius: '8px', background: '#FFFFFF', border: '1px solid #CBD5E1',
                        }}>
                            <input
                                type="checkbox"
                                checked={onlyWithMessages}
                                onChange={(e) => setOnlyWithMessages(e.target.checked)}
                                style={{ accentColor: '#0D3B66' }}
                            />
                            Solo con mensajes
                        </label>

                        <div style={{ position: 'relative', width: '210px' }}>
                            <Search size={14} color="#94A3B8" style={{ position: 'absolute', left: '9px', top: '50%', transform: 'translateY(-50%)' }} />
                            <input
                                type="text"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Buscar paciente o tel..."
                                style={{
                                    width: '100%', padding: '5px 10px 5px 28px', borderRadius: '8px',
                                    border: '1px solid #CBD5E1', fontSize: '0.76rem', background: '#FFFFFF',
                                    boxSizing: 'border-box',
                                }}
                            />
                        </div>

                        <button
                            type="button"
                            onClick={() => loadList(false)}
                            title="Actualizar"
                            style={{
                                width: '30px', height: '30px', borderRadius: '8px',
                                border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0D3B66',
                                display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
                            }}
                        >
                            <RefreshCw size={14} className={loadingList ? 'spin' : ''} />
                        </button>
                    </div>
                </div>

                {/* Fila 2: Pills de Colores / Estados (independiente de la fecha si se elige Seguimiento Especial o Todas las fechas) */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#64748B', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <Filter size={12} /> Estado:
                    </span>
                    <button
                        type="button"
                        onClick={() => setStatusFilter('all')}
                        style={{
                            padding: '4px 10px', borderRadius: '999px', cursor: 'pointer',
                            fontSize: '0.72rem', fontWeight: 700,
                            border: `1.5px solid ${statusFilter === 'all' ? '#0D3B66' : '#CBD5E1'}`,
                            background: statusFilter === 'all' ? '#0D3B66' : '#FFFFFF',
                            color: statusFilter === 'all' ? '#FFFFFF' : '#475569',
                        }}
                    >
                        Todos ({statusCounts.all || 0})
                    </button>
                    {FILTER_STATUS_KEYS.map((key) => {
                        const cfg = SURGERY_STATUS_CONFIG[key];
                        if (!cfg) return null;
                        const active = statusFilter === key;
                        const cnt = statusCounts[key] || 0;
                        return (
                            <button
                                key={key}
                                type="button"
                                onClick={() => {
                                    const next = active ? 'all' : key;
                                    setStatusFilter(next);
                                    // Si elige Seguimiento Especial, activar automáticamente "Todas las fechas"
                                    if (next === 'seguimiento') {
                                        setAllDatesMode(true);
                                    }
                                }}
                                style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '4px',
                                    padding: '4px 10px', borderRadius: '999px', cursor: 'pointer',
                                    fontSize: '0.72rem', fontWeight: 700,
                                    border: `1.5px solid ${active ? cfg.color : cfg.border}`,
                                    background: active ? cfg.color : cfg.bg,
                                    color: active ? '#FFFFFF' : cfg.color,
                                }}
                            >
                                <span style={{ fontSize: '0.68rem' }}>{cfg.icon}</span>
                                <span>{cfg.label}</span>
                                <span style={{ opacity: 0.85 }}>({cnt})</span>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* ─── CUERPO DIVIDIDO: LISTA IZQUIERDA + CHAT DERECHA ─── */}
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(290px, 340px) 1fr', minHeight: '560px', maxHeight: '680px' }}>
                {/* Lista de pacientes */}
                <div style={{ borderRight: '1px solid #E2E8F0', overflowY: 'auto', background: '#FFFFFF' }}>
                    {loadingList ? (
                        <div style={{ padding: '40px 16px', textAlign: 'center', color: '#64748B', fontSize: '0.8rem' }}>
                            <Loader2 size={20} className="spin" style={{ marginBottom: '8px' }} />
                            <div>Cargando chats...</div>
                        </div>
                    ) : visibleItems.length === 0 ? (
                        <div style={{ padding: '40px 18px', textAlign: 'center', color: '#64748B', fontSize: '0.8rem' }}>
                            <MessageSquare size={28} color="#CBD5E1" style={{ marginBottom: '8px' }} />
                            <div style={{ fontWeight: 700, color: '#334155', marginBottom: '4px' }}>Sin conversaciones para este filtro</div>
                            <div style={{ fontSize: '0.73rem' }}>
                                Probá cambiar la fecha de cirugía, elegir "Todas las fechas" o desmarcar "Solo con mensajes".
                            </div>
                        </div>
                    ) : (
                        visibleItems.map((item) => {
                            const cfg = SURGERY_STATUS_CONFIG[item._effStatus] || SURGERY_STATUS_CONFIG.lila;
                            const isSelected = activeSurgery?.id === item.id;
                            const lastMsg = item._lastMsg;
                            const preview = lastMsg
                                ? (lastMsg.content?.trim() || (lastMsg.media_type === 'image' ? '📷 Imagen' : lastMsg.media_type === 'audio' ? '🎤 Audio' : '📎 Archivo adjunto'))
                                : 'Sin mensajes todavía';
                            return (
                                <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => setActiveSurgery(item)}
                                    style={{
                                        width: '100%',
                                        textAlign: 'left',
                                        padding: '10px 12px',
                                        border: 'none',
                                        borderBottom: '1px solid #F1F5F9',
                                        borderLeft: `4px solid ${cfg.color}`,
                                        background: isSelected ? '#EFF6FF' : item._unread > 0 ? '#F8FAFC' : '#FFFFFF',
                                        cursor: 'pointer',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '4px',
                                        transition: 'background 0.12s',
                                    }}
                                >
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                                        <span style={{
                                            fontSize: '0.8rem', fontWeight: 800, color: '#0F172A',
                                            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                                        }}>
                                            {item.nombre}
                                        </span>
                                        <span style={{ fontSize: '0.66rem', color: '#64748B', flexShrink: 0 }}>
                                            {lastMsg ? formatMsgTime(lastMsg.created_at) : formatShortDate(item.fecha_cirugia)}
                                        </span>
                                    </div>

                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                                            <span style={{
                                                display: 'inline-flex', alignItems: 'center', gap: '3px',
                                                padding: '1px 7px', borderRadius: '999px',
                                                background: cfg.bg, color: cfg.color, border: `1px solid ${cfg.border}`,
                                                fontSize: '0.66rem', fontWeight: 800,
                                            }}>
                                                <span>{cfg.icon}</span>
                                                <span>{cfg.label}</span>
                                            </span>
                                            {allDatesMode && (
                                                <span style={{
                                                    fontSize: '0.65rem', fontWeight: 700, color: '#475569',
                                                    background: '#F1F5F9', padding: '1px 6px', borderRadius: '6px',
                                                }}>
                                                    Cx {formatShortDate(item.fecha_cirugia)}
                                                </span>
                                            )}
                                        </div>
                                        {item._unread > 0 && (
                                            <span style={{
                                                minWidth: '18px', height: '18px', padding: '0 5px', borderRadius: '999px',
                                                background: '#0D3B66', color: '#FFFFFF',
                                                fontSize: '0.66rem', fontWeight: 800,
                                                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                            }}>
                                                {item._unread}
                                            </span>
                                        )}
                                    </div>

                                    <div style={{
                                        fontSize: '0.73rem',
                                        color: item._unread > 0 ? '#0F172A' : '#64748B',
                                        fontWeight: item._unread > 0 ? 600 : 400,
                                        whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                                    }}>
                                        {lastMsg?.direction === 'outgoing' ? 'Tú: ' : ''}{preview}
                                    </div>
                                </button>
                            );
                        })
                    )}
                </div>

                {/* Panel de conversación directa */}
                <div style={{ display: 'flex', flexDirection: 'column', background: '#F8FAFC', minHeight: 0 }}>
                    {!activeSurgery ? (
                        <div style={{
                            flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                            color: '#64748B', gap: '8px', padding: '24px', textAlign: 'center',
                        }}>
                            <MessageSquare size={40} color="#CBD5E1" />
                            <div style={{ fontSize: '0.92rem', fontWeight: 800, color: '#334155' }}>
                                Seleccioná un paciente para ver su chat
                            </div>
                            <div style={{ fontSize: '0.78rem', maxWidth: '340px' }}>
                                Podés responder directamente por WhatsApp y cambiar el color de estado de la cirugía sin salir de esta pantalla.
                            </div>
                        </div>
                    ) : (
                        <>
                            {/* Cabecera compacta del chat */}
                            <div style={{
                                padding: '10px 14px',
                                background: '#FFFFFF',
                                borderBottom: '1px solid #E2E8F0',
                                display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px',
                            }}>
                                <div>
                                    <div style={{ fontSize: '0.9rem', fontWeight: 800, color: '#0F172A' }}>
                                        {activeSurgery.nombre}
                                    </div>
                                    <div style={{ fontSize: '0.72rem', color: '#64748B' }}>
                                        Cx {formatShortDate(activeSurgery.fecha_cirugia)}
                                        {activeSurgery.hora_inicio ? ` · ${activeSurgery.hora_inicio} hs` : ''}
                                        {activeSurgery.obra_social ? ` · ${activeSurgery.obra_social}` : ''}
                                        {activeSurgery.descripcion ? ` · ${activeSurgery.descripcion}` : ''}
                                    </div>
                                </div>

                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    {/* Selector rápido de color/estado */}
                                    <select
                                        disabled={updatingStatus}
                                        value={activeSurgery.status || 'lila'}
                                        onChange={(e) => handleQuickStatusChange(e.target.value)}
                                        style={{
                                            padding: '5px 10px', borderRadius: '8px',
                                            border: `1.5px solid ${(SURGERY_STATUS_CONFIG[activeSurgery.status || 'lila'] || SURGERY_STATUS_CONFIG.lila).border}`,
                                            background: (SURGERY_STATUS_CONFIG[activeSurgery.status || 'lila'] || SURGERY_STATUS_CONFIG.lila).bg,
                                            color: (SURGERY_STATUS_CONFIG[activeSurgery.status || 'lila'] || SURGERY_STATUS_CONFIG.lila).color,
                                            fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer',
                                        }}
                                    >
                                        {EDITABLE_STATUS_KEYS.map((k) => {
                                            const c = SURGERY_STATUS_CONFIG[k];
                                            return (
                                                <option key={k} value={k}>
                                                    {c.icon} {c.label}
                                                </option>
                                            );
                                        })}
                                    </select>

                                    {onOpenFullChat && (
                                        <button
                                            type="button"
                                            onClick={() => onOpenFullChat(activeSurgery)}
                                            title="Abrir chat completo (plantillas Meta, adjuntos, audios)"
                                            style={{
                                                display: 'inline-flex', alignItems: 'center', gap: '5px',
                                                padding: '5px 10px', borderRadius: '8px',
                                                border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0D3B66',
                                                fontSize: '0.73rem', fontWeight: 700, cursor: 'pointer',
                                            }}
                                        >
                                            <Maximize2 size={13} />
                                            Plantillas / Adjuntos
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Hilo de mensajes */}
                            <div style={{ flex: 1, overflowY: 'auto', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                {loadingMsgs ? (
                                    <div style={{ textAlign: 'center', padding: '32px', color: '#64748B', fontSize: '0.78rem' }}>
                                        Cargando historial de mensajes...
                                    </div>
                                ) : messages.length === 0 ? (
                                    <div style={{ textAlign: 'center', padding: '32px', color: '#94A3B8', fontSize: '0.78rem' }}>
                                        No hay mensajes registrados en la línea de Control de Cirugías para este paciente.
                                    </div>
                                ) : (
                                    messages.map((m) => {
                                        const isOut = m.direction === 'outgoing';
                                        const isAuto = Boolean(m.raw_payload?.source === 'cirugias_auto_reply' || m.raw_payload?.bot);
                                        return (
                                            <div
                                                key={m.id}
                                                style={{
                                                    alignSelf: isOut ? 'flex-end' : 'flex-start',
                                                    maxWidth: '78%',
                                                    padding: '8px 12px',
                                                    borderRadius: isOut ? '12px 12px 2px 12px' : '12px 12px 12px 2px',
                                                    background: isOut ? (isAuto ? '#FEF3C7' : '#0D3B66') : '#FFFFFF',
                                                    color: isOut ? (isAuto ? '#78350F' : '#FFFFFF') : '#0F172A',
                                                    border: isOut ? (isAuto ? '1px solid #FCD34D' : 'none') : '1px solid #E2E8F0',
                                                    boxShadow: '0 1px 2px rgba(15, 23, 42, 0.05)',
                                                    fontSize: '0.82rem',
                                                    lineHeight: 1.45,
                                                }}
                                            >
                                                {isAuto && (
                                                    <div style={{ fontSize: '0.66rem', fontWeight: 800, marginBottom: '3px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                        <Sparkles size={11} /> {m.sender_name || 'Respuesta Automática'}
                                                    </div>
                                                )}

                                                {m.media_url && m.media_type === 'image' && (
                                                    <img
                                                        src={m.media_url}
                                                        alt="Adjunto"
                                                        onClick={() => setLightboxUrl(m.media_url)}
                                                        style={{
                                                            maxWidth: '240px', maxHeight: '220px', borderRadius: '8px',
                                                            display: 'block', marginBottom: m.content ? '6px' : 0, cursor: 'zoom-in',
                                                        }}
                                                    />
                                                )}

                                                {m.media_url && m.media_type === 'audio' && (
                                                    <audio controls src={m.media_url} style={{ maxWidth: '240px', marginBottom: m.content ? '6px' : 0 }} />
                                                )}

                                                {m.media_url && m.media_type !== 'image' && m.media_type !== 'audio' && (
                                                    <a
                                                        href={m.media_url}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        style={{
                                                            display: 'inline-flex', alignItems: 'center', gap: '6px',
                                                            padding: '6px 10px', borderRadius: '8px',
                                                            background: isOut ? 'rgba(255,255,255,0.16)' : '#F1F5F9',
                                                            color: isOut && !isAuto ? '#FFFFFF' : '#0D3B66',
                                                            fontSize: '0.76rem', fontWeight: 700, textDecoration: 'none',
                                                            marginBottom: m.content ? '6px' : 0,
                                                        }}
                                                    >
                                                        <FileText size={14} />
                                                        <span>Ver / Descargar archivo</span>
                                                        <ExternalLink size={12} />
                                                    </a>
                                                )}

                                                {m.content && (
                                                    <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                                                        {m.content}
                                                    </div>
                                                )}

                                                <div style={{
                                                    marginTop: '5px', fontSize: '0.65rem', opacity: 0.82,
                                                    display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '5px', flexWrap: 'wrap',
                                                }}>
                                                    {isOut && m.sender_name && !isAuto && (
                                                        <span style={{ fontWeight: 700 }}>
                                                            {m.sender_name} ·
                                                        </span>
                                                    )}
                                                    <span>{formatMsgTime(m.created_at)}</span>
                                                    {isOut && <CheckCheck size={12} />}
                                                </div>
                                            </div>
                                        );
                                    })
                                )}
                                <div ref={msgsEndRef} />
                            </div>

                            {/* Caja de respuesta rápida */}
                            <form
                                onSubmit={handleSendReply}
                                style={{
                                    padding: '10px 12px',
                                    background: '#FFFFFF',
                                    borderTop: '1px solid #E2E8F0',
                                    display: 'flex', alignItems: 'center', gap: '8px',
                                }}
                            >
                                <input
                                    type="text"
                                    value={replyText}
                                    onChange={(e) => setReplyText(e.target.value)}
                                    disabled={sending || !activeSurgery.telefono}
                                    placeholder={activeSurgery.telefono ? 'Escribí una respuesta para el paciente...' : 'El paciente no tiene teléfono cargado'}
                                    style={{
                                        flex: 1, padding: '8px 12px', borderRadius: '9px',
                                        border: '1px solid #CBD5E1', fontSize: '0.82rem', background: '#F8FAFC',
                                    }}
                                />
                                <button
                                    type="submit"
                                    disabled={sending || !replyText.trim() || !activeSurgery.telefono}
                                    style={{
                                        display: 'inline-flex', alignItems: 'center', gap: '6px',
                                        padding: '8px 16px', borderRadius: '9px', border: 'none',
                                        background: '#0D3B66', color: '#FFFFFF',
                                        fontSize: '0.8rem', fontWeight: 700,
                                        cursor: sending || !replyText.trim() ? 'not-allowed' : 'pointer',
                                        opacity: sending || !replyText.trim() ? 0.55 : 1,
                                    }}
                                >
                                    {sending ? <Loader2 size={15} className="spin" /> : <Send size={15} />}
                                    Enviar
                                </button>
                            </form>
                        </>
                    )}
                </div>
            </div>

            {/* Lightbox simple para imágenes */}
            {lightboxUrl && (
                <div
                    onClick={() => setLightboxUrl(null)}
                    style={{
                        position: 'fixed', inset: 0, zIndex: 10200,
                        background: 'rgba(15, 23, 42, 0.85)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px',
                    }}
                >
                    <button
                        type="button"
                        onClick={() => setLightboxUrl(null)}
                        style={{
                            position: 'absolute', top: '16px', right: '16px',
                            width: '36px', height: '36px', borderRadius: '50%', border: 'none',
                            background: 'rgba(255,255,255,0.2)', color: '#FFFFFF', cursor: 'pointer',
                            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                        }}
                    >
                        <X size={20} />
                    </button>
                    <img src={lightboxUrl} alt="Vista ampliada" style={{ maxWidth: '92vw', maxHeight: '88vh', borderRadius: '10px' }} />
                </div>
            )}
        </div>
    );
}
