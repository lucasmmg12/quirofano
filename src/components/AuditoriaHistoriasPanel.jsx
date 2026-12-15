/**
 * AuditoriaHistoriasPanel.jsx
 * Auditor de Historias Clínicas conectado a SALUS (Internados Activos + Altas 60 días)
 *
 * Diseño Calidad-QOAG (estilos inline nativos compatibles 100% con ADM-QUI):
 *  - Estructura limpia, minimalista y clínica (SIN KPI cards)
 *  - Bajo consumo de datos: el listado trae solo columnas escalares; el detalle clínico
 *    (timeline día por día, fojas quirúrgicas, alta médica/epicrisis) se descarga bajo demanda al desplegar
 *  - Detección automática: Gaps (con guardia nocturna 00-06 hs), Copy-Paste (>85%),
 *    Foja Quirúrgica faltante o incompleta (Video Endoscopías exentas), Alta Médica/Epicrisis
 *  - Desplegable de Ranking de Médicos + Gestión de Estado (En Revisión / Notificado / Corregido / Aprobado)
 *  - Exportación a Excel profesional (ExcelJS)
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import {
    Search, RefreshCw, Download, ChevronDown, ChevronRight,
    AlertTriangle, AlertCircle, CheckCircle2, FileText, Scissors,
    Stethoscope, Users, ChevronLeft, Save, Clock, ShieldCheck, Info
} from 'lucide-react';
import {
    fetchAuditoriaHCList,
    fetchAuditoriaHCDetalle,
    fetchAuditoriaHCMetadata,
    fetchAllForExcelExport,
    updateAuditoriaGestion,
    triggerSalusAuditoriaSync,
    pollSalusSyncStatus,
} from '../services/hcSalusAuditoriaService';
import { generarExcelAuditoriaHC } from '../utils/hcAuditoriaExcelExporter';

const ESTADOS_GESTION = ['En Revisión', 'Notificado', 'Corregido', 'Aprobado'];

function fmtDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso).slice(0, 10);
    return d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function fmtDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

const selectStyle = {
    height: '34px',
    padding: '0 10px',
    borderRadius: '8px',
    border: '1px solid #CBD5E1',
    background: '#FFFFFF',
    color: '#1E293B',
    fontSize: '0.78rem',
    fontWeight: 600,
    outline: 'none',
    cursor: 'pointer',
};

export default function AuditoriaHistoriasPanel({ addToast, currentUser }) {
    const [scope, setScope] = useState('activos');
    const [riesgo, setRiesgo] = useState('inconsistencias');
    const [inconsistenciaTipo, setInconsistenciaTipo] = useState('todas');
    const [obraSocial, setObraSocial] = useState('todas');
    const [estadoGestion, setEstadoGestion] = useState('todos');
    const [search, setSearch] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');
    const [page, setPage] = useState(1);
    const pageSize = 25;

    const [rows, setRows] = useState([]);
    const [total, setTotal] = useState(0);
    const [loading, setLoading] = useState(true);

    const [obrasSociales, setObrasSociales] = useState([]);
    const [rankingMedicos, setRankingMedicos] = useState([]);
    const [lastSyncedAt, setLastSyncedAt] = useState(null);
    const [showRanking, setShowRanking] = useState(false);

    const [expandedIds, setExpandedIds] = useState(new Set());
    const [detallesMap, setDetallesMap] = useState({});
    const [loadingDetalleIds, setLoadingDetalleIds] = useState(new Set());

    const [editDrafts, setEditDrafts] = useState({});
    const [savingId, setSavingId] = useState(null);

    const [syncing, setSyncing] = useState(false);
    const [exporting, setExporting] = useState(false);
    const pollRef = useRef(null);

    useEffect(() => {
        const t = setTimeout(() => {
            setDebouncedSearch(search);
            setPage(1);
        }, 300);
        return () => clearTimeout(t);
    }, [search]);

    const loadMetadata = useCallback(async () => {
        try {
            const meta = await fetchAuditoriaHCMetadata();
            setObrasSociales(meta.obrasSociales);
            setRankingMedicos(meta.rankingMedicos);
            setLastSyncedAt(meta.lastSyncedAt);
        } catch (err) {
            console.error('[AuditoriaHC] Metadata error:', err);
        }
    }, []);

    const loadList = useCallback(async () => {
        setLoading(true);
        try {
            const res = await fetchAuditoriaHCList({
                scope,
                riesgo,
                inconsistenciaTipo,
                obraSocial,
                estadoGestion,
                search: debouncedSearch,
                page,
                pageSize,
            });
            setRows(res.rows);
            setTotal(res.total);
        } catch (err) {
            console.error('[AuditoriaHC] List error:', err);
            addToast?.(`Error cargando auditoría HC: ${err.message}`, 'error');
        } finally {
            setLoading(false);
        }
    }, [scope, riesgo, inconsistenciaTipo, obraSocial, estadoGestion, debouncedSearch, page, addToast]);

    useEffect(() => { loadMetadata(); }, [loadMetadata]);
    useEffect(() => { loadList(); }, [loadList]);
    useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current); }, []);

    const handleToggleExpand = async (row) => {
        const id = row.id_admision;
        const next = new Set(expandedIds);
        if (next.has(id)) {
            next.delete(id);
            setExpandedIds(next);
            return;
        }
        next.add(id);
        setExpandedIds(next);

        if (!editDrafts[id]) {
            setEditDrafts((prev) => ({
                ...prev,
                [id]: {
                    estado_gestion: row.estado_gestion || 'En Revisión',
                    observaciones_auditor: row.observaciones_auditor || '',
                },
            }));
        }

        if (!detallesMap[id]) {
            setLoadingDetalleIds((prev) => new Set(prev).add(id));
            try {
                const det = await fetchAuditoriaHCDetalle(id);
                setDetallesMap((prev) => ({ ...prev, [id]: det }));
            } catch {
                addToast?.(`No se pudo cargar el detalle de ${row.numero_admision}`, 'error');
            } finally {
                setLoadingDetalleIds((prev) => {
                    const s = new Set(prev);
                    s.delete(id);
                    return s;
                });
            }
        }
    };

    const handleSaveGestion = async (row) => {
        const id = row.id_admision;
        const draft = editDrafts[id] || {
            estado_gestion: row.estado_gestion || 'En Revisión',
            observaciones_auditor: row.observaciones_auditor || '',
        };
        setSavingId(id);
        try {
            const updated = await updateAuditoriaGestion(id, {
                estado_gestion: draft.estado_gestion,
                observaciones_auditor: draft.observaciones_auditor,
                gestionado_por: currentUser?.nombre || currentUser?.usuario || 'Auditor',
            });
            setRows((prev) => prev.map((r) => (r.id_admision === id ? updated : r)));
            addToast?.(`Admisión ${row.numero_admision} actualizada a "${draft.estado_gestion}"`, 'success');
        } catch (err) {
            addToast?.(`Error guardando gestión: ${err.message}`, 'error');
        } finally {
            setSavingId(null);
        }
    };

    const handleSyncSalus = async () => {
        if (syncing) return;
        setSyncing(true);
        try {
            const reqId = await triggerSalusAuditoriaSync(currentUser?.usuario || 'auditoria_hc');
            addToast?.('Sincronización de Auditoría HC solicitada a SALUS...', 'info');
            let attempts = 0;
            pollRef.current = setInterval(async () => {
                attempts++;
                try {
                    const st = await pollSalusSyncStatus(reqId);
                    if (st?.status === 'completed') {
                        clearInterval(pollRef.current);
                        setSyncing(false);
                        setDetallesMap({});
                        await Promise.all([loadList(), loadMetadata()]);
                        addToast?.(`SALUS sincronizado (${st.elapsed || 'OK'})`, 'success');
                    } else if (st?.status === 'error' || attempts >= 40) {
                        clearInterval(pollRef.current);
                        setSyncing(false);
                        addToast?.(st?.error || 'Tiempo de espera agotado al sincronizar SALUS', 'error');
                    }
                } catch {
                    clearInterval(pollRef.current);
                    setSyncing(false);
                }
            }, 2500);
        } catch (err) {
            setSyncing(false);
            addToast?.(`Error solicitando sync SALUS: ${err.message}`, 'error');
        }
    };

    const handleExportExcel = async () => {
        if (exporting) return;
        setExporting(true);
        try {
            const allRows = await fetchAllForExcelExport({
                scope, riesgo, inconsistenciaTipo, obraSocial, estadoGestion, search: debouncedSearch,
            });
            const scopeName = scope === 'activos' ? 'Internados Activos' : scope === 'altas60' ? 'Altas Últimos 60 días' : 'Todas las Admisiones';
            await generarExcelAuditoriaHC({
                rows: allRows,
                rankingMedicos,
                filtroLabel: `${scopeName} · ${riesgo}`,
            });
            addToast?.(`Excel profesional generado (${allRows.length} admisiones)`, 'success');
        } catch (err) {
            addToast?.(`Error generando Excel: ${err.message}`, 'error');
        } finally {
            setExporting(false);
        }
    };

    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    const badgeRiesgo = (nivel) => {
        if (nivel === 'CRITICO') return { bg: '#FEE2E2', color: '#B91C1C', border: '#FECACA', label: 'Crítico' };
        if (nivel === 'MEDIO') return { bg: '#FEF3C7', color: '#92400E', border: '#FDE68A', label: 'Medio' };
        return { bg: '#DCFCE7', color: '#166534', border: '#BBF7D0', label: 'OK' };
    };

    const badgeGestion = (est) => {
        if (est === 'Aprobado') return { bg: '#DCFCE7', color: '#166534', border: '#BBF7D0' };
        if (est === 'Corregido') return { bg: '#DBEAFE', color: '#1D4ED8', border: '#BFDBFE' };
        if (est === 'Notificado') return { bg: '#FEF3C7', color: '#92400E', border: '#FDE68A' };
        return { bg: '#F1F5F9', color: '#475569', border: '#E2E8F0' };
    };

    return (
        <div style={{
            padding: '18px 22px',
            maxWidth: '1560px',
            margin: '0 auto',
            fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
        }}>
            <div style={{
                background: '#FFFFFF',
                borderRadius: '14px',
                border: '1px solid #E2E8F0',
                boxShadow: '0 2px 10px rgba(15, 23, 42, 0.04)',
                padding: '20px 22px',
                display: 'flex',
                flexDirection: 'column',
                gap: '16px',
            }}>
                {/* ─── CABECERA LIMPIA Y ACCIONES (SIN KPI CARDS) ─── */}
                <div style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    paddingBottom: '14px',
                    borderBottom: '1px solid #E2E8F0',
                }}>
                    <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                            <div style={{
                                width: '34px', height: '34px', borderRadius: '9px',
                                background: '#EFF6FF', border: '1px solid #BFDBFE',
                                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                            }}>
                                <FileText size={18} color="#0D3B66" />
                            </div>
                            <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: '#0D3B66', letterSpacing: '-0.02em' }}>
                                Auditoría de Historias Clínicas — SALUS
                            </h2>
                            <span style={{
                                fontSize: '0.73rem', fontWeight: 700, padding: '3px 10px',
                                borderRadius: '999px', background: '#F1F5F9', color: '#334155',
                                border: '1px solid #E2E8F0',
                            }}>
                                {total} admisiones
                            </span>
                        </div>
                        <p style={{ margin: '5px 0 0', fontSize: '0.78rem', color: '#64748B' }}>
                            Detección automática de gaps diarios, copy-paste, fojas quirúrgicas faltantes/incompletas (Video Endoscopías exentas) y alta médica.
                            {lastSyncedAt && <span style={{ marginLeft: '8px', color: '#94A3B8' }}>· Último sync: {fmtDateTime(lastSyncedAt)}</span>}
                        </p>
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                        <button
                            type="button"
                            onClick={() => setShowRanking((v) => !v)}
                            style={{
                                display: 'inline-flex', alignItems: 'center', gap: '6px',
                                height: '34px', padding: '0 13px', borderRadius: '8px',
                                border: showRanking ? '1px solid #0D3B66' : '1px solid #CBD5E1',
                                background: showRanking ? '#0D3B66' : '#FFFFFF',
                                color: showRanking ? '#FFFFFF' : '#334155',
                                fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer',
                            }}
                        >
                            <Users size={14} />
                            <span>Ranking Médicos ({rankingMedicos.length})</span>
                            {showRanking ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        </button>

                        <button
                            type="button"
                            onClick={handleExportExcel}
                            disabled={exporting || total === 0}
                            style={{
                                display: 'inline-flex', alignItems: 'center', gap: '6px',
                                height: '34px', padding: '0 14px', borderRadius: '8px',
                                border: 'none', background: '#059669', color: '#FFFFFF',
                                fontSize: '0.78rem', fontWeight: 700,
                                cursor: exporting || total === 0 ? 'not-allowed' : 'pointer',
                                opacity: exporting || total === 0 ? 0.55 : 1,
                            }}
                        >
                            <Download size={14} />
                            <span>{exporting ? 'Exportando...' : 'Exportar Excel'}</span>
                        </button>

                        <button
                            type="button"
                            onClick={handleSyncSalus}
                            disabled={syncing}
                            style={{
                                display: 'inline-flex', alignItems: 'center', gap: '6px',
                                height: '34px', padding: '0 14px', borderRadius: '8px',
                                border: 'none', background: '#0D3B66', color: '#FFFFFF',
                                fontSize: '0.78rem', fontWeight: 700,
                                cursor: syncing ? 'wait' : 'pointer',
                                opacity: syncing ? 0.7 : 1,
                            }}
                        >
                            <RefreshCw size={14} style={syncing ? { animation: 'spin 1s linear infinite' } : undefined} />
                            <span>{syncing ? 'Sincronizando SALUS...' : 'Sincronizar SALUS'}</span>
                        </button>
                    </div>
                </div>

                {/* ─── DESPLEGABLE: RANKING DE MÉDICOS ─── */}
                {showRanking && (
                    <div style={{
                        borderRadius: '10px',
                        border: '1px solid #CBD5E1',
                        background: '#F8FAFC',
                        padding: '14px',
                    }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                            <span style={{ fontSize: '0.76rem', fontWeight: 800, color: '#0D3B66', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                                Ranking de Profesionales con Inconsistencias (Top 25)
                            </span>
                            <span style={{ fontSize: '0.73rem', color: '#64748B' }}>Clic en un médico para filtrar sus historias</span>
                        </div>
                        {rankingMedicos.length === 0 ? (
                            <p style={{ margin: 0, fontSize: '0.78rem', color: '#64748B' }}>Sin inconsistencias registradas por profesional.</p>
                        ) : (
                            <div style={{ overflowX: 'auto', maxHeight: '260px', overflowY: 'auto', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.76rem', background: '#FFFFFF' }}>
                                    <thead>
                                        <tr style={{ background: '#0D3B66', color: '#FFFFFF', position: 'sticky', top: 0 }}>
                                            <th style={{ padding: '8px 10px', textAlign: 'left', fontWeight: 700 }}>Profesional</th>
                                            <th style={{ padding: '8px 8px', textAlign: 'center', fontWeight: 700 }}>Admisiones</th>
                                            <th style={{ padding: '8px 8px', textAlign: 'center', fontWeight: 700 }}>Con Fallas</th>
                                            <th style={{ padding: '8px 8px', textAlign: 'center', fontWeight: 700 }}>Gaps</th>
                                            <th style={{ padding: '8px 8px', textAlign: 'center', fontWeight: 700 }}>Copy-Paste</th>
                                            <th style={{ padding: '8px 8px', textAlign: 'center', fontWeight: 700 }}>Fojas Falt.</th>
                                            <th style={{ padding: '8px 8px', textAlign: 'center', fontWeight: 700 }}>Fojas Incomp.</th>
                                            <th style={{ padding: '8px 8px', textAlign: 'center', fontWeight: 700 }}>Sin Alta Méd.</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {rankingMedicos.map((m, idx) => (
                                            <tr
                                                key={m.medico}
                                                onClick={() => { setSearch(m.medico); setShowRanking(false); }}
                                                style={{
                                                    borderBottom: '1px solid #E2E8F0',
                                                    background: idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF',
                                                    cursor: 'pointer',
                                                }}
                                            >
                                                <td style={{ padding: '7px 10px', fontWeight: 700, color: '#0F172A' }}>{m.medico}</td>
                                                <td style={{ padding: '7px 8px', textAlign: 'center', color: '#475569' }}>{m.admisiones}</td>
                                                <td style={{ padding: '7px 8px', textAlign: 'center', fontWeight: 800, color: '#B91C1C' }}>{m.conInconsistencias}</td>
                                                <td style={{ padding: '7px 8px', textAlign: 'center', fontWeight: 700, color: '#DC2626' }}>{m.gaps}</td>
                                                <td style={{ padding: '7px 8px', textAlign: 'center', color: '#B45309' }}>{m.duplicados}</td>
                                                <td style={{ padding: '7px 8px', textAlign: 'center', fontWeight: 700, color: '#B91C1C' }}>{m.fojasFaltantes}</td>
                                                <td style={{ padding: '7px 8px', textAlign: 'center', color: '#B45309' }}>{m.fojasIncompletas}</td>
                                                <td style={{ padding: '7px 8px', textAlign: 'center', color: '#334155' }}>{m.altasFaltantes}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                )}

                {/* ─── BARRA COMPACTA DE FILTROS ─── */}
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                    {/* Segmentado de alcance */}
                    <div style={{
                        display: 'inline-flex', padding: '3px', borderRadius: '9px',
                        background: '#F1F5F9', border: '1px solid #E2E8F0',
                    }}>
                        {[
                            { id: 'activos', label: 'Internados Activos' },
                            { id: 'altas60', label: 'Altas (60 días)' },
                            { id: 'todos', label: 'Todos' },
                        ].map((s) => {
                            const active = scope === s.id;
                            return (
                                <button
                                    key={s.id}
                                    type="button"
                                    onClick={() => { setScope(s.id); setPage(1); }}
                                    style={{
                                        padding: '5px 11px', borderRadius: '7px', border: 'none',
                                        background: active ? '#0D3B66' : 'transparent',
                                        color: active ? '#FFFFFF' : '#475569',
                                        fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer',
                                        transition: 'all 0.15s ease',
                                    }}
                                >
                                    {s.label}
                                </button>
                            );
                        })}
                    </div>

                    <select value={riesgo} onChange={(e) => { setRiesgo(e.target.value); setPage(1); }} style={selectStyle}>
                        <option value="inconsistencias">Solo con Inconsistencias</option>
                        <option value="CRITICO">Riesgo Crítico</option>
                        <option value="MEDIO">Riesgo Medio</option>
                        <option value="OK">Sin Inconsistencias (OK)</option>
                        <option value="todos">Todos los niveles</option>
                    </select>

                    <select value={inconsistenciaTipo} onChange={(e) => { setInconsistenciaTipo(e.target.value); setPage(1); }} style={selectStyle}>
                        <option value="todas">Todas las inconsistencias</option>
                        <option value="gaps">Días sin evolución (Gaps)</option>
                        <option value="duplicados">Evoluciones Copy-Paste</option>
                        <option value="foja_faltante">Falta Foja Quirúrgica</option>
                        <option value="foja_incompleta">Foja Quirúrgica incompleta</option>
                        <option value="alta_medica">Falta Alta Médica / Epicrisis</option>
                        <option value="endoscopia">Video Endoscopías (Exentas)</option>
                    </select>

                    <select value={obraSocial} onChange={(e) => { setObraSocial(e.target.value); setPage(1); }} style={{ ...selectStyle, maxWidth: '220px' }}>
                        <option value="todas">Todas las Obras Sociales</option>
                        {obrasSociales.map((os) => (
                            <option key={os} value={os}>{os}</option>
                        ))}
                    </select>

                    <select value={estadoGestion} onChange={(e) => { setEstadoGestion(e.target.value); setPage(1); }} style={selectStyle}>
                        <option value="todos">Estado: Todos</option>
                        {ESTADOS_GESTION.map((est) => (
                            <option key={est} value={est}>{est}</option>
                        ))}
                    </select>

                    <div style={{ position: 'relative', flex: '1 1 220px', minWidth: '200px' }}>
                        <Search size={14} color="#94A3B8" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Buscar paciente, DNI, admisión o médico..."
                            style={{
                                width: '100%', height: '34px', padding: '0 12px 0 32px',
                                borderRadius: '8px', border: '1px solid #CBD5E1',
                                fontSize: '0.78rem', color: '#0F172A', outline: 'none',
                                boxSizing: 'border-box',
                            }}
                        />
                    </div>
                </div>

                {/* ─── LISTADO DE ADMISIONES CON DESPLEGABLES BAJO DEMANDA ─── */}
                <div style={{
                    border: '1px solid #E2E8F0',
                    borderRadius: '10px',
                    overflow: 'hidden',
                }}>
                    {loading ? (
                        <div style={{ padding: '44px 16px', textAlign: 'center', fontSize: '0.84rem', color: '#64748B' }}>
                            Cargando auditoría de historias clínicas...
                        </div>
                    ) : rows.length === 0 ? (
                        <div style={{ padding: '44px 16px', textAlign: 'center', fontSize: '0.84rem', color: '#64748B' }}>
                            No se encontraron historias clínicas con los filtros seleccionados.
                        </div>
                    ) : (
                        <div>
                            {rows.map((r, rowIdx) => {
                                const isOpen = expandedIds.has(r.id_admision);
                                const det = detallesMap[r.id_admision];
                                const loadingDet = loadingDetalleIds.has(r.id_admision);
                                const rk = badgeRiesgo(r.nivel_riesgo);
                                const bgGest = badgeGestion(r.estado_gestion);
                                const draft = editDrafts[r.id_admision] || {
                                    estado_gestion: r.estado_gestion || 'En Revisión',
                                    observaciones_auditor: r.observaciones_auditor || '',
                                };

                                return (
                                    <div
                                        key={r.id_admision}
                                        style={{
                                            borderTop: rowIdx === 0 ? 'none' : '1px solid #E2E8F0',
                                            background: '#FFFFFF',
                                        }}
                                    >
                                        {/* Fila Resumen */}
                                        <button
                                            type="button"
                                            onClick={() => handleToggleExpand(r)}
                                            style={{
                                                width: '100%',
                                                padding: '12px 16px',
                                                display: 'flex',
                                                flexWrap: 'wrap',
                                                alignItems: 'center',
                                                justifyContent: 'space-between',
                                                gap: '12px',
                                                border: 'none',
                                                background: isOpen ? '#F8FAFC' : '#FFFFFF',
                                                textAlign: 'left',
                                                cursor: 'pointer',
                                            }}
                                        >
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: '1 1 380px' }}>
                                                <span style={{ color: isOpen ? '#0D3B66' : '#94A3B8', flexShrink: 0, display: 'inline-flex' }}>
                                                    {isOpen ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
                                                </span>
                                                <div style={{ minWidth: 0 }}>
                                                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '7px' }}>
                                                        <span style={{
                                                            fontSize: '0.76rem', fontWeight: 800, color: '#0D3B66',
                                                            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                                                            background: '#EFF6FF', padding: '2px 7px', borderRadius: '6px',
                                                        }}>
                                                            {r.numero_admision}
                                                        </span>
                                                        <span style={{ fontSize: '0.86rem', fontWeight: 800, color: '#0F172A' }}>
                                                            {r.paciente}
                                                        </span>
                                                        {r.es_internado_activo && (
                                                            <span style={{
                                                                fontSize: '0.66rem', fontWeight: 800, padding: '2px 7px',
                                                                borderRadius: '6px', background: '#DBEAFE', color: '#1D4ED8',
                                                                border: '1px solid #BFDBFE',
                                                            }}>
                                                                INTERNADO
                                                            </span>
                                                        )}
                                                        {r.es_uci && (
                                                            <span style={{
                                                                fontSize: '0.66rem', fontWeight: 800, padding: '2px 7px',
                                                                borderRadius: '6px', background: '#F3E8FF', color: '#7E22CE',
                                                                border: '1px solid #E9D5FF',
                                                            }}>
                                                                UCI
                                                            </span>
                                                        )}
                                                        {r.es_video_endoscopia && (
                                                            <span style={{
                                                                fontSize: '0.67rem', fontWeight: 700, padding: '2px 7px',
                                                                borderRadius: '6px', background: '#F0FDFA', color: '#0F766E',
                                                                border: '1px solid #99F6E4',
                                                            }}>
                                                                Video Endoscopía (exenta FQ)
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div style={{
                                                        fontSize: '0.75rem', color: '#64748B', marginTop: '4px',
                                                        display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px',
                                                    }}>
                                                        <span style={{ fontWeight: 600, color: '#334155' }}>{r.obra_social}</span>
                                                        <span>·</span>
                                                        <span>Hab: <strong>{r.habitacion || '—'}</strong></span>
                                                        <span>·</span>
                                                        <span>Dr/a: {r.medico_cabecera || '—'}</span>
                                                        <span>·</span>
                                                        <span>{fmtDate(r.fecha_ingreso)} → {r.fecha_alta ? fmtDate(r.fecha_alta) : 'Actual'} ({r.dias_estadia}d)</span>
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Badges de Inconsistencias + Riesgo + Estado */}
                                            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                                                {(r.inconsistencias_resumen || []).length > 0 ? (
                                                    r.inconsistencias_resumen.map((inc, i) => (
                                                        <span
                                                            key={i}
                                                            style={{
                                                                fontSize: '0.72rem', fontWeight: 700,
                                                                padding: '3px 9px', borderRadius: '999px',
                                                                background: '#FEF2F2', color: '#B91C1C',
                                                                border: '1px solid #FECACA',
                                                            }}
                                                        >
                                                            {inc}
                                                        </span>
                                                    ))
                                                ) : (
                                                    <span style={{
                                                        fontSize: '0.72rem', fontWeight: 700,
                                                        padding: '3px 9px', borderRadius: '999px',
                                                        background: '#ECFDF5', color: '#047857',
                                                        border: '1px solid #A7F3D0',
                                                        display: 'inline-flex', alignItems: 'center', gap: '4px',
                                                    }}>
                                                        <CheckCircle2 size={12} /> Completa
                                                    </span>
                                                )}

                                                <span style={{
                                                    fontSize: '0.7rem', fontWeight: 800,
                                                    padding: '3px 9px', borderRadius: '999px',
                                                    background: rk.bg, color: rk.color, border: `1px solid ${rk.border}`,
                                                }}>
                                                    {rk.label}
                                                </span>

                                                <span style={{
                                                    fontSize: '0.7rem', fontWeight: 700,
                                                    padding: '3px 9px', borderRadius: '999px',
                                                    background: bgGest.bg, color: bgGest.color, border: `1px solid ${bgGest.border}`,
                                                }}>
                                                    {r.estado_gestion || 'En Revisión'}
                                                </span>
                                            </div>
                                        </button>

                                        {/* Contenido Desplegable */}
                                        {isOpen && (
                                            <div style={{
                                                padding: '16px 20px',
                                                background: '#F8FAFC',
                                                borderTop: '1px solid #E2E8F0',
                                                display: 'flex',
                                                flexDirection: 'column',
                                                gap: '14px',
                                            }}>
                                                {loadingDet ? (
                                                    <div style={{ padding: '18px 0', textAlign: 'center', fontSize: '0.8rem', color: '#64748B' }}>
                                                        Cargando línea de tiempo, fojas quirúrgicas y evoluciones...
                                                    </div>
                                                ) : (
                                                    <>
                                                        {/* 1. Línea de tiempo día por día */}
                                                        <div>
                                                            <div style={{
                                                                fontSize: '0.72rem', fontWeight: 800, color: '#0D3B66',
                                                                textTransform: 'uppercase', letterSpacing: '0.04em',
                                                                marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px',
                                                            }}>
                                                                <Stethoscope size={14} />
                                                                <span>Evoluciones Día por Día ({det?.timeline?.length || 0} días)</span>
                                                            </div>
                                                            {!det?.timeline?.length ? (
                                                                <p style={{ margin: 0, fontSize: '0.78rem', color: '#64748B' }}>Sin línea de tiempo disponible.</p>
                                                            ) : (
                                                                <div style={{
                                                                    display: 'grid',
                                                                    gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
                                                                    gap: '8px',
                                                                }}>
                                                                    {det.timeline.map((d, idx) => {
                                                                        const isGap = d.status === 'GAP';
                                                                        const isDup = d.status === 'DUPLICADO';
                                                                        const isExento = d.status === 'EXENTO';
                                                                        return (
                                                                            <div
                                                                                key={idx}
                                                                                style={{
                                                                                    padding: '10px 12px',
                                                                                    borderRadius: '9px',
                                                                                    border: isGap ? '1px solid #FECACA' : isDup ? '1px solid #FDE68A' : '1px solid #E2E8F0',
                                                                                    background: isGap ? '#FEF2F2' : isDup ? '#FFFBEB' : isExento ? '#F1F5F9' : '#FFFFFF',
                                                                                }}
                                                                            >
                                                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                                                                                    <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#0F172A' }}>{d.fecha}</span>
                                                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                                                        {d.hasFoja && (
                                                                                            <span style={{ fontSize: '0.64rem', fontWeight: 800, padding: '2px 6px', borderRadius: '5px', background: '#DBEAFE', color: '#1D4ED8' }}>
                                                                                                FQ
                                                                                            </span>
                                                                                        )}
                                                                                        <span style={{
                                                                                            fontSize: '0.65rem', fontWeight: 800, padding: '2px 6px', borderRadius: '5px',
                                                                                            background: isGap ? '#FEE2E2' : isDup ? '#FEF3C7' : isExento ? '#E2E8F0' : '#DCFCE7',
                                                                                            color: isGap ? '#B91C1C' : isDup ? '#92400E' : isExento ? '#475569' : '#166534',
                                                                                        }}>
                                                                                            {d.status}
                                                                                        </span>
                                                                                    </div>
                                                                                </div>
                                                                                <div style={{ fontSize: '0.73rem', color: '#475569', marginTop: '4px', fontWeight: 500 }}>
                                                                                    {d.detalle}{d.profesional ? ` · ${d.profesional}` : ''}
                                                                                </div>
                                                                                {d.extracto && (
                                                                                    <div style={{
                                                                                        fontSize: '0.71rem', color: '#64748B', marginTop: '4px', lineHeight: 1.35,
                                                                                        display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                                                                                    }}>
                                                                                        {d.extracto}
                                                                                    </div>
                                                                                )}
                                                                            </div>
                                                                        );
                                                                    })}
                                                                </div>
                                                            )}
                                                        </div>

                                                        {/* 2. Foja Quirúrgica + Alta Médica / Epicrisis */}
                                                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '12px' }}>
                                                            <div style={{ padding: '12px 14px', borderRadius: '10px', background: '#FFFFFF', border: '1px solid #E2E8F0' }}>
                                                                <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#0D3B66', textTransform: 'uppercase', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                                    <Scissors size={14} /> Foja Quirúrgica y Quirófano
                                                                </div>
                                                                {r.es_video_endoscopia ? (
                                                                    <div style={{ padding: '8px 10px', borderRadius: '8px', background: '#F0FDFA', border: '1px solid #99F6E4', color: '#115E59', fontSize: '0.76rem', display: 'flex', alignItems: 'flex-start', gap: '7px' }}>
                                                                        <Info size={15} style={{ flexShrink: 0, marginTop: '1px' }} />
                                                                        <span>Procedimiento de <strong>Video Endoscopía</strong> ({r.proceso || det?.cirugias?.[0]?.nombre || 'Endoscopía'}). No requiere Foja Quirúrgica.</span>
                                                                    </div>
                                                                ) : r.foja_faltante ? (
                                                                    <div style={{ padding: '8px 10px', borderRadius: '8px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: '0.76rem', display: 'flex', alignItems: 'flex-start', gap: '7px' }}>
                                                                        <AlertCircle size={15} style={{ flexShrink: 0, marginTop: '1px' }} />
                                                                        <div>
                                                                            <strong>Falta Foja Quirúrgica</strong> para cirugía registrada en quirófano:
                                                                            {(det?.cirugias || []).map((c, i) => (
                                                                                <div key={i} style={{ fontSize: '0.72rem', marginTop: '2px' }}>
                                                                                    • {c.fecha} — {c.nombre} (Dr/a. {c.cirujano || '—'})
                                                                                </div>
                                                                            ))}
                                                                        </div>
                                                                    </div>
                                                                ) : (det?.fojas || []).length > 0 ? (
                                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                                                                        {det.fojas.map((f, idx) => (
                                                                            <div key={idx} style={{
                                                                                padding: '8px 10px', borderRadius: '8px', fontSize: '0.75rem',
                                                                                background: f.incompleta ? '#FFFBEB' : '#F8FAFC',
                                                                                border: f.incompleta ? '1px solid #FDE68A' : '1px solid #E2E8F0',
                                                                            }}>
                                                                                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', fontWeight: 700, color: '#0F172A' }}>
                                                                                    <span>{f.procedimiento || 'Procedimiento sin especificar'}</span>
                                                                                    <span>{f.fecha_cirugia} {f.hora_comienzo && `(${f.hora_comienzo}–${f.hora_fin || '?'})`}</span>
                                                                                </div>
                                                                                <div style={{ fontSize: '0.72rem', color: '#475569', marginTop: '2px' }}>
                                                                                    Cirujano: {f.cirujano || '—'} · Anestesista: {f.anestesista || '—'}
                                                                                </div>
                                                                                {f.incompleta && (
                                                                                    <div style={{ fontSize: '0.72rem', color: '#B45309', fontWeight: 700, marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                                                        <AlertTriangle size={13} /> Campos faltantes: {f.campos_faltantes.join(', ')}
                                                                                    </div>
                                                                                )}
                                                                            </div>
                                                                        ))}
                                                                    </div>
                                                                ) : (
                                                                    <p style={{ margin: 0, fontSize: '0.76rem', color: '#64748B' }}>Internación clínica / no quirúrgica.</p>
                                                                )}
                                                            </div>

                                                            <div style={{ padding: '12px 14px', borderRadius: '10px', background: '#FFFFFF', border: '1px solid #E2E8F0' }}>
                                                                <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#0D3B66', textTransform: 'uppercase', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                                    <ShieldCheck size={14} /> Alta Médica y Epicrisis
                                                                </div>
                                                                {r.es_internado_activo ? (
                                                                    <p style={{ margin: 0, fontSize: '0.76rem', color: '#475569', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                                        <Clock size={14} color="#2563EB" /> Paciente actualmente internado (auditoría concurrente).
                                                                    </p>
                                                                ) : (
                                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.76rem' }}>
                                                                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                                                                            <span style={{ color: '#475569', fontWeight: 600 }}>Alta Médica:</span>
                                                                            {det?.alta_medica ? (
                                                                                <span style={{ color: '#047857', fontWeight: 700 }}>OK · {det.alta_medica.fecha} ({det.alta_medica.profesional})</span>
                                                                            ) : (
                                                                                <span style={{ color: r.alta_medica_faltante ? '#B91C1C' : '#64748B', fontWeight: r.alta_medica_faltante ? 800 : 500 }}>
                                                                                    {r.alta_medica_faltante ? 'Faltante' : 'No requerida / Exenta'}
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                                                                            <span style={{ color: '#475569', fontWeight: 600 }}>Epicrisis:</span>
                                                                            {det?.epicrisis ? (
                                                                                <span style={{ color: '#047857', fontWeight: 700 }}>OK · {det.epicrisis.fecha} ({det.epicrisis.profesional})</span>
                                                                            ) : (
                                                                                <span style={{ color: r.epicrisis_faltante ? '#B45309' : '#64748B', fontWeight: r.epicrisis_faltante ? 700 : 500 }}>
                                                                                    {r.epicrisis_faltante ? 'Sin epicrisis registrada' : '—'}
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                        {r.motivo_alta && (
                                                                            <div style={{ fontSize: '0.72rem', color: '#64748B', paddingTop: '6px', borderTop: '1px solid #F1F5F9' }}>
                                                                                Motivo alta adm.: <strong>{r.motivo_alta}</strong>
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>

                                                        {/* 3. Workflow de Gestión */}
                                                        <div style={{
                                                            padding: '10px 12px', borderRadius: '10px', background: '#FFFFFF',
                                                            border: '1px solid #E2E8F0', display: 'flex', flexWrap: 'wrap',
                                                            alignItems: 'center', gap: '8px',
                                                        }}>
                                                            <select
                                                                value={draft.estado_gestion}
                                                                onChange={(e) => setEditDrafts((prev) => ({
                                                                    ...prev,
                                                                    [r.id_admision]: { ...draft, estado_gestion: e.target.value },
                                                                }))}
                                                                style={selectStyle}
                                                            >
                                                                {ESTADOS_GESTION.map((est) => (
                                                                    <option key={est} value={est}>{est}</option>
                                                                ))}
                                                            </select>
                                                            <input
                                                                type="text"
                                                                value={draft.observaciones_auditor}
                                                                onChange={(e) => setEditDrafts((prev) => ({
                                                                    ...prev,
                                                                    [r.id_admision]: { ...draft, observaciones_auditor: e.target.value },
                                                                }))}
                                                                placeholder="Observaciones del auditor (ej: Notificado al Dr. para completar foja)..."
                                                                style={{
                                                                    flex: '1 1 260px', height: '34px', padding: '0 12px',
                                                                    borderRadius: '8px', border: '1px solid #CBD5E1',
                                                                    fontSize: '0.78rem', color: '#0F172A', outline: 'none',
                                                                }}
                                                            />
                                                            <button
                                                                type="button"
                                                                onClick={() => handleSaveGestion(r)}
                                                                disabled={savingId === r.id_admision}
                                                                style={{
                                                                    display: 'inline-flex', alignItems: 'center', gap: '6px',
                                                                    height: '34px', padding: '0 14px', borderRadius: '8px',
                                                                    border: 'none', background: '#0D3B66', color: '#FFFFFF',
                                                                    fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer',
                                                                    opacity: savingId === r.id_admision ? 0.65 : 1,
                                                                }}
                                                            >
                                                                <Save size={14} />
                                                                <span>{savingId === r.id_admision ? 'Guardando...' : 'Guardar'}</span>
                                                            </button>
                                                        </div>
                                                    </>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* ─── PAGINACIÓN COMPACTA ─── */}
                {total > pageSize && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.78rem', color: '#475569', paddingTop: '4px' }}>
                        <span>
                            Mostrando {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} de {total} admisiones
                        </span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <button
                                type="button"
                                disabled={page <= 1}
                                onClick={() => setPage((p) => Math.max(1, p - 1))}
                                style={{
                                    width: '32px', height: '32px', borderRadius: '8px',
                                    border: '1px solid #CBD5E1', background: '#FFFFFF',
                                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                    cursor: page <= 1 ? 'not-allowed' : 'pointer', opacity: page <= 1 ? 0.45 : 1,
                                }}
                            >
                                <ChevronLeft size={16} />
                            </button>
                            <span style={{ fontWeight: 700 }}>
                                Página {page} / {totalPages}
                            </span>
                            <button
                                type="button"
                                disabled={page >= totalPages}
                                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                                style={{
                                    width: '32px', height: '32px', borderRadius: '8px',
                                    border: '1px solid #CBD5E1', background: '#FFFFFF',
                                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                    cursor: page >= totalPages ? 'not-allowed' : 'pointer', opacity: page >= totalPages ? 0.45 : 1,
                                }}
                            >
                                <ChevronRight size={16} />
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
