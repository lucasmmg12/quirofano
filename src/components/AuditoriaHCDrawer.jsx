/**
 * AuditoriaHCDrawer.jsx
 * Monitor Hospitalario de Auditoría de Historias Clínicas — Estética Sanatorio Argentino (Propuesta 2).
 *
 * Diseño:
 *  - Sidebar izquierdo Azul Institucional (#003B73 → #002B54) con ficha de cama/paciente,
 *    trazabilidad por barras verticales agrupadas por mes, métricas limpias y botón "Copiar reclamo WhatsApp"
 *  - Área clínica derecha en fondo limpio (#F4F7FB) con pestañas (Solo Desvíos / Todas / Foja & Alta / Dictamen)
 *    y tarjetas médicas blancas minimalistas con fina línea lateral de estado (sin rellenos chillones)
 */
import { useState, useEffect, useMemo } from 'react';
import {
    X, Scissors, ShieldCheck, ClipboardCopy, Check,
    AlertTriangle, AlertCircle, Clock, Info, Save, Loader2, BedDouble
} from 'lucide-react';

const ESTADOS_GESTION = ['En Revisión', 'Notificado', 'Corregido', 'Aprobado'];

const MONTH_ABBR_ES = [
    'ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN',
    'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC',
];

function fmtDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso).slice(0, 10);
    return d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function parseTimelineDate(raw) {
    const str = String(raw || '').trim();
    let dd = '01', mm = '01', yyyy = '2026';
    const mAr = str.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    const mIso = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (mAr) [, dd, mm, yyyy] = mAr;
    else if (mIso) [, yyyy, mm, dd] = mIso;
    const mIdx = Math.max(0, Math.min(11, parseInt(mm, 10) - 1));
    return {
        dd,
        dayNum: String(parseInt(dd, 10)),
        mm,
        yyyy,
        monthKey: `${yyyy}-${mm}`,
        monthLabel: `${MONTH_ABBR_ES[mIdx]} ${yyyy}`,
        shortDate: `${dd}/${mm}`,
    };
}

export default function AuditoriaHCDrawer({
    open,
    row,
    detalle,
    loadingDetalle,
    draft,
    saving,
    onDraftChange,
    onSaveGestion,
    onClose,
    addToast,
}) {
    const [activeView, setActiveView] = useState('desvios'); // 'desvios' | 'todas' | 'foja' | 'dictamen'
    const [selectedDayIdx, setSelectedDayIdx] = useState(null);
    const [copied, setCopied] = useState(false);

    const timeline = useMemo(() => {
        const raw = Array.isArray(detalle?.timeline) ? detalle.timeline : [];
        return raw.map((d, idx) => ({
            ...d,
            _idx: idx,
            _parsed: parseTimelineDate(d.fecha),
        }));
    }, [detalle]);

    const { gapDays, dupDays, okDays, months, desviosList } = useMemo(() => {
        const gaps = [];
        const dups = [];
        const oks = [];
        const desvios = [];
        const monthMap = new Map();

        for (const d of timeline) {
            if (d.status === 'GAP') {
                gaps.push(d);
                desvios.push(d);
            } else if (d.status === 'DUPLICADO') {
                dups.push(d);
                desvios.push(d);
            } else if (d.status !== 'EXENTO') {
                oks.push(d);
            }

            const mk = d._parsed.monthKey;
            if (!monthMap.has(mk)) {
                monthMap.set(mk, { key: mk, label: d._parsed.monthLabel, items: [] });
            }
            monthMap.get(mk).items.push(d);
        }

        // Mostrar desvíos más recientes primero (GAPs arriba)
        desvios.sort((a, b) => {
            if (a.status === 'GAP' && b.status !== 'GAP') return -1;
            if (a.status !== 'GAP' && b.status === 'GAP') return 1;
            return b._idx - a._idx;
        });

        return {
            gapDays: gaps,
            dupDays: dups,
            okDays: oks,
            months: Array.from(monthMap.values()),
            desviosList: desvios,
        };
    }, [timeline]);

    useEffect(() => {
        if (!open || !row?.id_admision) return;
        setActiveView('desvios');
        setSelectedDayIdx(null);
        setCopied(false);
    }, [open, row?.id_admision]);

    useEffect(() => {
        if (!open) return;
        const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, onClose]);

    const handleCopyReclamo = () => {
        if (!row) return;
        const parts = [];
        if (gapDays.length > 0) {
            parts.push(`faltan ${gapDays.length} evoluciones (${gapDays.map((d) => d._parsed.shortDate).join(', ')})`);
        }
        if (dupDays.length > 0) {
            parts.push(`${dupDays.length} evolución/es duplicada/s (${dupDays.map((d) => d._parsed.shortDate).join(', ')})`);
        }
        if (row.foja_faltante) parts.push('falta Foja Quirúrgica');
        if (row.foja_incompleta) parts.push('Foja Quirúrgica incompleta');
        if (row.alta_medica_faltante) parts.push('falta Alta Médica');
        if (row.epicrisis_faltante) parts.push('falta Epicrisis');

        const resumen = parts.length > 0 ? parts.join(' · ') : (row.inconsistencias_resumen || []).join(' · ') || 'sin desvíos pendientes';
        const text = `Auditoría HC — Paciente ${row.paciente} (Adm ${row.numero_admision}${row.habitacion ? `, Hab ${row.habitacion}` : ''}): ${resumen}. Por favor regularizar en SALUS.`;

        navigator.clipboard?.writeText(text).then(() => {
            setCopied(true);
            addToast?.('📋 Reclamo copiado listo para pegar en WhatsApp', 'success');
            setTimeout(() => setCopied(false), 2500);
        }).catch(() => {
            addToast?.('No se pudo copiar al portapapeles', 'error');
        });
    };

    const handleTickClick = (d) => {
        if (selectedDayIdx === d._idx) {
            setSelectedDayIdx(null);
        } else {
            setSelectedDayIdx(d._idx);
            if (activeView === 'foja' || activeView === 'dictamen') {
                setActiveView(d.status === 'GAP' || d.status === 'DUPLICADO' ? 'desvios' : 'todas');
            }
        }
    };

    const cardsToRender = useMemo(() => {
        if (selectedDayIdx !== null) {
            const found = timeline[selectedDayIdx];
            return found ? [found] : [];
        }
        if (activeView === 'desvios') {
            return desviosList.length > 0 ? desviosList : timeline;
        }
        return [...timeline].reverse();
    }, [selectedDayIdx, activeView, desviosList, timeline]);

    const gapDatesShort = gapDays.slice(0, 4).map((d) => d._parsed.shortDate).join(', ') + (gapDays.length > 4 ? ` +${gapDays.length - 4}` : '');

    return (
        <>
            <style>{`
                .ahc2-backdrop {
                    position: fixed;
                    inset: 0;
                    background: rgba(11, 25, 44, 0.38);
                    backdrop-filter: blur(2px);
                    opacity: 0;
                    pointer-events: none;
                    transition: opacity 250ms ease;
                    z-index: 9995;
                }
                .ahc2-backdrop.is-open {
                    opacity: 1;
                    pointer-events: auto;
                }
                .ahc2-drawer {
                    position: fixed;
                    top: 0;
                    right: 0;
                    bottom: 0;
                    width: min(980px, 96vw);
                    background: #F4F7FB;
                    box-shadow: -16px 0 48px rgba(11, 25, 44, 0.28);
                    display: grid;
                    grid-template-columns: 315px 1fr;
                    transform: translateX(104%);
                    opacity: 0;
                    pointer-events: none;
                    transition: transform 320ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease;
                    z-index: 9996;
                    font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
                    -webkit-font-smoothing: antialiased;
                }
                .ahc2-drawer.is-open {
                    transform: translateX(0);
                    opacity: 1;
                    pointer-events: auto;
                }
                @media (max-width: 820px) {
                    .ahc2-drawer {
                        grid-template-columns: 1fr;
                        overflow-y: auto;
                    }
                }
                .ahc2-tick {
                    height: 28px;
                    border-radius: 5px;
                    border: none;
                    color: #FFFFFF;
                    font-size: 0.64rem;
                    font-weight: 700;
                    display: flex;
                    align-items: flex-end;
                    justify-content: center;
                    padding-bottom: 3px;
                    cursor: pointer;
                    transition: transform 0.1s ease, filter 0.1s ease;
                }
                .ahc2-tick:hover {
                    transform: translateY(-2px);
                    filter: brightness(1.1);
                }
            `}</style>

            <div className={`ahc2-backdrop ${open ? 'is-open' : ''}`} onClick={onClose} />

            <aside className={`ahc2-drawer ${open ? 'is-open' : ''}`} aria-label="Monitor Hospitalario de Auditoría HC">
                {row && (
                    <>
                        {/* ═══════════ SIDEBAR AZUL SANATORIO ARGENTINO ═══════════ */}
                        <div style={{
                            background: 'linear-gradient(180deg, #003B73 0%, #00274D 100%)',
                            color: '#FFFFFF',
                            padding: '22px 18px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '16px',
                            overflowY: 'auto',
                        }}>
                            {/* Tarjeta de Cama & Paciente */}
                            <div style={{
                                background: 'rgba(255, 255, 255, 0.09)',
                                border: '1px solid rgba(255, 255, 255, 0.16)',
                                borderRadius: '12px',
                                padding: '14px',
                            }}>
                                <div style={{
                                    display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap',
                                    fontSize: '0.67rem', fontWeight: 700, color: '#7DD3FC',
                                    textTransform: 'uppercase', letterSpacing: '0.04em',
                                }}>
                                    <BedDouble size={13} />
                                    <span>{row.habitacion || 'SIN HAB.'}</span>
                                    {row.es_uci && <span>· UCI</span>}
                                    <span>· {row.es_internado_activo ? 'INTERNADO' : 'ALTA'}</span>
                                </div>
                                <div style={{
                                    fontFamily: "'Montserrat', 'Inter', sans-serif",
                                    fontSize: '1.04rem', fontWeight: 700, color: '#FFFFFF',
                                    margin: '6px 0 4px', lineHeight: 1.25, letterSpacing: '-0.01em',
                                }}>
                                    {row.paciente}
                                </div>
                                <div style={{ fontSize: '0.74rem', color: '#E0F2FE', fontWeight: 500 }}>
                                    {row.numero_admision} · {row.obra_social || '—'}
                                </div>
                                <div style={{ fontSize: '0.72rem', color: '#94A3B8', marginTop: '5px' }}>
                                    Dr/a. {row.medico_cabecera || '—'}
                                </div>
                                <div style={{ fontSize: '0.71rem', color: '#94A3B8', marginTop: '3px' }}>
                                    {fmtDate(row.fecha_ingreso)} → {row.fecha_alta ? fmtDate(row.fecha_alta) : 'Actual'} ({row.dias_estadia}d)
                                </div>
                            </div>

                            {/* Trazabilidad por Barras Verticales (agrupada por mes) */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                {loadingDetalle ? (
                                    <div style={{ fontSize: '0.74rem', color: '#BAE6FD', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} />
                                        Cargando trazabilidad...
                                    </div>
                                ) : months.map((m) => (
                                    <div key={m.key}>
                                        <div style={{
                                            fontSize: '0.68rem', fontWeight: 700, color: '#BAE6FD',
                                            textTransform: 'uppercase', letterSpacing: '0.04em',
                                            display: 'flex', justifyContent: 'space-between', marginBottom: '6px',
                                        }}>
                                            <span>Trazabilidad ({m.items.length}d)</span>
                                            <span>{m.label}</span>
                                        </div>
                                        <div style={{
                                            display: 'grid',
                                            gridTemplateColumns: `repeat(${Math.min(15, Math.max(7, m.items.length))}, 1fr)`,
                                            gap: '4px',
                                        }}>
                                            {m.items.map((d) => {
                                                const bg = d.status === 'GAP'
                                                    ? '#EF4444'
                                                    : d.status === 'DUPLICADO'
                                                        ? '#F59E0B'
                                                        : d.status === 'EXENTO'
                                                            ? '#64748B'
                                                            : '#10B981';
                                                const isSel = selectedDayIdx === d._idx;
                                                return (
                                                    <button
                                                        key={d._idx}
                                                        type="button"
                                                        className="ahc2-tick"
                                                        onClick={() => handleTickClick(d)}
                                                        title={`${d.fecha} — ${d.status}${d.profesional ? ` · ${d.profesional}` : ''}`}
                                                        style={{
                                                            background: bg,
                                                            outline: isSel ? '2px solid #FFFFFF' : 'none',
                                                            outlineOffset: '1px',
                                                        }}
                                                    >
                                                        {d._parsed.dayNum}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                ))}
                            </div>

                            {/* Resumen Estadístico Limpio */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                                <div style={{
                                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                                    padding: '9px 12px', borderRadius: '8px',
                                    background: 'rgba(255,255,255,0.08)', fontSize: '0.78rem',
                                }}>
                                    <span style={{ color: '#E2E8F0' }}>Evoluciones OK</span>
                                    <strong style={{ color: '#6EE7B7' }}>{okDays.length} días</strong>
                                </div>
                                <div style={{
                                    display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px',
                                    padding: '9px 12px', borderRadius: '8px',
                                    background: 'rgba(255,255,255,0.08)', fontSize: '0.78rem',
                                }}>
                                    <span style={{ color: '#E2E8F0' }}>Sin evolución (GAP)</span>
                                    <strong style={{ color: gapDays.length > 0 ? '#FCA5A5' : '#6EE7B7', textAlign: 'right' }}>
                                        {gapDays.length > 0 ? `${gapDays.length}d (${gapDatesShort})` : '0 días'}
                                    </strong>
                                </div>
                                <div style={{
                                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                                    padding: '9px 12px', borderRadius: '8px',
                                    background: 'rgba(255,255,255,0.08)', fontSize: '0.78rem',
                                }}>
                                    <span style={{ color: '#E2E8F0' }}>Copy-Paste 100%</span>
                                    <strong style={{ color: dupDays.length > 0 ? '#FDE68A' : '#6EE7B7' }}>
                                        {dupDays.length} días
                                    </strong>
                                </div>
                            </div>

                            {/* CTA Principal WhatsApp */}
                            <button
                                type="button"
                                onClick={handleCopyReclamo}
                                style={{
                                    marginTop: 'auto',
                                    padding: '11px 14px',
                                    borderRadius: '10px',
                                    border: 'none',
                                    background: copied ? '#059669' : '#0077CC',
                                    color: '#FFFFFF',
                                    fontSize: '0.8rem',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '7px',
                                    boxShadow: '0 4px 14px rgba(0, 119, 204, 0.35)',
                                }}
                            >
                                {copied ? <Check size={15} /> : <ClipboardCopy size={15} />}
                                <span>{copied ? 'Reclamo copiado ✓' : 'Copiar reclamo WhatsApp'}</span>
                            </button>
                        </div>

                        {/* ═══════════ ÁREA CLÍNICA DERECHA (TARJETAS BLANCAS) ═══════════ */}
                        <div style={{
                            display: 'flex',
                            flexDirection: 'column',
                            minHeight: 0,
                            background: '#F4F7FB',
                            position: 'relative',
                            overflow: 'hidden',
                        }}>
                            {/* Marca de agua institucional Sanatorio Argentino */}
                            <div
                                aria-hidden="true"
                                style={{
                                    position: 'absolute',
                                    inset: '62px 0 0 0',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    pointerEvents: 'none',
                                    userSelect: 'none',
                                    zIndex: 0,
                                    padding: '32px',
                                }}
                            >
                                <img
                                    src="/logosanatorio.png"
                                    alt=""
                                    style={{
                                        width: 'min(340px, 60%)',
                                        maxHeight: '280px',
                                        objectFit: 'contain',
                                        opacity: 0.065,
                                        filter: 'grayscale(15%)',
                                    }}
                                />
                            </div>

                            {/* Barra superior de pestañas + estado + cerrar */}
                            <div style={{
                                position: 'relative',
                                zIndex: 2,
                                padding: '14px 22px',
                                background: '#FFFFFF',
                                borderBottom: '1px solid #E2E8F0',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                flexWrap: 'wrap',
                                gap: '10px',
                                flexShrink: 0,
                            }}>
                                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                                    {[
                                        { id: 'desvios', label: `Solo Desvíos (${desviosList.length})` },
                                        { id: 'todas', label: `Todas (${timeline.length})` },
                                        { id: 'foja', label: 'Foja Qx & Alta' },
                                        { id: 'dictamen', label: 'Dictamen' },
                                    ].map((t) => {
                                        const active = activeView === t.id && selectedDayIdx === null;
                                        return (
                                            <button
                                                key={t.id}
                                                type="button"
                                                onClick={() => { setSelectedDayIdx(null); setActiveView(t.id); }}
                                                style={{
                                                    padding: '7px 13px',
                                                    borderRadius: '8px',
                                                    border: active ? '1px solid #003B73' : '1px solid #CBD5E1',
                                                    background: active ? '#003B73' : '#FFFFFF',
                                                    color: active ? '#FFFFFF' : '#003B73',
                                                    fontSize: '0.76rem',
                                                    fontWeight: 700,
                                                    cursor: 'pointer',
                                                }}
                                            >
                                                {t.label}
                                            </button>
                                        );
                                    })}
                                </div>

                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                    <span style={{
                                        padding: '4px 10px', borderRadius: '999px',
                                        background: '#EFF6FF', color: '#003B73', border: '1px solid #BFDBFE',
                                        fontSize: '0.71rem', fontWeight: 700,
                                    }}>
                                        Estado: {row.estado_gestion || 'En Revisión'}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={onClose}
                                        title="Cerrar (Esc)"
                                        style={{
                                            width: '32px', height: '32px', borderRadius: '8px',
                                            border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#475569',
                                            display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
                                        }}
                                    >
                                        <X size={16} />
                                    </button>
                                </div>
                            </div>

                            {/* Cuerpo scrollable */}
                            <div style={{
                                position: 'relative',
                                zIndex: 1,
                                flex: 1,
                                overflowY: 'auto',
                                padding: '18px 22px',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '12px',
                            }}>
                                {loadingDetalle ? (
                                    <div style={{ padding: '48px 16px', textAlign: 'center', color: '#64748B', fontSize: '0.84rem' }}>
                                        <Loader2 size={22} style={{ animation: 'spin 1s linear infinite', marginBottom: '8px' }} />
                                        <div>Cargando evoluciones y fojas de SALUS...</div>
                                    </div>
                                ) : (activeView === 'desvios' || activeView === 'todas') ? (
                                    <>
                                        {selectedDayIdx !== null && timeline[selectedDayIdx] && (
                                            <div style={{
                                                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                                padding: '8px 12px', borderRadius: '9px',
                                                background: '#EFF6FF', border: '1px solid #BFDBFE',
                                                fontSize: '0.76rem', color: '#003B73', fontWeight: 700,
                                            }}>
                                                <span>Mostrando día seleccionado: {timeline[selectedDayIdx].fecha}</span>
                                                <button
                                                    type="button"
                                                    onClick={() => setSelectedDayIdx(null)}
                                                    style={{
                                                        border: 'none', background: '#003B73', color: '#FFFFFF',
                                                        padding: '3px 10px', borderRadius: '6px',
                                                        fontSize: '0.71rem', fontWeight: 700, cursor: 'pointer',
                                                    }}
                                                >
                                                    Ver todos
                                                </button>
                                            </div>
                                        )}

                                        {cardsToRender.length === 0 ? (
                                            <div style={{
                                                padding: '36px 18px', textAlign: 'center',
                                                background: '#FFFFFF', borderRadius: '12px', border: '1px solid #E2E8F0',
                                                color: '#64748B', fontSize: '0.84rem',
                                            }}>
                                                No se registran desvíos para esta internación.
                                            </div>
                                        ) : cardsToRender.map((d) => {
                                            const isGap = d.status === 'GAP';
                                            const isDup = d.status === 'DUPLICADO';
                                            const isEx = d.status === 'EXENTO';
                                            const leftColor = isGap ? '#DC2626' : isDup ? '#D97706' : isEx ? '#94A3B8' : '#059669';
                                            const badgeBg = isGap ? '#FEF2F2' : isDup ? '#FFFBEB' : isEx ? '#F1F5F9' : '#ECFDF5';
                                            const badgeColor = isGap ? '#B91C1C' : isDup ? '#B45309' : isEx ? '#475569' : '#047857';

                                            return (
                                                <div
                                                    key={d._idx}
                                                    style={{
                                                        background: '#FFFFFF',
                                                        borderRadius: '11px',
                                                        border: '1px solid #E2E8F0',
                                                        borderLeft: `4px solid ${leftColor}`,
                                                        padding: '14px 18px',
                                                        boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
                                                    }}
                                                >
                                                    <div style={{
                                                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                                                        flexWrap: 'wrap', gap: '8px', marginBottom: '6px',
                                                    }}>
                                                        <strong style={{ fontSize: '0.86rem', color: '#0F172A' }}>
                                                            {d.fecha} — {d.profesional ? `Dr/a. ${d.profesional}` : (d.detalle || 'Sin evolución registrada')}
                                                        </strong>
                                                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                                            {d.hasFoja && (
                                                                <span style={{
                                                                    padding: '2px 8px', borderRadius: '999px',
                                                                    background: '#EFF6FF', color: '#003B73',
                                                                    fontSize: '0.68rem', fontWeight: 700,
                                                                }}>
                                                                    FQ
                                                                </span>
                                                            )}
                                                            <span style={{
                                                                padding: '3px 9px', borderRadius: '999px',
                                                                background: badgeBg, color: badgeColor,
                                                                fontSize: '0.7rem', fontWeight: 700,
                                                            }}>
                                                                {isDup ? 'Copy-Paste 100%' : d.status}
                                                            </span>
                                                        </div>
                                                    </div>

                                                    {d.profesional && d.detalle && (
                                                        <div style={{ fontSize: '0.73rem', color: '#64748B', fontWeight: 600, marginBottom: '4px' }}>
                                                            {d.detalle}
                                                        </div>
                                                    )}

                                                    <div style={{
                                                        fontSize: '0.82rem', color: '#334155', lineHeight: 1.55,
                                                        whiteSpace: 'pre-wrap',
                                                    }}>
                                                        {d.extracto || (isGap
                                                            ? 'No se registró evolución médica en la jornada ni en guardia nocturna (00:00–06:00).'
                                                            : 'Evolución registrada en SALUS.')}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </>
                                ) : activeView === 'foja' ? (
                                    <>
                                        {/* Foja Quirúrgica */}
                                        <div style={{
                                            background: '#FFFFFF', borderRadius: '11px', border: '1px solid #E2E8F0',
                                            borderLeft: `4px solid ${row.foja_faltante ? '#DC2626' : row.foja_incompleta ? '#D97706' : '#0056A6'}`,
                                            padding: '16px 18px',
                                        }}>
                                            <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#003B73', textTransform: 'uppercase', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                <Scissors size={14} /> Foja Quirúrgica y Quirófano
                                            </div>
                                            {row.es_video_endoscopia ? (
                                                <div style={{ fontSize: '0.82rem', color: '#115E59', display: 'flex', gap: '7px', alignItems: 'flex-start' }}>
                                                    <Info size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
                                                    <span>Procedimiento de <strong>Video Endoscopía</strong> ({row.proceso || detalle?.cirugias?.[0]?.nombre || 'Endoscopía'}). Exenta de Foja Quirúrgica.</span>
                                                </div>
                                            ) : row.foja_faltante ? (
                                                <div style={{ fontSize: '0.82rem', color: '#991B1B', display: 'flex', gap: '7px', alignItems: 'flex-start' }}>
                                                    <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
                                                    <div>
                                                        <strong>Falta Foja Quirúrgica</strong> para cirugía registrada en quirófano:
                                                        {(detalle?.cirugias || []).map((c, i) => (
                                                            <div key={i} style={{ fontSize: '0.77rem', marginTop: '4px', color: '#334155' }}>
                                                                • {c.fecha} — {c.nombre} (Dr/a. {c.cirujano || '—'})
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                            ) : (detalle?.fojas || []).length > 0 ? (
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                                    {detalle.fojas.map((f, idx) => (
                                                        <div key={idx} style={{
                                                            padding: '10px 12px', borderRadius: '9px', fontSize: '0.8rem',
                                                            background: '#F8FAFC', border: '1px solid #E2E8F0',
                                                        }}>
                                                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', fontWeight: 700, color: '#0F172A' }}>
                                                                <span>{f.procedimiento || 'Procedimiento sin especificar'}</span>
                                                                <span>{f.fecha_cirugia} {f.hora_comienzo && `(${f.hora_comienzo}–${f.hora_fin || '?'})`}</span>
                                                            </div>
                                                            <div style={{ fontSize: '0.75rem', color: '#475569', marginTop: '3px' }}>
                                                                Cirujano: {f.cirujano || '—'} · Anestesista: {f.anestesista || '—'}
                                                            </div>
                                                            {f.incompleta && (
                                                                <div style={{ fontSize: '0.75rem', color: '#B45309', fontWeight: 700, marginTop: '5px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                                    <AlertTriangle size={13} /> Campos faltantes: {f.campos_faltantes.join(', ')}
                                                                </div>
                                                            )}
                                                        </div>
                                                    ))}
                                                </div>
                                            ) : (
                                                <p style={{ margin: 0, fontSize: '0.82rem', color: '#64748B' }}>Internación clínica / no quirúrgica.</p>
                                            )}
                                        </div>

                                        {/* Alta Médica & Epicrisis */}
                                        <div style={{
                                            background: '#FFFFFF', borderRadius: '11px', border: '1px solid #E2E8F0',
                                            borderLeft: `4px solid ${row.alta_medica_faltante ? '#DC2626' : '#0056A6'}`,
                                            padding: '16px 18px',
                                        }}>
                                            <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#003B73', textTransform: 'uppercase', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                <ShieldCheck size={14} /> Alta Médica y Epicrisis
                                            </div>
                                            {row.es_internado_activo ? (
                                                <p style={{ margin: 0, fontSize: '0.82rem', color: '#475569', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                    <Clock size={14} color="#0056A6" /> Paciente actualmente internado (auditoría concurrente).
                                                </p>
                                            ) : (
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.82rem' }}>
                                                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                                                        <span style={{ color: '#475569', fontWeight: 600 }}>Alta Médica:</span>
                                                        {detalle?.alta_medica ? (
                                                            <span style={{ color: '#047857', fontWeight: 700 }}>OK · {detalle.alta_medica.fecha} ({detalle.alta_medica.profesional})</span>
                                                        ) : (
                                                            <span style={{ color: row.alta_medica_faltante ? '#B91C1C' : '#64748B', fontWeight: row.alta_medica_faltante ? 700 : 500 }}>
                                                                {row.alta_medica_faltante ? 'Faltante' : 'No requerida / Exenta'}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                                                        <span style={{ color: '#475569', fontWeight: 600 }}>Epicrisis:</span>
                                                        {detalle?.epicrisis ? (
                                                            <span style={{ color: '#047857', fontWeight: 700 }}>OK · {detalle.epicrisis.fecha} ({detalle.epicrisis.profesional})</span>
                                                        ) : (
                                                            <span style={{ color: row.epicrisis_faltante ? '#B45309' : '#64748B', fontWeight: row.epicrisis_faltante ? 700 : 500 }}>
                                                                {row.epicrisis_faltante ? 'Sin epicrisis registrada' : '—'}
                                                            </span>
                                                        )}
                                                    </div>
                                                    {row.motivo_alta && (
                                                        <div style={{ fontSize: '0.76rem', color: '#64748B', paddingTop: '6px', borderTop: '1px solid #F1F5F9' }}>
                                                            Motivo alta adm.: <strong>{row.motivo_alta}</strong>
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    </>
                                ) : (
                                    /* Dictamen del Auditor */
                                    <div style={{
                                        background: '#FFFFFF', borderRadius: '11px', border: '1px solid #E2E8F0',
                                        borderLeft: '4px solid #003B73', padding: '18px 20px',
                                        display: 'flex', flexDirection: 'column', gap: '14px',
                                    }}>
                                        <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#003B73', textTransform: 'uppercase' }}>
                                            Dictamen y Gestión del Auditor Médico
                                        </div>

                                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                            {ESTADOS_GESTION.map((est) => {
                                                const active = (draft?.estado_gestion || 'En Revisión') === est;
                                                return (
                                                    <button
                                                        key={est}
                                                        type="button"
                                                        onClick={() => onDraftChange?.({ ...draft, estado_gestion: est })}
                                                        style={{
                                                            padding: '7px 14px', borderRadius: '8px', cursor: 'pointer',
                                                            border: `1.5px solid ${active ? '#003B73' : '#CBD5E1'}`,
                                                            background: active ? '#003B73' : '#FFFFFF',
                                                            color: active ? '#FFFFFF' : '#334155',
                                                            fontSize: '0.78rem', fontWeight: 700,
                                                        }}
                                                    >
                                                        {est}
                                                    </button>
                                                );
                                            })}
                                        </div>

                                        <div>
                                            <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                                                Observaciones del Auditor
                                            </label>
                                            <textarea
                                                rows={4}
                                                value={draft?.observaciones_auditor || ''}
                                                onChange={(e) => onDraftChange?.({ ...draft, observaciones_auditor: e.target.value })}
                                                placeholder="Ej: Notificado al servicio para regularizar evoluciones faltantes..."
                                                style={{
                                                    width: '100%', boxSizing: 'border-box', padding: '10px 12px',
                                                    borderRadius: '9px', border: '1px solid #CBD5E1',
                                                    fontSize: '0.82rem', fontFamily: 'inherit', resize: 'vertical', outline: 'none',
                                                }}
                                            />
                                        </div>

                                        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                                            <button
                                                type="button"
                                                disabled={saving}
                                                onClick={() => onSaveGestion?.(row)}
                                                style={{
                                                    display: 'inline-flex', alignItems: 'center', gap: '6px',
                                                    padding: '9px 18px', borderRadius: '8px', border: 'none',
                                                    background: '#003B73', color: '#FFFFFF',
                                                    fontSize: '0.8rem', fontWeight: 700,
                                                    cursor: saving ? 'wait' : 'pointer',
                                                    opacity: saving ? 0.65 : 1,
                                                }}
                                            >
                                                <Save size={14} />
                                                <span>{saving ? 'Guardando...' : 'Guardar Dictamen'}</span>
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    </>
                )}
            </aside>
        </>
    );
}
