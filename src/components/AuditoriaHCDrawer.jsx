/**
 * AuditoriaHCDrawer.jsx
 * Drawer Lateral Animado para Auditoría de Historias Clínicas (v2).
 *
 * Estética Calidad-QOAG:
 *  - Mapa Clínico por Mes (Heatmap) para visualizar internaciones largas (NEO/UCI) sin scroll infinito
 *  - Resumen de GAPs en chips clicables + botón "Copiar reclamo para WhatsApp"
 *  - Visor de lectura completa del día seleccionado (sin recortar texto)
 *  - Listado compacto filtrable: "Solo desvíos" (por defecto) vs "Todos los días"
 *  - Pestañas dedicadas para Foja Quirúrgica & Alta/Epicrisis y Dictamen del Auditor
 */
import { useState, useEffect, useMemo } from 'react';
import {
    X, Stethoscope, Scissors, ShieldCheck, ClipboardCopy, Check,
    AlertTriangle, AlertCircle, Clock, Info, Save, FileText, Loader2
} from 'lucide-react';

const ESTADOS_GESTION = ['En Revisión', 'Notificado', 'Corregido', 'Aprobado'];

const MONTH_NAMES_ES = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

function fmtDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso).slice(0, 10);
    return d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** Parsea fecha "DD/MM/YYYY" o "YYYY-MM-DD" → { dd, mm, yyyy, monthKey, monthLabel, shortDate } */
function parseTimelineDate(raw) {
    const str = String(raw || '').trim();
    let dd = '01', mm = '01', yyyy = '2026';
    const mAr = str.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    const mIso = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (mAr) {
        [, dd, mm, yyyy] = mAr;
    } else if (mIso) {
        [, yyyy, mm, dd] = mIso;
    }
    const mIdx = Math.max(0, Math.min(11, parseInt(mm, 10) - 1));
    return {
        dd,
        mm,
        yyyy,
        monthKey: `${yyyy}-${mm}`,
        monthLabel: `${MONTH_NAMES_ES[mIdx]} ${yyyy}`,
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
    const [activeTab, setActiveTab] = useState('evoluciones');
    const [selectedIdx, setSelectedIdx] = useState(0);
    const [listFilter, setListFilter] = useState('desvios'); // 'desvios' | 'todos'
    const [copied, setCopied] = useState(false);

    const timeline = useMemo(() => {
        const raw = Array.isArray(detalle?.timeline) ? detalle.timeline : [];
        return raw.map((d, idx) => ({
            ...d,
            _idx: idx,
            _parsed: parseTimelineDate(d.fecha),
        }));
    }, [detalle]);

    // Al abrir o cambiar de admisión, seleccionar automáticamente el primer GAP/DUPLICADO
    useEffect(() => {
        if (!open || !row?.id_admision) return;
        setActiveTab('evoluciones');
        setListFilter('desvios');
        setCopied(false);
    }, [open, row?.id_admision]);

    useEffect(() => {
        if (timeline.length === 0) {
            setSelectedIdx(0);
            return;
        }
        const firstDesvio = timeline.find((d) => d.status === 'GAP' || d.status === 'DUPLICADO');
        setSelectedIdx(firstDesvio ? firstDesvio._idx : 0);
    }, [timeline]);

    // Cerrar con Escape
    useEffect(() => {
        if (!open) return;
        const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, onClose]);

    const { gapDays, dupDays, okDays, exentoDays, months } = useMemo(() => {
        const gaps = [];
        const dups = [];
        const oks = [];
        const exentos = [];
        const monthMap = new Map();

        for (const d of timeline) {
            if (d.status === 'GAP') gaps.push(d);
            else if (d.status === 'DUPLICADO') dups.push(d);
            else if (d.status === 'EXENTO') exentos.push(d);
            else oks.push(d);

            const mk = d._parsed.monthKey;
            if (!monthMap.has(mk)) {
                monthMap.set(mk, { key: mk, label: d._parsed.monthLabel, items: [] });
            }
            monthMap.get(mk).items.push(d);
        }

        return {
            gapDays: gaps,
            dupDays: dups,
            okDays: oks,
            exentoDays: exentos,
            months: Array.from(monthMap.values()),
        };
    }, [timeline]);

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
            addToast?.('📋 Resumen de desvíos copiado listo para pegar en WhatsApp', 'success');
            setTimeout(() => setCopied(false), 2500);
        }).catch(() => {
            addToast?.('No se pudo copiar al portapapeles', 'error');
        });
    };

    const currentDay = timeline[selectedIdx] || timeline[0] || null;
    const desviosList = useMemo(
        () => timeline.filter((d) => d.status === 'GAP' || d.status === 'DUPLICADO'),
        [timeline]
    );
    const visibleList = listFilter === 'desvios' && desviosList.length > 0 ? desviosList : timeline;

    return (
        <>
            <style>{`
                .ahc-backdrop {
                    position: fixed;
                    inset: 0;
                    background: rgba(15, 23, 42, 0.28);
                    backdrop-filter: blur(2px);
                    opacity: 0;
                    pointer-events: none;
                    transition: opacity 250ms ease;
                    z-index: 9995;
                }
                .ahc-backdrop.is-open {
                    opacity: 1;
                    pointer-events: auto;
                }
                .ahc-drawer {
                    position: fixed;
                    top: 0;
                    right: 0;
                    bottom: 0;
                    width: min(860px, 96vw);
                    background: #FFFFFF;
                    border-left: 1px solid #E2E8F0;
                    box-shadow: -14px 0 44px rgba(15, 23, 42, 0.18);
                    display: flex;
                    flex-direction: column;
                    transform: translateX(104%);
                    opacity: 0;
                    pointer-events: none;
                    transition: transform 320ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease;
                    z-index: 9996;
                    font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
                }
                .ahc-drawer.is-open {
                    transform: translateX(0);
                    opacity: 1;
                    pointer-events: auto;
                }
                .ahc-day-cell {
                    height: 30px;
                    border-radius: 7px;
                    font-size: 0.73rem;
                    font-weight: 800;
                    border: 1.5px solid transparent;
                    cursor: pointer;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    transition: transform 0.1s ease, box-shadow 0.1s ease;
                    position: relative;
                }
                .ahc-day-cell:hover {
                    transform: scale(1.08);
                    z-index: 2;
                }
            `}</style>

            <div className={`ahc-backdrop ${open ? 'is-open' : ''}`} onClick={onClose} />

            <aside className={`ahc-drawer ${open ? 'is-open' : ''}`} aria-label="Detalle Auditoría Historia Clínica">
                {row && (
                    <>
                        {/* Cabecera institucional */}
                        <div style={{
                            padding: '16px 22px',
                            background: 'linear-gradient(135deg, #0D3B66 0%, #164E85 100%)',
                            color: '#FFFFFF',
                            display: 'flex',
                            alignItems: 'flex-start',
                            justifyContent: 'space-between',
                            gap: '12px',
                            flexShrink: 0,
                        }}>
                            <div style={{ minWidth: 0 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                    <span style={{
                                        fontSize: '0.72rem', fontWeight: 800, fontFamily: 'monospace',
                                        padding: '2px 8px', borderRadius: '6px',
                                        background: 'rgba(255,255,255,0.18)', color: '#FFFFFF',
                                    }}>
                                        {row.numero_admision}
                                    </span>
                                    <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>
                                        {row.paciente}
                                    </h2>
                                    {row.es_internado_activo && (
                                        <span style={{
                                            fontSize: '0.65rem', fontWeight: 800, padding: '2px 7px',
                                            borderRadius: '999px', background: '#38BDF8', color: '#0C4A6E',
                                        }}>
                                            INTERNADO
                                        </span>
                                    )}
                                    {row.es_uci && (
                                        <span style={{
                                            fontSize: '0.65rem', fontWeight: 800, padding: '2px 7px',
                                            borderRadius: '999px', background: '#E9D5FF', color: '#581C87',
                                        }}>
                                            UCI
                                        </span>
                                    )}
                                </div>
                                <div style={{ fontSize: '0.76rem', opacity: 0.9, marginTop: '4px', lineHeight: 1.4 }}>
                                    {row.obra_social || '—'} · Hab: <strong>{row.habitacion || '—'}</strong> · Dr/a. {row.medico_cabecera || '—'} · {fmtDate(row.fecha_ingreso)} → {row.fecha_alta ? fmtDate(row.fecha_alta) : 'Actual'} ({row.dias_estadia}d)
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={onClose}
                                aria-label="Cerrar"
                                style={{
                                    width: '34px', height: '34px', borderRadius: '50%', border: 'none',
                                    background: 'rgba(255,255,255,0.18)', color: '#FFFFFF',
                                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                    cursor: 'pointer', flexShrink: 0,
                                }}
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {/* Pestañas del Drawer */}
                        <div style={{
                            display: 'flex', gap: '4px', padding: '0 22px',
                            background: '#FFFFFF', borderBottom: '1px solid #E2E8F0', flexShrink: 0,
                        }}>
                            {[
                                { id: 'evoluciones', label: `Evoluciones (${timeline.length || row.dias_estadia || 0}d)`, icon: Stethoscope, badge: gapDays.length + dupDays.length, badgeBg: '#DC2626' },
                                { id: 'foja', label: 'Foja Quirúrgica & Alta', icon: Scissors, badge: (row.foja_faltante || row.foja_incompleta || row.alta_medica_faltante) ? 1 : 0, badgeBg: '#D97706' },
                                { id: 'dictamen', label: 'Dictamen del Auditor', icon: FileText },
                            ].map((t) => {
                                const Icon = t.icon;
                                const active = activeTab === t.id;
                                return (
                                    <button
                                        key={t.id}
                                        type="button"
                                        onClick={() => setActiveTab(t.id)}
                                        style={{
                                            padding: '11px 14px', border: 'none', background: 'transparent',
                                            borderBottom: active ? '2.5px solid #0D3B66' : '2.5px solid transparent',
                                            color: active ? '#0D3B66' : '#64748B',
                                            fontSize: '0.79rem', fontWeight: 700, cursor: 'pointer',
                                            display: 'inline-flex', alignItems: 'center', gap: '6px',
                                        }}
                                    >
                                        <Icon size={14} />
                                        <span>{t.label}</span>
                                        {t.badge > 0 && (
                                            <span style={{
                                                padding: '1px 7px', borderRadius: '999px',
                                                background: t.badgeBg, color: '#FFFFFF',
                                                fontSize: '0.67rem', fontWeight: 800,
                                            }}>
                                                {t.badge}
                                            </span>
                                        )}
                                    </button>
                                );
                            })}
                        </div>

                        {/* Cuerpo scrollable */}
                        <div style={{
                            flex: 1, overflowY: 'auto', padding: '18px 22px',
                            background: '#F8FAFC', display: 'flex', flexDirection: 'column', gap: '14px',
                        }}>
                            {loadingDetalle ? (
                                <div style={{ padding: '48px 16px', textAlign: 'center', color: '#64748B', fontSize: '0.84rem' }}>
                                    <Loader2 size={24} style={{ animation: 'spin 1s linear infinite', marginBottom: '8px' }} />
                                    <div>Cargando evoluciones, mapa clínico y fojas de SALUS...</div>
                                </div>
                            ) : activeTab === 'evoluciones' ? (
                                <>
                                    {/* 1. Resumen de GAPs + Copiar Reclamo WhatsApp */}
                                    {(gapDays.length > 0 || dupDays.length > 0) && (
                                        <div style={{
                                            background: '#FEF2F2', border: '1.5px solid #FCA5A5',
                                            borderRadius: '11px', padding: '12px 15px',
                                            display: 'flex', flexDirection: 'column', gap: '10px',
                                        }}>
                                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                                                <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#991B1B', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                    <AlertCircle size={16} />
                                                    <span>
                                                        {gapDays.length > 0 ? `Faltan ${gapDays.length} evolución${gapDays.length !== 1 ? 'es' : ''}` : ''}
                                                        {gapDays.length > 0 && dupDays.length > 0 ? ' · ' : ''}
                                                        {dupDays.length > 0 ? `${dupDays.length} copy-paste 100%` : ''}
                                                    </span>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={handleCopyReclamo}
                                                    style={{
                                                        display: 'inline-flex', alignItems: 'center', gap: '6px',
                                                        padding: '6px 12px', borderRadius: '8px', border: 'none',
                                                        background: copied ? '#15803D' : '#991B1B', color: '#FFFFFF',
                                                        fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer',
                                                    }}
                                                >
                                                    {copied ? <Check size={14} /> : <ClipboardCopy size={14} />}
                                                    <span>{copied ? 'Copiado ✓' : 'Copiar reclamo para WhatsApp'}</span>
                                                </button>
                                            </div>
                                            {gapDays.length > 0 && (
                                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                                                    {gapDays.map((d) => {
                                                        const isSel = selectedIdx === d._idx;
                                                        return (
                                                            <button
                                                                key={d._idx}
                                                                type="button"
                                                                onClick={() => setSelectedIdx(d._idx)}
                                                                style={{
                                                                    padding: '3px 9px', borderRadius: '7px',
                                                                    background: isSel ? '#DC2626' : '#FFFFFF',
                                                                    color: isSel ? '#FFFFFF' : '#B91C1C',
                                                                    border: '1px solid #FCA5A5',
                                                                    fontSize: '0.73rem', fontWeight: 800, cursor: 'pointer',
                                                                }}
                                                            >
                                                                {d._parsed.shortDate}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* 2. Mapa Clínico por Mes (Heatmap) */}
                                    <div style={{
                                        background: '#FFFFFF', border: '1px solid #E2E8F0',
                                        borderRadius: '12px', padding: '14px 16px',
                                    }}>
                                        <div style={{
                                            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                            flexWrap: 'wrap', gap: '8px', marginBottom: '12px',
                                        }}>
                                            <span style={{ fontSize: '0.73rem', fontWeight: 800, color: '#0D3B66', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                                                Mapa Clínico de Evoluciones ({timeline.length} días — tocá un día para leerlo completo)
                                            </span>
                                            <div style={{ display: 'flex', gap: '10px', fontSize: '0.7rem', fontWeight: 600, color: '#475569', flexWrap: 'wrap' }}>
                                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                                    <i style={{ width: 10, height: 10, borderRadius: 3, background: '#ECFDF5', border: '1px solid #86EFAC', display: 'inline-block' }} /> OK ({okDays.length})
                                                </span>
                                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                                    <i style={{ width: 10, height: 10, borderRadius: 3, background: '#FEF2F2', border: '1px solid #FCA5A5', display: 'inline-block' }} /> GAP ({gapDays.length})
                                                </span>
                                                {dupDays.length > 0 && (
                                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                                        <i style={{ width: 10, height: 10, borderRadius: 3, background: '#FFFBEB', border: '1px solid #FCD34D', display: 'inline-block' }} /> Copy-Paste ({dupDays.length})
                                                    </span>
                                                )}
                                                {exentoDays.length > 0 && (
                                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                                        <i style={{ width: 10, height: 10, borderRadius: 3, background: '#F1F5F9', border: '1px solid #CBD5E1', display: 'inline-block' }} /> Exento ({exentoDays.length})
                                                    </span>
                                                )}
                                            </div>
                                        </div>

                                        {months.length === 0 ? (
                                            <div style={{ fontSize: '0.78rem', color: '#64748B' }}>Sin línea de tiempo disponible.</div>
                                        ) : (
                                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
                                                {months.map((m) => {
                                                    const mGaps = m.items.filter((x) => x.status === 'GAP').length;
                                                    return (
                                                        <div key={m.key} style={{
                                                            background: '#F8FAFC', border: '1px solid #E2E8F0',
                                                            borderRadius: '10px', padding: '10px 12px',
                                                            minWidth: '215px', flex: '1 1 220px',
                                                        }}>
                                                            <div style={{
                                                                fontSize: '0.72rem', fontWeight: 800, color: '#334155',
                                                                marginBottom: '8px', display: 'flex', justifyContent: 'space-between',
                                                            }}>
                                                                <span>{m.label}</span>
                                                                {mGaps > 0 ? (
                                                                    <span style={{ color: '#DC2626' }}>{mGaps} GAP</span>
                                                                ) : (
                                                                    <span style={{ color: '#15803D' }}>OK</span>
                                                                )}
                                                            </div>
                                                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '5px' }}>
                                                                {m.items.map((d) => {
                                                                    const isGap = d.status === 'GAP';
                                                                    const isDup = d.status === 'DUPLICADO';
                                                                    const isEx = d.status === 'EXENTO';
                                                                    const isSel = selectedIdx === d._idx;
                                                                    return (
                                                                        <button
                                                                            key={d._idx}
                                                                            type="button"
                                                                            className="ahc-day-cell"
                                                                            onClick={() => setSelectedIdx(d._idx)}
                                                                            title={`${d.fecha} — ${d.status}${d.profesional ? ` · ${d.profesional}` : ''}`}
                                                                            style={{
                                                                                background: isGap ? '#FEF2F2' : isDup ? '#FFFBEB' : isEx ? '#F1F5F9' : '#ECFDF5',
                                                                                color: isGap ? '#DC2626' : isDup ? '#B45309' : isEx ? '#64748B' : '#15803D',
                                                                                borderColor: isGap ? '#FCA5A5' : isDup ? '#FCD34D' : isEx ? '#CBD5E1' : '#86EFAC',
                                                                                boxShadow: isSel ? '0 0 0 2.5px #0D3B66' : 'none',
                                                                                transform: isSel ? 'scale(1.08)' : undefined,
                                                                            }}
                                                                        >
                                                                            {d._parsed.dd}
                                                                        </button>
                                                                    );
                                                                })}
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>

                                    {/* 3. Visor de lectura completa del día seleccionado */}
                                    {currentDay && (
                                        <div style={{
                                            background: currentDay.status === 'GAP' ? '#FFF5F5' : '#FFFFFF',
                                            border: `1.5px solid ${currentDay.status === 'GAP' ? '#FCA5A5' : currentDay.status === 'DUPLICADO' ? '#FCD34D' : '#BFDBFE'}`,
                                            borderRadius: '12px', padding: '14px 16px',
                                        }}>
                                            <div style={{
                                                display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px',
                                                marginBottom: '8px', paddingBottom: '8px', borderBottom: '1px solid #E2E8F0',
                                            }}>
                                                <div>
                                                    <strong style={{ fontSize: '0.9rem', color: '#0F172A' }}>📅 {currentDay.fecha}</strong>
                                                    <span style={{ fontSize: '0.78rem', color: '#475569', marginLeft: '8px' }}>
                                                        {currentDay.detalle || '—'}{currentDay.profesional ? ` · Dr/a. ${currentDay.profesional}` : ''}
                                                    </span>
                                                </div>
                                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                                    {currentDay.hasFoja && (
                                                        <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '2px 8px', borderRadius: '999px', background: '#DBEAFE', color: '#1D4ED8' }}>
                                                            FQ
                                                        </span>
                                                    )}
                                                    <span style={{
                                                        fontSize: '0.7rem', fontWeight: 800, padding: '3px 9px', borderRadius: '999px',
                                                        background: currentDay.status === 'GAP' ? '#FEE2E2' : currentDay.status === 'DUPLICADO' ? '#FEF3C7' : '#DCFCE7',
                                                        color: currentDay.status === 'GAP' ? '#B91C1C' : currentDay.status === 'DUPLICADO' ? '#92400E' : '#166534',
                                                    }}>
                                                        {currentDay.status}
                                                    </span>
                                                </div>
                                            </div>
                                            <div style={{ fontSize: '0.82rem', lineHeight: 1.55, color: '#1E293B', whiteSpace: 'pre-wrap' }}>
                                                {currentDay.extracto || (currentDay.status === 'GAP'
                                                    ? (currentDay.detalle || 'No se registró evolución médica durante esta jornada.')
                                                    : 'Evolución registrada sin texto de extracto disponible.')}
                                            </div>
                                        </div>
                                    )}

                                    {/* 4. Listado compacto filtrable: Solo desvíos (por defecto) vs Todos */}
                                    <div style={{
                                        background: '#FFFFFF', border: '1px solid #E2E8F0',
                                        borderRadius: '12px', padding: '14px 16px',
                                    }}>
                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
                                            <span style={{ fontSize: '0.73rem', fontWeight: 800, color: '#0D3B66', textTransform: 'uppercase' }}>
                                                Listado Detallado
                                            </span>
                                            <div style={{ display: 'inline-flex', background: '#F1F5F9', padding: '3px', borderRadius: '8px', gap: '3px' }}>
                                                <button
                                                    type="button"
                                                    onClick={() => setListFilter('desvios')}
                                                    style={{
                                                        padding: '4px 10px', borderRadius: '6px', border: 'none', cursor: 'pointer',
                                                        background: listFilter === 'desvios' ? '#FFFFFF' : 'transparent',
                                                        color: listFilter === 'desvios' ? '#0D3B66' : '#64748B',
                                                        fontSize: '0.73rem', fontWeight: 700,
                                                        boxShadow: listFilter === 'desvios' ? '0 1px 2px rgba(15,23,42,0.08)' : 'none',
                                                    }}
                                                >
                                                    Solo desvíos ({desviosList.length})
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setListFilter('todos')}
                                                    style={{
                                                        padding: '4px 10px', borderRadius: '6px', border: 'none', cursor: 'pointer',
                                                        background: listFilter === 'todos' ? '#FFFFFF' : 'transparent',
                                                        color: listFilter === 'todos' ? '#0D3B66' : '#64748B',
                                                        fontSize: '0.73rem', fontWeight: 700,
                                                        boxShadow: listFilter === 'todos' ? '0 1px 2px rgba(15,23,42,0.08)' : 'none',
                                                    }}
                                                >
                                                    Todos los días ({timeline.length})
                                                </button>
                                            </div>
                                        </div>

                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                            {visibleList.map((d) => {
                                                const isGap = d.status === 'GAP';
                                                const isDup = d.status === 'DUPLICADO';
                                                return (
                                                    <div
                                                        key={d._idx}
                                                        onClick={() => setSelectedIdx(d._idx)}
                                                        style={{
                                                            display: 'grid',
                                                            gridTemplateColumns: '92px 86px 1fr auto',
                                                            alignItems: 'center',
                                                            gap: '10px',
                                                            padding: '8px 11px',
                                                            borderRadius: '8px',
                                                            background: isGap ? '#FEF2F2' : isDup ? '#FFFBEB' : '#FFFFFF',
                                                            border: `1px solid ${isGap ? '#FECACA' : isDup ? '#FDE68A' : '#E2E8F0'}`,
                                                            fontSize: '0.76rem',
                                                            cursor: 'pointer',
                                                        }}
                                                    >
                                                        <strong style={{ color: '#0F172A' }}>{d.fecha}</strong>
                                                        <span style={{
                                                            textAlign: 'center', fontSize: '0.66rem', fontWeight: 800,
                                                            padding: '2px 7px', borderRadius: '999px',
                                                            background: isGap ? '#FEE2E2' : isDup ? '#FEF3C7' : '#DCFCE7',
                                                            color: isGap ? '#B91C1C' : isDup ? '#92400E' : '#166534',
                                                        }}>
                                                            {d.status}
                                                        </span>
                                                        <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: '#334155' }}>
                                                            {d.detalle}{d.profesional ? ` · ${d.profesional}` : ''}{d.extracto ? ` — ${d.extracto.replace(/\n/g, ' ')}` : ''}
                                                        </span>
                                                        <span style={{ fontSize: '0.7rem', color: '#0D3B66', fontWeight: 700 }}>Ver →</span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                </>
                            ) : activeTab === 'foja' ? (
                                <>
                                    {/* Foja Quirúrgica */}
                                    <div style={{ padding: '14px 16px', borderRadius: '12px', background: '#FFFFFF', border: '1px solid #E2E8F0' }}>
                                        <div style={{ fontSize: '0.73rem', fontWeight: 800, color: '#0D3B66', textTransform: 'uppercase', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                            <Scissors size={14} /> Foja Quirúrgica y Quirófano
                                        </div>
                                        {row.es_video_endoscopia ? (
                                            <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#F0FDFA', border: '1px solid #99F6E4', color: '#115E59', fontSize: '0.79rem', display: 'flex', alignItems: 'flex-start', gap: '7px' }}>
                                                <Info size={15} style={{ flexShrink: 0, marginTop: '1px' }} />
                                                <span>Procedimiento de <strong>Video Endoscopía</strong> ({row.proceso || detalle?.cirugias?.[0]?.nombre || 'Endoscopía'}). No requiere Foja Quirúrgica.</span>
                                            </div>
                                        ) : row.foja_faltante ? (
                                            <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: '0.79rem', display: 'flex', alignItems: 'flex-start', gap: '7px' }}>
                                                <AlertCircle size={15} style={{ flexShrink: 0, marginTop: '1px' }} />
                                                <div>
                                                    <strong>Falta Foja Quirúrgica</strong> para cirugía registrada en quirófano:
                                                    {(detalle?.cirugias || []).map((c, i) => (
                                                        <div key={i} style={{ fontSize: '0.75rem', marginTop: '3px' }}>
                                                            • {c.fecha} — {c.nombre} (Dr/a. {c.cirujano || '—'})
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        ) : (detalle?.fojas || []).length > 0 ? (
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                                {detalle.fojas.map((f, idx) => (
                                                    <div key={idx} style={{
                                                        padding: '10px 12px', borderRadius: '9px', fontSize: '0.78rem',
                                                        background: f.incompleta ? '#FFFBEB' : '#F8FAFC',
                                                        border: f.incompleta ? '1px solid #FDE68A' : '1px solid #E2E8F0',
                                                    }}>
                                                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', fontWeight: 700, color: '#0F172A' }}>
                                                            <span>{f.procedimiento || 'Procedimiento sin especificar'}</span>
                                                            <span>{f.fecha_cirugia} {f.hora_comienzo && `(${f.hora_comienzo}–${f.hora_fin || '?'})`}</span>
                                                        </div>
                                                        <div style={{ fontSize: '0.74rem', color: '#475569', marginTop: '3px' }}>
                                                            Cirujano: {f.cirujano || '—'} · Anestesista: {f.anestesista || '—'}
                                                        </div>
                                                        {f.incompleta && (
                                                            <div style={{ fontSize: '0.74rem', color: '#B45309', fontWeight: 700, marginTop: '5px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                                <AlertTriangle size={13} /> Campos faltantes: {f.campos_faltantes.join(', ')}
                                                            </div>
                                                        )}
                                                    </div>
                                                ))}
                                            </div>
                                        ) : (
                                            <p style={{ margin: 0, fontSize: '0.8rem', color: '#64748B' }}>Internación clínica / no quirúrgica.</p>
                                        )}
                                    </div>

                                    {/* Alta Médica y Epicrisis */}
                                    <div style={{ padding: '14px 16px', borderRadius: '12px', background: '#FFFFFF', border: '1px solid #E2E8F0' }}>
                                        <div style={{ fontSize: '0.73rem', fontWeight: 800, color: '#0D3B66', textTransform: 'uppercase', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                            <ShieldCheck size={14} /> Alta Médica y Epicrisis
                                        </div>
                                        {row.es_internado_activo ? (
                                            <p style={{ margin: 0, fontSize: '0.8rem', color: '#475569', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                <Clock size={14} color="#2563EB" /> Paciente actualmente internado (auditoría concurrente).
                                            </p>
                                        ) : (
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.8rem' }}>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                                                    <span style={{ color: '#475569', fontWeight: 600 }}>Alta Médica:</span>
                                                    {detalle?.alta_medica ? (
                                                        <span style={{ color: '#047857', fontWeight: 700 }}>OK · {detalle.alta_medica.fecha} ({detalle.alta_medica.profesional})</span>
                                                    ) : (
                                                        <span style={{ color: row.alta_medica_faltante ? '#B91C1C' : '#64748B', fontWeight: row.alta_medica_faltante ? 800 : 500 }}>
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
                                                    <div style={{ fontSize: '0.75rem', color: '#64748B', paddingTop: '6px', borderTop: '1px solid #F1F5F9' }}>
                                                        Motivo alta adm.: <strong>{row.motivo_alta}</strong>
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </>
                            ) : (
                                /* Dictamen del Auditor */
                                <div style={{ padding: '16px 18px', borderRadius: '12px', background: '#FFFFFF', border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                    <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#0D3B66', textTransform: 'uppercase' }}>
                                        Estado de Gestión del Auditor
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
                                                        border: `1.5px solid ${active ? '#0D3B66' : '#CBD5E1'}`,
                                                        background: active ? '#0D3B66' : '#FFFFFF',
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
                                        <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                                            Observaciones del Auditor Médico
                                        </label>
                                        <textarea
                                            rows={4}
                                            value={draft?.observaciones_auditor || ''}
                                            onChange={(e) => onDraftChange?.({ ...draft, observaciones_auditor: e.target.value })}
                                            placeholder="Ej: Notificado al Dr. para completar evoluciones faltantes y foja quirúrgica..."
                                            style={{
                                                width: '100%', boxSizing: 'border-box', padding: '10px 12px',
                                                borderRadius: '9px', border: '1px solid #CBD5E1',
                                                fontSize: '0.82rem', fontFamily: 'inherit', resize: 'vertical', outline: 'none',
                                            }}
                                        />
                                    </div>

                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                                        <button
                                            type="button"
                                            onClick={handleCopyReclamo}
                                            style={{
                                                display: 'inline-flex', alignItems: 'center', gap: '6px',
                                                padding: '8px 14px', borderRadius: '8px',
                                                border: '1px solid #FCA5A5', background: '#FEF2F2', color: '#991B1B',
                                                fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer',
                                            }}
                                        >
                                            {copied ? <Check size={14} /> : <ClipboardCopy size={14} />}
                                            <span>{copied ? 'Copiado ✓' : 'Copiar reclamo WhatsApp'}</span>
                                        </button>

                                        <button
                                            type="button"
                                            disabled={saving}
                                            onClick={() => onSaveGestion?.(row)}
                                            style={{
                                                display: 'inline-flex', alignItems: 'center', gap: '6px',
                                                padding: '8px 18px', borderRadius: '8px', border: 'none',
                                                background: '#0D3B66', color: '#FFFFFF',
                                                fontSize: '0.8rem', fontWeight: 700, cursor: saving ? 'wait' : 'pointer',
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
                    </>
                )}
            </aside>
        </>
    );
}
