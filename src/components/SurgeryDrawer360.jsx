/**
 * SurgeryDrawer360.jsx — Panel Lateral 360° Animado para Control de Cirugías
 * Estética Calidad-QOAG · 100% estilos nativos (sin dependencias de Tailwind)
 * Animación fluida slide-over cubic-bezier(0.22, 1, 0.36, 1) + cross-fade al cambiar de paciente.
 */
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
    X, Bell, MessageSquare, Clock, CheckCircle2, Edit3, Phone,
    Send, Loader2, Stethoscope, Lock, ExternalLink, Ban, Trash2, ArrowRight,
    DollarSign, FileText, Sparkles, CheckCheck
} from 'lucide-react';
import { SURGERY_STATUS_CONFIG, getEffectiveSurgeryStatus } from '../utils/surgeryStatusConfig';
import { updateSurgery, updateInstruccionesQuirofano } from '../services/surgeryService';
import { fetchMessages, saveOutgoingMessage, markAsRead, subscribeToMessages } from '../services/chatService';
import { sendWhatsAppMessage, normalizeArgentinePhone } from '../services/builderbotApi';
import BudgetCollapsible from './BudgetCollapsible';
import DescartablesModuleCollapsible from './DescartablesModuleCollapsible';
import ChatWindow from './ChatWindow';

const EDITABLE_STATUS_KEYS = ['lila', 'enviado', 'amarillo', 'seguimiento', 'precaucion', 'verde', 'azul', 'rojo', 'fertilidad'];

export default function SurgeryDrawer360({
    open,
    surgery,
    patientData = null,
    initialTab = 'gestion',
    matchedOsRules = [],
    unreadCount = 0,
    comments = [],
    loadingComments = false,
    onAddComment,
    onDeleteComment,
    currentUser,
    processing = false,
    onClose,
    onStatusChange,
    onAusenteChange,
    onSurgeryUpdated,
    onOpenFullChat,
    onOpenEditModal,
    onDeleteSurgery,
    onOpenPhoneModal,
    addToast,
}) {
    const [activeTab, setActiveTab] = useState(initialTab);
    const [instQx, setInstQx] = useState('');
    const [obsAdm, setObsAdm] = useState('');
    const [savingNotes, setSavingNotes] = useState(false);
    const [newCommentDraft, setNewCommentDraft] = useState('');
    const [submittingComment, setSubmittingComment] = useState(false);

    // Plantillas de texto internas guardadas por el usuario (misma key que el panel clásico)
    const [commentTemplates, setCommentTemplates] = useState(() => {
        try {
            const saved = localStorage.getItem('surgery_comment_templates');
            return saved ? JSON.parse(saved) : [];
        } catch {
            return [];
        }
    });

    useEffect(() => {
        try {
            localStorage.setItem('surgery_comment_templates', JSON.stringify(commentTemplates));
        } catch { /* ignore */ }
    }, [commentTemplates]);

    // Inline WhatsApp Contact-Center style feed
    const [waMessages, setWaMessages] = useState([]);
    const [waLoading, setWaLoading] = useState(false);
    const [waDraft, setWaDraft] = useState('');
    const [waSending, setWaSending] = useState(false);
    const [lightboxUrl, setLightboxUrl] = useState(null);
    const waEndRef = useRef(null);

    useEffect(() => {
        if (open) setActiveTab(initialTab || 'gestion');
    }, [open, initialTab, surgery?.id]);

    useEffect(() => {
        if (!surgery) return;
        setInstQx(surgery.instrucciones_quirofano || '');
        setObsAdm(surgery.observaciones || '');
    }, [surgery?.id, surgery?.instrucciones_quirofano, surgery?.observaciones]);

    // Cerrar con tecla Escape
    useEffect(() => {
        if (!open) return;
        const onKey = (e) => {
            if (e.key === 'Escape') onClose?.();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, onClose]);

    const normalizedPhone = surgery?.telefono ? normalizeArgentinePhone(surgery.telefono) : '';

    const loadWaMessages = useCallback(async () => {
        if (!normalizedPhone) {
            setWaMessages([]);
            return;
        }
        setWaLoading(true);
        try {
            const msgs = await fetchMessages(normalizedPhone, 'line_b');
            setWaMessages((msgs || []).slice(-60));
            markAsRead(normalizedPhone, 'line_b').catch(() => {});
        } catch (err) {
            console.warn('[SurgeryDrawer360] Error cargando WA:', err);
        } finally {
            setWaLoading(false);
        }
    }, [normalizedPhone]);

    useEffect(() => {
        if (!open || activeTab !== 'whatsapp' || !surgery?.id) return;
        loadWaMessages();
        if (!normalizedPhone) return;
        const unsub = subscribeToMessages(normalizedPhone, (msg) => {
            if (msg?.line_id && msg.line_id !== 'line_b') return;
            setWaMessages((prev) => (prev.some((x) => x.id === msg.id) ? prev : [...prev, msg]));
            if (msg.direction === 'incoming') markAsRead(normalizedPhone, 'line_b').catch(() => {});
        }, 'line_b');
        return () => { unsub?.(); };
    }, [open, activeTab, surgery?.id, normalizedPhone, loadWaMessages]);

    useEffect(() => {
        if (activeTab === 'whatsapp') {
            waEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        }
    }, [waMessages, activeTab]);

    const handleSaveNotes = async () => {
        if (!surgery) return;
        setSavingNotes(true);
        try {
            const actor = currentUser?.nombre || currentUser?.usuario || 'Administración';
            const updatedQx = await updateInstruccionesQuirofano(surgery.id, instQx, actor);
            if ((obsAdm || '') !== (surgery.observaciones || '')) {
                await updateSurgery(surgery.id, { observaciones: obsAdm.trim() || null });
            }
            onSurgeryUpdated?.(surgery.id, {
                instrucciones_quirofano: updatedQx.instrucciones_quirofano,
                instrucciones_quirofano_at: updatedQx.instrucciones_quirofano_at,
                instrucciones_quirofano_por: updatedQx.instrucciones_quirofano_por,
                observaciones: obsAdm.trim() || null,
            });
            addToast?.('✅ Cambios guardados y sincronizados con Quirófano', 'success');
        } catch (err) {
            addToast?.('Error guardando cambios: ' + err.message, 'error');
        } finally {
            setSavingNotes(false);
        }
    };

    const handleSendQuickWa = async () => {
        const txt = waDraft.trim();
        if (!txt || !normalizedPhone || waSending) return;
        setWaSending(true);
        try {
            await sendWhatsAppMessage({ content: txt, number: normalizedPhone, lineId: 'line_b' });
            await saveOutgoingMessage({
                phone: normalizedPhone,
                content: txt,
                senderName: currentUser?.full_name || currentUser?.nombre || currentUser?.usuario || currentUser?.email || 'Administración',
                lineId: 'line_b',
            });
            setWaDraft('');
            addToast?.('Mensaje enviado por WhatsApp (Cirugías)', 'success');
            loadWaMessages();
        } catch (err) {
            addToast?.('Error enviando WhatsApp: ' + err.message, 'error');
        } finally {
            setWaSending(false);
        }
    };

    const effectiveStatus = surgery ? getEffectiveSurgeryStatus(surgery) : 'lila';
    const isSuspended = surgery?.ausente === '1';
    const isRealizada = surgery?.ausente === '0';
    const displayDni = patientData?.dni || surgery?.dni || '';
    const surgeryEvents = Array.isArray(surgery?.surgery_events) ? surgery.surgery_events : [];
    const totalHistoryCount = surgeryEvents.length + (comments?.length || 0);

    const handleSubmitComment = async () => {
        const txt = newCommentDraft.trim();
        if (!txt || !surgery || !onAddComment || submittingComment) return;
        setSubmittingComment(true);
        try {
            await onAddComment(surgery.id_paciente, surgery.id, txt);
            setNewCommentDraft('');
        } finally {
            setSubmittingComment(false);
        }
    };

    const formatDateAr = (iso) => {
        if (!iso) return 'Sin fecha';
        const parts = String(iso).slice(0, 10).split('-');
        if (parts.length !== 3) return iso;
        return `${parts[2]}/${parts[1]}/${parts[0]}`;
    };

    return (
        <>
            <style>{`
                .sd360-backdrop {
                    position: fixed;
                    inset: 0;
                    background: rgba(15, 23, 42, 0.16);
                    opacity: 0;
                    pointer-events: none;
                    transition: opacity 260ms ease;
                    z-index: 9995;
                }
                .sd360-backdrop.is-open {
                    opacity: 1;
                    pointer-events: auto;
                }
                @media (min-width: 1200px) {
                    .sd360-backdrop.is-open {
                        background: rgba(15, 23, 42, 0.06);
                    }
                }
                .sd360-panel {
                    position: fixed;
                    top: 0;
                    right: 0;
                    bottom: 0;
                    width: min(760px, 96vw);
                    max-width: 100vw;
                    background: #FFFFFF;
                    border-left: 1px solid #E2E8F0;
                    box-shadow: -14px 0 40px rgba(15, 23, 42, 0.14);
                    transform: translateX(104%);
                    opacity: 0;
                    pointer-events: none;
                    transition:
                        transform 360ms cubic-bezier(0.22, 1, 0.36, 1),
                        opacity 240ms ease;
                    display: flex;
                    flex-direction: column;
                    z-index: 9996;
                    font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
                    -webkit-font-smoothing: antialiased;
                    -moz-osx-font-smoothing: grayscale;
                }
                .sd360-panel.is-open {
                    transform: translateX(0);
                    opacity: 1;
                    pointer-events: auto;
                }
                @keyframes sd360Swap {
                    from { opacity: 0; transform: translateY(6px); }
                    to   { opacity: 1; transform: translateY(0); }
                }
                .sd360-swap {
                    animation: sd360Swap 220ms cubic-bezier(0.22, 1, 0.36, 1);
                }
            `}</style>

            <div
                className={`sd360-backdrop ${open ? 'is-open' : ''}`}
                onClick={() => onClose?.()}
            />

            <aside
                className={`sd360-panel ${open ? 'is-open' : ''}`}
                aria-label="Ficha 360 de Cirugía"
            >
                {surgery && (
                    <div key={surgery.id} style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
                        {/* Header institucional */}
                        <div style={{
                            padding: '16px 20px',
                            background: 'linear-gradient(135deg, #003B73 0%, #0056A6 100%)',
                            color: '#FFFFFF',
                            display: 'flex',
                            alignItems: 'flex-start',
                            justifyContent: 'space-between',
                            gap: '12px',
                            flexShrink: 0,
                        }}>
                            <div style={{ minWidth: 0 }}>
                                <div style={{
                                    fontSize: '0.72rem',
                                    fontWeight: 600,
                                    color: '#BAE6FD',
                                    textTransform: 'uppercase',
                                    letterSpacing: '0.06em',
                                }}>
                                    {formatDateAr(surgery.fecha_cirugia)}
                                    {surgery.hora ? ` · ${String(surgery.hora).slice(0, 5)} hs` : ''}
                                    {surgery.quirofano || surgery.grupo_agendas ? ` · ${surgery.quirofano || surgery.grupo_agendas}` : ''}
                                </div>
                                <h3 style={{
                                    margin: '4px 0 6px',
                                    fontFamily: "'Montserrat', 'Inter', sans-serif",
                                    fontSize: '1.16rem',
                                    fontWeight: 700,
                                    color: '#FFFFFF',
                                    lineHeight: 1.25,
                                    letterSpacing: '-0.015em',
                                    textDecoration: isSuspended ? 'line-through' : 'none',
                                }}>
                                    {surgery.nombre || surgery.paciente || 'Paciente'}
                                </h3>
                                <div style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    flexWrap: 'wrap',
                                    gap: '6px',
                                    fontSize: '0.78rem',
                                    fontWeight: 500,
                                    color: '#E0F2FE',
                                }}>
                                    <span style={{
                                        padding: '2px 8px',
                                        borderRadius: '6px',
                                        background: 'rgba(255,255,255,0.14)',
                                        color: '#FFFFFF',
                                        fontWeight: 600,
                                    }}>
                                        {displayDni ? `DNI ${displayDni}` : 'Sin DNI'}
                                    </span>
                                    {surgery.obra_social && (
                                        <span style={{ color: '#F0F9FF', fontWeight: 600 }}>
                                            · {surgery.obra_social}
                                        </span>
                                    )}
                                </div>
                            </div>

                            <button
                                type="button"
                                onClick={() => onClose?.()}
                                title="Cerrar (Esc)"
                                style={{
                                    width: '32px',
                                    height: '32px',
                                    borderRadius: '9px',
                                    border: 'none',
                                    background: 'rgba(255,255,255,0.16)',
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

                        {/* Resumen quirúrgico */}
                        <div style={{
                            padding: '10px 20px',
                            background: '#F8FAFC',
                            borderBottom: '1px solid #E2E8F0',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '10px',
                            flexShrink: 0,
                        }}>
                            <div style={{ minWidth: 0 }}>
                                <div style={{
                                    fontSize: '0.84rem',
                                    fontWeight: 700,
                                    color: '#0F172A',
                                    lineHeight: 1.35,
                                    letterSpacing: '-0.01em',
                                }}>
                                    {surgery.modulo || surgery.descripcion || 'Procedimiento quirúrgico'}
                                </div>
                                <div style={{
                                    fontSize: '0.76rem',
                                    fontWeight: 600,
                                    color: '#475569',
                                    marginTop: '3px',
                                }}>
                                    Dr/a. {surgery.medico || 'Sin médico asignado'}
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => onOpenPhoneModal?.(surgery)}
                                title="Editar teléfono del paciente"
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '5px',
                                    padding: '5px 9px',
                                    borderRadius: '8px',
                                    border: '1px solid #CBD5E1',
                                    background: '#FFFFFF',
                                    color: '#334155',
                                    fontSize: '0.71rem',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                    flexShrink: 0,
                                }}
                            >
                                <Phone size={12} color="#0056A6" />
                                {surgery.telefono || 'Sin tel.'}
                            </button>
                        </div>

                        {/* Tabs */}
                        <div style={{
                            display: 'flex',
                            padding: '0 14px',
                            borderBottom: '1px solid #E2E8F0',
                            background: '#FFFFFF',
                            flexShrink: 0,
                        }}>
                            {[
                                { id: 'whatsapp', label: 'Chat WhatsApp', icon: MessageSquare, badge: unreadCount, badgeBg: '#16A34A' },
                                { id: 'gestion', label: 'Ficha e Instrucciones', icon: Stethoscope },
                                { id: 'presupuestos', label: 'Presupuestos y Desc.', icon: DollarSign },
                                { id: 'historial', label: 'Historial', icon: Clock, badge: totalHistoryCount, badgeBg: '#0056A6' },
                            ].map((t) => {
                                const Icon = t.icon;
                                const isActive = activeTab === t.id;
                                return (
                                    <button
                                        key={t.id}
                                        type="button"
                                        onClick={() => setActiveTab(t.id)}
                                        style={{
                                            flex: 1,
                                            padding: '10px 6px',
                                            border: 'none',
                                            borderBottom: isActive ? '2.5px solid #003B73' : '2.5px solid transparent',
                                            background: 'transparent',
                                            color: isActive ? '#003B73' : '#64748B',
                                            fontSize: '0.76rem',
                                            fontWeight: 700,
                                            cursor: 'pointer',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            gap: '6px',
                                            transition: 'color 0.15s',
                                        }}
                                    >
                                        <Icon size={14} />
                                        {t.label}
                                        {t.badge > 0 && (
                                            <span style={{
                                                padding: '1px 6px',
                                                borderRadius: '999px',
                                                background: t.badgeBg || '#16A34A',
                                                color: '#FFFFFF',
                                                fontSize: '0.65rem',
                                                fontWeight: 800,
                                            }}>
                                                {t.badge}
                                            </span>
                                        )}
                                    </button>
                                );
                            })}
                        </div>

                        {/* Cuerpo */}
                        <div style={{
                            flex: 1,
                            overflowY: activeTab === 'whatsapp' ? 'hidden' : 'auto',
                            padding: activeTab === 'whatsapp' ? 0 : '16px 20px',
                            display: activeTab === 'whatsapp' ? 'flex' : 'block',
                            flexDirection: 'column',
                            minHeight: 0,
                        }}>
                            {activeTab === 'gestion' && (
                                <div className="sd360-swap" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                                    {/* Estado en 1 clic */}
                                    <div>
                                        <div style={{
                                            fontSize: '0.68rem',
                                            fontWeight: 800,
                                            color: '#64748B',
                                            textTransform: 'uppercase',
                                            letterSpacing: '0.05em',
                                            marginBottom: '8px',
                                        }}>
                                            Estado administrativo (1 clic)
                                        </div>
                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                                            {EDITABLE_STATUS_KEYS.filter((k) => SURGERY_STATUS_CONFIG[k]).map((k) => {
                                                const cfg = SURGERY_STATUS_CONFIG[k];
                                                const active = effectiveStatus === k && !isSuspended;
                                                return (
                                                    <button
                                                        key={k}
                                                        type="button"
                                                        disabled={processing}
                                                        onClick={() => onStatusChange?.(surgery.id, k)}
                                                        style={{
                                                            display: 'inline-flex',
                                                            alignItems: 'center',
                                                            gap: '5px',
                                                            padding: '6px 11px',
                                                            borderRadius: '9px',
                                                            border: `1.5px solid ${active ? cfg.color : `${cfg.color}40`}`,
                                                            background: active ? cfg.color : cfg.bg,
                                                            color: active ? '#FFFFFF' : cfg.color,
                                                            fontSize: '0.74rem',
                                                            fontWeight: 700,
                                                            cursor: processing ? 'wait' : 'pointer',
                                                            transition: 'all 0.15s',
                                                        }}
                                                    >
                                                        <span>{cfg.icon}</span>
                                                        {cfg.label}
                                                    </button>
                                                );
                                            })}
                                        </div>

                                        {/* Acciones Realizada / Suspendida */}
                                        <div style={{ display: 'flex', gap: '6px', marginTop: '8px', flexWrap: 'wrap' }}>
                                            <button
                                                type="button"
                                                disabled={processing}
                                                onClick={() => onAusenteChange?.(surgery.id, isSuspended ? null : '1')}
                                                style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: '5px',
                                                    padding: '5px 10px',
                                                    borderRadius: '8px',
                                                    border: `1px solid ${isSuspended ? '#DC2626' : '#FCA5A5'}`,
                                                    background: isSuspended ? '#DC2626' : '#FEF2F2',
                                                    color: isSuspended ? '#FFFFFF' : '#B91C1C',
                                                    fontSize: '0.72rem',
                                                    fontWeight: 700,
                                                    cursor: 'pointer',
                                                }}
                                            >
                                                <Ban size={12} />
                                                {isSuspended ? 'Quitar Suspensión' : 'Marcar Suspendida'}
                                            </button>
                                            <button
                                                type="button"
                                                disabled={processing}
                                                onClick={() => onOpenEditModal?.(surgery)}
                                                style={{
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: '5px',
                                                    padding: '5px 10px',
                                                    borderRadius: '8px',
                                                    border: '1px solid #CBD5E1',
                                                    background: '#FFFFFF',
                                                    color: '#334155',
                                                    fontSize: '0.72rem',
                                                    fontWeight: 700,
                                                    cursor: 'pointer',
                                                }}
                                            >
                                                <Edit3 size={12} />
                                                Editar
                                            </button>
                                            {onDeleteSurgery && (
                                                <button
                                                    type="button"
                                                    disabled={processing}
                                                    onClick={() => onDeleteSurgery(surgery)}
                                                    style={{
                                                        display: 'inline-flex',
                                                        alignItems: 'center',
                                                        gap: '5px',
                                                        padding: '5px 10px',
                                                        borderRadius: '8px',
                                                        border: '1px solid #FECACA',
                                                        background: '#FEF2F2',
                                                        color: '#B91C1C',
                                                        fontSize: '0.72rem',
                                                        fontWeight: 700,
                                                        cursor: 'pointer',
                                                    }}
                                                >
                                                    <Trash2 size={12} />
                                                    Borrar
                                                </button>
                                            )}
                                        </div>
                                    </div>

                                    {/* Particularidades de Obra Social */}
                                    {matchedOsRules.length > 0 && (
                                        <div style={{
                                            padding: '12px 14px',
                                            borderRadius: '12px',
                                            background: '#FFFBEB',
                                            border: '1px solid #FDE68A',
                                        }}>
                                            <div style={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '6px',
                                                fontSize: '0.76rem',
                                                fontWeight: 800,
                                                color: '#92400E',
                                                marginBottom: '6px',
                                            }}>
                                                <Bell size={14} />
                                                Particularidades de Obra Social ({matchedOsRules.length})
                                            </div>
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                                {matchedOsRules.map((r, idx) => (
                                                    <div key={r.id || idx} style={{
                                                        fontSize: '0.75rem',
                                                        color: '#78350F',
                                                        lineHeight: 1.4,
                                                        paddingLeft: '8px',
                                                        borderLeft: '2px solid #F59E0B',
                                                    }}>
                                                        <strong>{r.obra_social}</strong>
                                                        {r.procedimiento_keyword ? ` (${r.procedimiento_keyword})` : ''}: {r.mensaje_alerta || r.particularidad}
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {/* Instrucciones de Administración para Quirófano */}
                                    <div style={{
                                        padding: '13px 14px',
                                        borderRadius: '12px',
                                        background: '#EFF6FF',
                                        border: '1px solid #BFDBFE',
                                    }}>
                                        <div style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            gap: '8px',
                                            marginBottom: '6px',
                                        }}>
                                            <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#003B73' }}>
                                                🏥 Instrucciones para Quirófano
                                            </span>
                                            <span style={{
                                                fontSize: '0.64rem',
                                                fontWeight: 700,
                                                padding: '2px 7px',
                                                borderRadius: '999px',
                                                background: '#FFFFFF',
                                                color: '#0056A6',
                                                border: '1px solid #BFDBFE',
                                            }}>
                                                Visible en Bloque Qx
                                            </span>
                                        </div>
                                        <textarea
                                            rows={3}
                                            value={instQx}
                                            onChange={(e) => setInstQx(e.target.value)}
                                            placeholder="Indicaciones visibles en el monitor del Bloque Quirúrgico..."
                                            style={{
                                                width: '100%',
                                                boxSizing: 'border-box',
                                                padding: '8px 10px',
                                                borderRadius: '9px',
                                                border: '1px solid #93C5FD',
                                                background: '#FFFFFF',
                                                fontSize: '0.78rem',
                                                color: '#0F172A',
                                                fontFamily: 'inherit',
                                                resize: 'vertical',
                                                outline: 'none',
                                            }}
                                        />
                                        {surgery.instrucciones_quirofano_at && (
                                            <div style={{ fontSize: '0.66rem', color: '#1E40AF', marginTop: '4px' }}>
                                                Última actualización: {surgery.instrucciones_quirofano_por || 'ADM'} ·{' '}
                                                {new Date(surgery.instrucciones_quirofano_at).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                                            </div>
                                        )}
                                    </div>

                                    {/* Observaciones Internas ADM (encuadre verde igual a Instrucciones para Quirófano) */}
                                    <div style={{
                                        padding: '13px 14px',
                                        borderRadius: '12px',
                                        background: '#F0FDF4',
                                        border: '1px solid #BBF7D0',
                                    }}>
                                        <div style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            gap: '8px',
                                            marginBottom: '6px',
                                        }}>
                                            <label style={{
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: '6px',
                                                fontSize: '0.75rem',
                                                fontWeight: 800,
                                                color: '#166534',
                                            }}>
                                                <Lock size={13} color="#15803D" />
                                                Observaciones internas (solo Administración)
                                            </label>
                                            <span style={{
                                                fontSize: '0.64rem',
                                                fontWeight: 700,
                                                padding: '2px 7px',
                                                borderRadius: '999px',
                                                background: '#FFFFFF',
                                                color: '#15803D',
                                                border: '1px solid #BBF7D0',
                                            }}>
                                                Privado ADM
                                            </span>
                                        </div>
                                        <textarea
                                            rows={3}
                                            value={obsAdm}
                                            onChange={(e) => setObsAdm(e.target.value)}
                                            placeholder="Notas internas de autorización, presupuestos, copagos..."
                                            style={{
                                                width: '100%',
                                                boxSizing: 'border-box',
                                                padding: '8px 10px',
                                                borderRadius: '9px',
                                                border: '1px solid #86EFAC',
                                                background: '#FFFFFF',
                                                fontSize: '0.78rem',
                                                color: '#0F172A',
                                                fontFamily: 'inherit',
                                                resize: 'vertical',
                                                outline: 'none',
                                            }}
                                        />
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginTop: '8px' }}>
                                            {commentTemplates.length > 0 && (
                                                <select
                                                    defaultValue=""
                                                    onChange={(e) => {
                                                        if (e.target.value) {
                                                            setObsAdm((prev) => prev.trim() ? `${prev.trim()}\n${e.target.value}` : e.target.value);
                                                            e.target.value = '';
                                                        }
                                                    }}
                                                    style={{
                                                        padding: '5px 10px',
                                                        borderRadius: '8px',
                                                        border: '1px solid #86EFAC',
                                                        fontSize: '0.74rem',
                                                        fontWeight: 600,
                                                        color: '#166534',
                                                        background: '#FFFFFF',
                                                        outline: 'none',
                                                        cursor: 'pointer',
                                                    }}
                                                >
                                                    <option value="">📋 Plantillas guardadas...</option>
                                                    {commentTemplates.map((t, i) => (
                                                        <option key={i} value={t}>
                                                            {t.length > 42 ? t.substring(0, 42) + '...' : t}
                                                        </option>
                                                    ))}
                                                </select>
                                            )}
                                            {obsAdm.trim() && !commentTemplates.includes(obsAdm.trim()) && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setCommentTemplates((prev) => [...prev, obsAdm.trim()]);
                                                        addToast?.('Plantilla guardada ✅', 'success');
                                                    }}
                                                    title="Guardar este texto como plantilla reutilizable"
                                                    style={{
                                                        padding: '5px 10px',
                                                        borderRadius: '8px',
                                                        background: '#FFFFFF',
                                                        border: '1px dashed #4ADE80',
                                                        color: '#15803D',
                                                        fontSize: '0.72rem',
                                                        fontWeight: 700,
                                                        cursor: 'pointer',
                                                    }}
                                                >
                                                    + Guardar como plantilla
                                                </button>
                                            )}
                                            {obsAdm.trim() && commentTemplates.includes(obsAdm.trim()) && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setCommentTemplates((prev) => prev.filter((t) => t !== obsAdm.trim()));
                                                        addToast?.('Plantilla eliminada', 'info');
                                                    }}
                                                    title="Eliminar esta plantilla"
                                                    style={{
                                                        padding: '5px 9px',
                                                        borderRadius: '8px',
                                                        background: '#FEF2F2',
                                                        border: '1px dashed #FCA5A5',
                                                        color: '#DC2626',
                                                        fontSize: '0.72rem',
                                                        fontWeight: 700,
                                                        cursor: 'pointer',
                                                        display: 'inline-flex',
                                                        alignItems: 'center',
                                                        gap: '4px',
                                                    }}
                                                >
                                                    <Trash2 size={12} /> Quitar plantilla
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            )}

                            {activeTab === 'presupuestos' && (
                                <div className="sd360-swap" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                                    <div style={{
                                        padding: '12px 14px',
                                        borderRadius: '10px',
                                        background: '#F0FDF4',
                                        border: '1px solid #BBF7D0',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        flexWrap: 'wrap',
                                        gap: '8px',
                                    }}>
                                        <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#166534' }}>
                                            Presupuestos Quirúrgicos y Descartables de {surgery.nombre}
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setActiveTab('whatsapp')}
                                            style={{
                                                display: 'inline-flex', alignItems: 'center', gap: '5px',
                                                padding: '5px 10px', borderRadius: '8px', border: 'none',
                                                background: '#16A34A', color: '#FFFFFF',
                                                fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer',
                                            }}
                                        >
                                            <MessageSquare size={12} />
                                            Ir al Chat
                                        </button>
                                    </div>

                                    <BudgetCollapsible
                                        idPaciente={surgery.id_paciente}
                                        patientName={surgery.nombre}
                                    />

                                    <DescartablesModuleCollapsible
                                        surgery={surgery}
                                        patient={patientData}
                                        currentUser={currentUser}
                                    />
                                </div>
                            )}

                            {activeTab === 'whatsapp' && (
                                !normalizedPhone ? (
                                    <div style={{
                                        margin: '20px', padding: '28px 16px', textAlign: 'center', borderRadius: '12px',
                                        background: '#F8FAFC', border: '1px dashed #CBD5E1', fontSize: '0.82rem', color: '#64748B',
                                    }}>
                                        Este paciente no tiene teléfono cargado. Tocá el botón de teléfono arriba para agregarlo.
                                    </div>
                                ) : (
                                    <div className="sd360-swap" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
                                        <ChatWindow
                                            key={`drawer-chat-${surgery.id}-${normalizedPhone}`}
                                            open={true}
                                            embedded={true}
                                            onClose={() => onClose?.()}
                                            patientName={surgery.nombre}
                                            patientPhone={surgery.telefono}
                                            defaultLineId="line_b"
                                            lockLineId="line_b"
                                            patientContext={{
                                                surgeryId: surgery.id,
                                                surgery,
                                                obraSocial: surgery.obra_social || '',
                                                fechaCirugia: surgery.fecha_cirugia || '',
                                                medico: surgery.medico || '',
                                                idPaciente: surgery.id_paciente || null,
                                                dni: surgery.dni || patientData?.dni || null,
                                            }}
                                            onSurgeryStatusChanged={(sid, nextSt) => {
                                                onSurgeryUpdated?.(sid, { status: nextSt });
                                            }}
                                            addToast={addToast}
                                        />
                                    </div>
                                )
                            )}

                            {activeTab === 'historial' && (
                                <div className="sd360-swap" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                                    {/* Datos del paciente SALUS */}
                                    <div style={{
                                        padding: '12px 14px',
                                        borderRadius: '12px',
                                        background: '#F8FAFC',
                                        border: '1px solid #E2E8F0',
                                        fontSize: '0.74rem',
                                        display: 'grid',
                                        gridTemplateColumns: '1fr 1fr',
                                        gap: '8px 12px',
                                    }}>
                                        <div><span style={{ color: '#64748B' }}>ID Paciente:</span><br /><strong>{surgery.id_paciente || '—'}</strong></div>
                                        <div><span style={{ color: '#64748B' }}>DNI:</span><br /><strong>{displayDni || '—'}</strong></div>
                                        <div><span style={{ color: '#64748B' }}>Edad / Sexo:</span><br /><strong>{patientData?.edad ? `${patientData.edad} años` : '—'}{patientData?.sexo ? ` · ${patientData.sexo}` : ''}</strong></div>
                                        <div><span style={{ color: '#64748B' }}>Sala / Agenda:</span><br /><strong>{surgery.quirofano || surgery.grupo_agendas || '—'}</strong></div>
                                    </div>

                                    {patientData?.nota && (
                                        <div style={{
                                            padding: '10px 12px',
                                            borderRadius: '10px',
                                            background: '#FEF2F2',
                                            border: '1px solid #FECACA',
                                            fontSize: '0.75rem',
                                            color: '#991B1B',
                                        }}>
                                            <strong>⚠️ Nota del paciente (SALUS):</strong> {patientData.nota}
                                        </div>
                                    )}

                                    {/* Seguimiento interno / Log de notas del equipo */}
                                    <div>
                                        <div style={{
                                            fontSize: '0.7rem',
                                            fontWeight: 800,
                                            color: '#003B73',
                                            textTransform: 'uppercase',
                                            letterSpacing: '0.05em',
                                            marginBottom: '8px',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                        }}>
                                            <span>📝 Seguimiento interno del paciente ({comments.length})</span>
                                        </div>

                                        {loadingComments ? (
                                            <div style={{ padding: '12px', textAlign: 'center', color: '#94A3B8', fontSize: '0.75rem' }}>
                                                <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> Cargando notas...
                                            </div>
                                        ) : comments.length > 0 ? (
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '10px' }}>
                                                {comments.map((c) => (
                                                    <div key={c.id} style={{
                                                        padding: '9px 11px',
                                                        borderRadius: '10px',
                                                        background: '#FFFFFF',
                                                        border: '1px solid #E2E8F0',
                                                        fontSize: '0.75rem',
                                                    }}>
                                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', marginBottom: '3px' }}>
                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                                <span style={{ fontWeight: 700, color: '#4F46E5', fontSize: '0.71rem' }}>{c.user_name}</span>
                                                                <span style={{ color: '#94A3B8', fontSize: '0.66rem' }}>
                                                                    {c.created_at ? new Date(c.created_at).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''}
                                                                </span>
                                                            </div>
                                                            {onDeleteComment && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => onDeleteComment(c.id, surgery.id_paciente, surgery.id)}
                                                                    title="Eliminar nota"
                                                                    style={{ background: 'none', border: 'none', color: '#94A3B8', cursor: 'pointer', padding: '2px' }}
                                                                >
                                                                    <Trash2 size={12} />
                                                                </button>
                                                            )}
                                                        </div>
                                                        <div style={{ color: '#334155', lineHeight: 1.4 }}>{c.comment}</div>
                                                    </div>
                                                ))}
                                            </div>
                                        ) : (
                                            <div style={{ fontSize: '0.74rem', color: '#94A3B8', padding: '10px', textAlign: 'center', background: '#F8FAFC', borderRadius: '9px', marginBottom: '8px' }}>
                                                Sin notas internas de seguimiento todavía.
                                            </div>
                                        )}

                                        {onAddComment && (
                                            <div style={{ display: 'flex', gap: '6px' }}>
                                                <input
                                                    type="text"
                                                    value={newCommentDraft}
                                                    onChange={(e) => setNewCommentDraft(e.target.value)}
                                                    onKeyDown={(e) => { if (e.key === 'Enter') handleSubmitComment(); }}
                                                    placeholder="Agregar nota de seguimiento..."
                                                    style={{
                                                        flex: 1,
                                                        padding: '7px 10px',
                                                        borderRadius: '8px',
                                                        border: '1px solid #CBD5E1',
                                                        fontSize: '0.76rem',
                                                        outline: 'none',
                                                    }}
                                                />
                                                <button
                                                    type="button"
                                                    disabled={submittingComment || !newCommentDraft.trim()}
                                                    onClick={handleSubmitComment}
                                                    style={{
                                                        padding: '7px 12px',
                                                        borderRadius: '8px',
                                                        border: 'none',
                                                        background: '#003B73',
                                                        color: '#FFFFFF',
                                                        fontSize: '0.73rem',
                                                        fontWeight: 700,
                                                        cursor: submittingComment ? 'wait' : 'pointer',
                                                        opacity: (!newCommentDraft.trim() || submittingComment) ? 0.6 : 1,
                                                    }}
                                                >
                                                    Agregar
                                                </button>
                                            </div>
                                        )}
                                    </div>

                                    {/* Historial completo de cambios de estado y eventos (surgery_events) */}
                                    <div>
                                        <div style={{
                                            fontSize: '0.7rem',
                                            fontWeight: 800,
                                            color: '#003B73',
                                            textTransform: 'uppercase',
                                            letterSpacing: '0.05em',
                                            marginBottom: '8px',
                                        }}>
                                            📜 Historial de cambios de estado ({surgeryEvents.length})
                                        </div>
                                        {surgeryEvents.length > 0 ? (
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                                                {surgeryEvents.slice().reverse().map((evt, i) => {
                                                    const fromCfg = SURGERY_STATUS_CONFIG[evt.from_status];
                                                    const toCfg = SURGERY_STATUS_CONFIG[evt.to_status];
                                                    const isNotification = evt.event_type?.includes('notif') || evt.details?.includes('Notificación');
                                                    const isProblem = evt.to_status === 'rojo' || evt.details?.includes('Problema');
                                                    const isManual = evt.details?.includes('manual') || evt.performed_by === 'operador';
                                                    const eventIcon = isProblem ? '🔴' : isNotification ? '📨' : isManual ? '✋' : '⚡';

                                                    return (
                                                        <div key={evt.id || i} style={{
                                                            padding: '9px 11px',
                                                            borderRadius: '10px',
                                                            background: i === 0 ? '#EFF6FF' : '#F8FAFC',
                                                            border: `1px solid ${i === 0 ? '#BFDBFE' : '#E2E8F0'}`,
                                                            fontSize: '0.74rem',
                                                            display: 'flex',
                                                            flexDirection: 'column',
                                                            gap: '4px',
                                                        }}>
                                                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                                                                <span style={{ fontWeight: 700, color: '#0F172A' }}>
                                                                    {eventIcon} {evt.details || evt.event_type || 'Evento de estado'}
                                                                </span>
                                                                <span style={{ fontSize: '0.65rem', color: '#64748B', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
                                                                    {evt.created_at ? new Date(evt.created_at).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''}
                                                                </span>
                                                            </div>
                                                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
                                                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                                                                    {fromCfg && (
                                                                        <span style={{
                                                                            padding: '1px 7px', borderRadius: '999px',
                                                                            background: fromCfg.bg, color: fromCfg.color,
                                                                            fontSize: '0.65rem', fontWeight: 700,
                                                                        }}>
                                                                            {fromCfg.label}
                                                                        </span>
                                                                    )}
                                                                    {fromCfg && toCfg && <ArrowRight size={11} color="#94A3B8" />}
                                                                    {toCfg && (
                                                                        <span style={{
                                                                            padding: '1px 7px', borderRadius: '999px',
                                                                            background: toCfg.bg, color: toCfg.color,
                                                                            fontSize: '0.65rem', fontWeight: 700,
                                                                        }}>
                                                                            {toCfg.label}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                {evt.performed_by && (
                                                                    <span style={{ fontSize: '0.67rem', color: '#475569', fontWeight: 600 }}>
                                                                        por {evt.performed_by}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        ) : (
                                            <div style={{ fontSize: '0.75rem', color: '#94A3B8', padding: '12px', textAlign: 'center', background: '#F8FAFC', borderRadius: '10px' }}>
                                                Sin cambios de estado registrados para esta cirugía.
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Footer (margen derecho extra para que el botón flotante de Beto no tape Guardar) */}
                        {activeTab === 'gestion' && (
                            <div style={{
                                padding: '12px 84px 12px 20px',
                                borderTop: '1px solid #E2E8F0',
                                background: '#FFFFFF',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '10px',
                                flexShrink: 0,
                            }}>
                                <button
                                    type="button"
                                    onClick={() => onOpenEditModal?.(surgery)}
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '5px',
                                        padding: '8px 12px',
                                        borderRadius: '9px',
                                        border: '1px solid #CBD5E1',
                                        background: '#FFFFFF',
                                        color: '#334155',
                                        fontSize: '0.75rem',
                                        fontWeight: 700,
                                        cursor: 'pointer',
                                    }}
                                >
                                    <Edit3 size={13} />
                                    Editar completo
                                </button>
                                <button
                                    type="button"
                                    disabled={savingNotes}
                                    onClick={handleSaveNotes}
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '6px',
                                        padding: '8px 16px',
                                        borderRadius: '9px',
                                        border: 'none',
                                        background: '#003B73',
                                        color: '#FFFFFF',
                                        fontSize: '0.76rem',
                                        fontWeight: 700,
                                        cursor: savingNotes ? 'wait' : 'pointer',
                                    }}
                                >
                                    {savingNotes ? <Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} /> : null}
                                    {savingNotes ? 'Guardando...' : 'Guardar cambios'}
                                </button>
                            </div>
                        )}
                    </div>
                )}
            </aside>
        </>
    );
}
