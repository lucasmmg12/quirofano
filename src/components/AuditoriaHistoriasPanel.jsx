/**
 * AuditoriaHistoriasPanel.jsx
 * Auditor de Historias Clínicas conectado a SALUS (Internados Activos + Altas 60 días)
 *
 * Diseño Calidad-QOAG:
 *  - Estructura limpia, minimalista y clínica (SIN KPI cards)
 *  - Bajo consumo de datos: el listado solo trae columnas escalares; el detalle clínico
 *    (timeline día por día, fojas quirúrgicas, alta médica/epicrisis) se descarga bajo demanda al desplegar
 *  - Detección automática: Gaps (con guardia nocturna 00-06 hs), Copy-Paste (>85%),
 *    Foja Quirúrgica faltante o incompleta (eximiendo Video Endoscopías), Alta Médica/Epicrisis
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

export default function AuditoriaHistoriasPanel({ addToast, currentUser }) {
    // Filtros
    const [scope, setScope] = useState('activos'); // 'activos' | 'altas60' | 'todos'
    const [riesgo, setRiesgo] = useState('inconsistencias'); // 'inconsistencias' | 'CRITICO' | 'MEDIO' | 'OK' | 'todos'
    const [inconsistenciaTipo, setInconsistenciaTipo] = useState('todas');
    const [obraSocial, setObraSocial] = useState('todas');
    const [estadoGestion, setEstadoGestion] = useState('todos');
    const [search, setSearch] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');
    const [page, setPage] = useState(1);
    const pageSize = 25;

    // Datos paginados (solo columnas escalares)
    const [rows, setRows] = useState([]);
    const [total, setTotal] = useState(0);
    const [loading, setLoading] = useState(true);

    // Metadatos livianos (Obras sociales + Ranking médicos desplegable)
    const [obrasSociales, setObrasSociales] = useState([]);
    const [rankingMedicos, setRankingMedicos] = useState([]);
    const [lastSyncedAt, setLastSyncedAt] = useState(null);
    const [showRanking, setShowRanking] = useState(false);

    // Desplegables con carga bajo demanda (cache por id_admision)
    const [expandedIds, setExpandedIds] = useState(new Set());
    const [detallesMap, setDetallesMap] = useState({});
    const [loadingDetalleIds, setLoadingDetalleIds] = useState(new Set());

    // Edición inline de workflow por admisión desplegada
    const [editDrafts, setEditDrafts] = useState({});
    const [savingId, setSavingId] = useState(null);

    // Sync SALUS y Export Excel
    const [syncing, setSyncing] = useState(false);
    const [exporting, setExporting] = useState(false);
    const pollRef = useRef(null);

    // Debounce de búsqueda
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

    useEffect(() => {
        loadMetadata();
    }, [loadMetadata]);

    useEffect(() => {
        loadList();
    }, [loadList]);

    useEffect(() => () => {
        if (pollRef.current) clearInterval(pollRef.current);
    }, []);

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

        // Descargar detalle_json bajo demanda solo si no está cacheado
        if (!detallesMap[id]) {
            setLoadingDetalleIds((prev) => new Set(prev).add(id));
            try {
                const det = await fetchAuditoriaHCDetalle(id);
                setDetallesMap((prev) => ({ ...prev, [id]: det }));
            } catch (err) {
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
                gestionado_por: currentUser?.nombre || currentUser?.username || 'Auditor',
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
            const reqId = await triggerSalusAuditoriaSync(currentUser?.username || 'auditoria_hc');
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
                scope,
                riesgo,
                inconsistenciaTipo,
                obraSocial,
                estadoGestion,
                search: debouncedSearch,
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
        if (nivel === 'CRITICO') return { bg: '#FEE2E2', color: '#B91C1C', label: 'Crítico' };
        if (nivel === 'MEDIO') return { bg: '#FEF3C7', color: '#92400E', label: 'Medio' };
        return { bg: '#DCFCE7', color: '#166534', label: 'OK' };
    };

    const badgeGestion = (est) => {
        if (est === 'Aprobado') return { bg: '#DCFCE7', color: '#166534' };
        if (est === 'Corregido') return { bg: '#DBEAFE', color: '#1D4ED8' };
        if (est === 'Notificado') return { bg: '#FEF3C7', color: '#92400E' };
        return { bg: '#F1F5F9', color: '#475569' };
    };

    return (
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-4 md:p-5 space-y-4">
            {/* Encabezado limpio y acciones principales (SIN KPI cards) */}
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-3 border-b border-slate-200">
                <div>
                    <div className="flex items-center gap-2">
                        <FileText className="w-5 h-5 text-[#0D3B66]" />
                        <h2 className="text-lg font-bold text-[#0D3B66] tracking-tight">
                            Auditoría de Historias Clínicas — SALUS
                        </h2>
                        <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                            {total} admisiones
                        </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                        Detección automática de gaps diarios, copy-paste, fojas quirúrgicas faltantes/incompletas (Video Endoscopías exentas) y alta médica.
                        {lastSyncedAt && <span className="ml-2 text-slate-400">· Último sync: {fmtDateTime(lastSyncedAt)}</span>}
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setShowRanking((v) => !v)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                            showRanking
                                ? 'bg-[#0D3B66] text-white border-[#0D3B66]'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                    >
                        <Users className="w-3.5 h-3.5" />
                        Ranking Médicos ({rankingMedicos.length})
                        {showRanking ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                    </button>

                    <button
                        type="button"
                        onClick={handleExportExcel}
                        disabled={exporting || total === 0}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50 transition-colors"
                    >
                        <Download className="w-3.5 h-3.5" />
                        {exporting ? 'Exportando...' : 'Exportar Excel'}
                    </button>

                    <button
                        type="button"
                        onClick={handleSyncSalus}
                        disabled={syncing}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0D3B66] hover:bg-[#0a2d4f] text-white disabled:opacity-60 transition-colors"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                        {syncing ? 'Sincronizando SALUS...' : 'Sincronizar SALUS'}
                    </button>
                </div>
            </div>

            {/* Desplegable de Ranking de Médicos (para Dirección Médica) */}
            {showRanking && (
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-bold text-[#0D3B66] uppercase tracking-wide">
                            Ranking de Profesionales con Inconsistencias (Top 25)
                        </span>
                        <span className="text-[11px] text-slate-500">Clic en un médico para filtrar sus historias</span>
                    </div>
                    {rankingMedicos.length === 0 ? (
                        <p className="text-xs text-slate-500 py-2">Sin inconsistencias registradas por profesional.</p>
                    ) : (
                        <div className="overflow-x-auto max-h-60 overflow-y-auto">
                            <table className="w-full text-xs text-left">
                                <thead className="bg-slate-100 text-slate-600 sticky top-0">
                                    <tr>
                                        <th className="py-1.5 px-2.5 font-semibold">Profesional</th>
                                        <th className="py-1.5 px-2 text-center font-semibold">Admisiones</th>
                                        <th className="py-1.5 px-2 text-center font-semibold">Con Fallas</th>
                                        <th className="py-1.5 px-2 text-center font-semibold">Gaps</th>
                                        <th className="py-1.5 px-2 text-center font-semibold">Copy-Paste</th>
                                        <th className="py-1.5 px-2 text-center font-semibold">Fojas Falt.</th>
                                        <th className="py-1.5 px-2 text-center font-semibold">Fojas Incomp.</th>
                                        <th className="py-1.5 px-2 text-center font-semibold">Sin Alta Méd.</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200 bg-white">
                                    {rankingMedicos.map((m) => (
                                        <tr
                                            key={m.medico}
                                            onClick={() => { setSearch(m.medico); setShowRanking(false); }}
                                            className="hover:bg-blue-50/60 cursor-pointer"
                                        >
                                            <td className="py-1.5 px-2.5 font-semibold text-slate-800">{m.medico}</td>
                                            <td className="py-1.5 px-2 text-center text-slate-600">{m.admisiones}</td>
                                            <td className="py-1.5 px-2 text-center font-bold text-red-700">{m.conInconsistencias}</td>
                                            <td className="py-1.5 px-2 text-center text-red-600 font-semibold">{m.gaps}</td>
                                            <td className="py-1.5 px-2 text-center text-amber-700">{m.duplicados}</td>
                                            <td className="py-1.5 px-2 text-center text-red-700 font-semibold">{m.fojasFaltantes}</td>
                                            <td className="py-1.5 px-2 text-center text-amber-700">{m.fojasIncompletas}</td>
                                            <td className="py-1.5 px-2 text-center text-slate-700">{m.altasFaltantes}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            )}

            {/* Barra compacta de filtros */}
            <div className="flex flex-wrap items-center gap-2">
                {/* Selector de alcance */}
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                    {[
                        { id: 'activos', label: 'Internados Activos' },
                        { id: 'altas60', label: 'Altas (60 días)' },
                        { id: 'todos', label: 'Todos' },
                    ].map((s) => (
                        <button
                            key={s.id}
                            type="button"
                            onClick={() => { setScope(s.id); setPage(1); }}
                            className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                                scope === s.id ? 'bg-[#0D3B66] text-white' : 'text-slate-600 hover:text-slate-900'
                            }`}
                        >
                            {s.label}
                        </button>
                    ))}
                </div>

                {/* Nivel de riesgo */}
                <select
                    value={riesgo}
                    onChange={(e) => { setRiesgo(e.target.value); setPage(1); }}
                    className="text-xs rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white text-slate-700 font-medium"
                >
                    <option value="inconsistencias">Solo con Inconsistencias</option>
                    <option value="CRITICO">Riesgo Crítico</option>
                    <option value="MEDIO">Riesgo Medio</option>
                    <option value="OK">Sin Inconsistencias (OK)</option>
                    <option value="todos">Todos los niveles</option>
                </select>

                {/* Tipo de inconsistencia */}
                <select
                    value={inconsistenciaTipo}
                    onChange={(e) => { setInconsistenciaTipo(e.target.value); setPage(1); }}
                    className="text-xs rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white text-slate-700 font-medium"
                >
                    <option value="todas">Todas las inconsistencias</option>
                    <option value="gaps">Días sin evolución (Gaps)</option>
                    <option value="duplicados">Evoluciones Copy-Paste</option>
                    <option value="foja_faltante">Falta Foja Quirúrgica</option>
                    <option value="foja_incompleta">Foja Quirúrgica incompleta</option>
                    <option value="alta_medica">Falta Alta Médica / Epicrisis</option>
                    <option value="endoscopia">Video Endoscopías (Exentas)</option>
                </select>

                {/* Obra Social */}
                <select
                    value={obraSocial}
                    onChange={(e) => { setObraSocial(e.target.value); setPage(1); }}
                    className="text-xs rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white text-slate-700 font-medium max-w-[210px]"
                >
                    <option value="todas">Todas las Obras Sociales</option>
                    {obrasSociales.map((os) => (
                        <option key={os} value={os}>{os}</option>
                    ))}
                </select>

                {/* Estado de gestión */}
                <select
                    value={estadoGestion}
                    onChange={(e) => { setEstadoGestion(e.target.value); setPage(1); }}
                    className="text-xs rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white text-slate-700 font-medium"
                >
                    <option value="todos">Estado: Todos</option>
                    {ESTADOS_GESTION.map((est) => (
                        <option key={est} value={est}>{est}</option>
                    ))}
                </select>

                {/* Buscador */}
                <div className="relative flex-1 min-w-[200px]">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Buscar paciente, DNI, admisión o médico..."
                        className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 focus:border-[#0D3B66] focus:outline-none"
                    />
                </div>
            </div>

            {/* Listado de Admisiones con Desplegables Bajo Demanda */}
            <div className="border border-slate-200 rounded-lg overflow-hidden">
                {loading ? (
                    <div className="py-12 text-center text-xs text-slate-500">
                        Cargando auditoría de historias clínicas...
                    </div>
                ) : rows.length === 0 ? (
                    <div className="py-12 text-center text-xs text-slate-500">
                        No se encontraron historias clínicas con los filtros seleccionados.
                    </div>
                ) : (
                    <div className="divide-y divide-slate-200">
                        {rows.map((r) => {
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
                                <div key={r.id_admision} className="bg-white">
                                    {/* Fila Resumen (clic para desplegar) */}
                                    <button
                                        type="button"
                                        onClick={() => handleToggleExpand(r)}
                                        className="w-full px-3.5 py-2.5 flex flex-col md:flex-row md:items-center justify-between gap-2 text-left hover:bg-slate-50/90 transition-colors"
                                    >
                                        <div className="flex items-start md:items-center gap-2.5 min-w-0 flex-1">
                                            <span className="mt-0.5 md:mt-0 text-slate-400 shrink-0">
                                                {isOpen ? <ChevronDown className="w-4 h-4 text-[#0D3B66]" /> : <ChevronRight className="w-4 h-4" />}
                                            </span>
                                            <div className="min-w-0">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <span className="text-xs font-bold text-[#0D3B66] font-mono">{r.numero_admision}</span>
                                                    <span className="text-xs font-bold text-slate-900 truncate">{r.paciente}</span>
                                                    {r.es_internado_activo && (
                                                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                                                            INTERNADO
                                                        </span>
                                                    )}
                                                    {r.es_uci && (
                                                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200">
                                                            UCI
                                                        </span>
                                                    )}
                                                    {r.es_video_endoscopia && (
                                                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-teal-50 text-teal-700 border border-teal-200">
                                                            Video Endoscopía (exenta FQ)
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                                    <span>{r.obra_social}</span>
                                                    <span>·</span>
                                                    <span>Hab: {r.habitacion || '—'}</span>
                                                    <span>·</span>
                                                    <span>Dr/a: {r.medico_cabecera || '—'}</span>
                                                    <span>·</span>
                                                    <span>
                                                        {fmtDate(r.fecha_ingreso)} → {r.fecha_alta ? fmtDate(r.fecha_alta) : 'Actual'} ({r.dias_estadia}d)
                                                    </span>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Badges de Inconsistencias + Estado Gestión */}
                                        <div className="flex flex-wrap items-center gap-1.5 pl-6 md:pl-0 shrink-0">
                                            {(r.inconsistencias_resumen || []).length > 0 ? (
                                                r.inconsistencias_resumen.map((inc, i) => (
                                                    <span
                                                        key={i}
                                                        className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200"
                                                    >
                                                        {inc}
                                                    </span>
                                                ))
                                            ) : (
                                                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1">
                                                    <CheckCircle2 className="w-3 h-3" /> Completa
                                                </span>
                                            )}

                                            <span
                                                className="text-[10.5px] font-bold px-2 py-0.5 rounded-full"
                                                style={{ backgroundColor: rk.bg, color: rk.color }}
                                            >
                                                {rk.label}
                                            </span>

                                            <span
                                                className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full"
                                                style={{ backgroundColor: bgGest.bg, color: bgGest.color }}
                                            >
                                                {r.estado_gestion || 'En Revisión'}
                                            </span>
                                        </div>
                                    </button>

                                    {/* Contenido Desplegable (Cargado Bajo Demanda) */}
                                    {isOpen && (
                                        <div className="px-4 py-3.5 bg-slate-50/80 border-t border-slate-200 space-y-4">
                                            {loadingDet ? (
                                                <div className="text-xs text-slate-500 py-4 text-center">
                                                    Cargando línea de tiempo, fojas quirúrgicas y evoluciones...
                                                </div>
                                            ) : (
                                                <>
                                                    {/* 1. Línea de tiempo día por día */}
                                                    <div>
                                                        <div className="text-[11px] font-bold text-[#0D3B66] uppercase tracking-wide mb-2 flex items-center gap-1.5">
                                                            <Stethoscope className="w-3.5 h-3.5" />
                                                            Evoluciones Día por Día ({det?.timeline?.length || 0} días)
                                                        </div>
                                                        {!det?.timeline?.length ? (
                                                            <p className="text-xs text-slate-500">Sin línea de tiempo disponible.</p>
                                                        ) : (
                                                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                                                                {det.timeline.map((d, idx) => {
                                                                    const isGap = d.status === 'GAP';
                                                                    const isDup = d.status === 'DUPLICADO';
                                                                    const isExento = d.status === 'EXENTO';
                                                                    return (
                                                                        <div
                                                                            key={idx}
                                                                            className={`p-2.5 rounded-lg border text-xs ${
                                                                                isGap
                                                                                    ? 'bg-red-50/70 border-red-200'
                                                                                    : isDup
                                                                                        ? 'bg-amber-50/70 border-amber-200'
                                                                                        : isExento
                                                                                            ? 'bg-slate-100/70 border-slate-200'
                                                                                            : 'bg-white border-slate-200'
                                                                            }`}
                                                                        >
                                                                            <div className="flex items-center justify-between gap-2">
                                                                                <span className="font-bold text-slate-800">{d.fecha}</span>
                                                                                <div className="flex items-center gap-1">
                                                                                    {d.hasFoja && (
                                                                                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-100 text-blue-800">
                                                                                            FQ
                                                                                        </span>
                                                                                    )}
                                                                                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                                                                        isGap ? 'bg-red-200 text-red-800'
                                                                                            : isDup ? 'bg-amber-200 text-amber-800'
                                                                                                : isExento ? 'bg-slate-200 text-slate-700'
                                                                                                    : 'bg-emerald-100 text-emerald-800'
                                                                                    }`}>
                                                                                        {d.status}
                                                                                    </span>
                                                                                </div>
                                                                            </div>
                                                                            <div className="text-[11px] text-slate-600 mt-1">
                                                                                {d.detalle}{d.profesional ? ` · ${d.profesional}` : ''}
                                                                            </div>
                                                                            {d.extracto && (
                                                                                <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">
                                                                                    {d.extracto}
                                                                                </p>
                                                                            )}
                                                                        </div>
                                                                    );
                                                                })}
                                                            </div>
                                                        )}
                                                    </div>

                                                    {/* 2. Foja Quirúrgica + Alta Médica / Epicrisis */}
                                                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                                                        {/* Bloque Quirúrgico */}
                                                        <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-2">
                                                            <div className="text-[11px] font-bold text-[#0D3B66] uppercase tracking-wide flex items-center gap-1.5">
                                                                <Scissors className="w-3.5 h-3.5" />
                                                                Foja Quirúrgica y Quirófano
                                                            </div>
                                                            {r.es_video_endoscopia ? (
                                                                <div className="text-xs text-teal-800 bg-teal-50 border border-teal-200 rounded-md p-2 flex items-start gap-2">
                                                                    <Info className="w-4 h-4 shrink-0 mt-0.5" />
                                                                    <span>Procedimiento de <strong>Video Endoscopía</strong> ({r.proceso || det?.cirugias?.[0]?.nombre || 'Endoscopía'}). No requiere Foja Quirúrgica.</span>
                                                                </div>
                                                            ) : r.foja_faltante ? (
                                                                <div className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-md p-2 flex items-start gap-2">
                                                                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                                                                    <div>
                                                                        <strong>Falta Foja Quirúrgica</strong> para cirugía registrada en quirófano:
                                                                        {(det?.cirugias || []).map((c, i) => (
                                                                            <div key={i} className="text-[11px] mt-0.5">
                                                                                • {c.fecha} — {c.nombre} (Dr/a. {c.cirujano || '—'})
                                                                            </div>
                                                                        ))}
                                                                    </div>
                                                                </div>
                                                            ) : (det?.fojas || []).length > 0 ? (
                                                                <div className="space-y-2">
                                                                    {det.fojas.map((f, idx) => (
                                                                        <div key={idx} className={`p-2 rounded-md border text-xs ${f.incompleta ? 'bg-amber-50/70 border-amber-200' : 'bg-slate-50 border-slate-200'}`}>
                                                                            <div className="flex justify-between gap-2 font-semibold text-slate-800">
                                                                                <span>{f.procedimiento || 'Procedimiento sin especificar'}</span>
                                                                                <span>{f.fecha_cirugia} {f.hora_comienzo && `(${f.hora_comienzo}–${f.hora_fin || '?'})`}</span>
                                                                            </div>
                                                                            <div className="text-[11px] text-slate-600 mt-0.5">
                                                                                Cirujano: {f.cirujano || '—'} · Anestesista: {f.anestesista || '—'}
                                                                            </div>
                                                                            {f.incompleta && (
                                                                                <div className="text-[11px] text-amber-800 font-semibold mt-1 flex items-center gap-1">
                                                                                    <AlertTriangle className="w-3.5 h-3.5" />
                                                                                    Campos faltantes: {f.campos_faltantes.join(', ')}
                                                                                </div>
                                                                            )}
                                                                        </div>
                                                                    ))}
                                                                </div>
                                                            ) : (
                                                                <p className="text-xs text-slate-500">Internación clínica / no quirúrgica.</p>
                                                            )}
                                                        </div>

                                                        {/* Bloque Alta Médica / Epicrisis */}
                                                        <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-2">
                                                            <div className="text-[11px] font-bold text-[#0D3B66] uppercase tracking-wide flex items-center gap-1.5">
                                                                <ShieldCheck className="w-3.5 h-3.5" />
                                                                Alta Médica y Epicrisis
                                                            </div>
                                                            {r.es_internado_activo ? (
                                                                <p className="text-xs text-slate-500 flex items-center gap-1.5">
                                                                    <Clock className="w-3.5 h-3.5 text-blue-600" />
                                                                    Paciente actualmente internado (auditoría concurrente).
                                                                </p>
                                                            ) : (
                                                                <div className="space-y-1.5 text-xs">
                                                                    <div className="flex items-center justify-between">
                                                                        <span className="text-slate-600 font-medium">Alta Médica:</span>
                                                                        {det?.alta_medica ? (
                                                                            <span className="text-emerald-700 font-semibold">
                                                                                OK · {det.alta_medica.fecha} ({det.alta_medica.profesional})
                                                                            </span>
                                                                        ) : (
                                                                            <span className={r.alta_medica_faltante ? 'text-red-700 font-bold' : 'text-slate-500'}>
                                                                                {r.alta_medica_faltante ? 'Faltante' : 'No requerida / Exenta'}
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    <div className="flex items-center justify-between">
                                                                        <span className="text-slate-600 font-medium">Epicrisis:</span>
                                                                        {det?.epicrisis ? (
                                                                            <span className="text-emerald-700 font-semibold">
                                                                                OK · {det.epicrisis.fecha} ({det.epicrisis.profesional})
                                                                            </span>
                                                                        ) : (
                                                                            <span className={r.epicrisis_faltante ? 'text-amber-700 font-bold' : 'text-slate-500'}>
                                                                                {r.epicrisis_faltante ? 'Sin epicrisis registrada' : '—'}
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    {r.motivo_alta && (
                                                                        <div className="text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                                                                            Motivo alta adm.: <strong>{r.motivo_alta}</strong>
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>

                                                    {/* 3. Workflow de Gestión del Auditor */}
                                                    <div className="p-3 rounded-lg bg-white border border-slate-200 flex flex-col md:flex-row md:items-center gap-2.5">
                                                        <select
                                                            value={draft.estado_gestion}
                                                            onChange={(e) => setEditDrafts((prev) => ({
                                                                ...prev,
                                                                [r.id_admision]: { ...draft, estado_gestion: e.target.value },
                                                            }))}
                                                            className="text-xs rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white font-semibold text-slate-700"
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
                                                            className="flex-1 text-xs rounded-lg border border-slate-300 px-3 py-1.5 focus:border-[#0D3B66] focus:outline-none"
                                                        />
                                                        <button
                                                            type="button"
                                                            onClick={() => handleSaveGestion(r)}
                                                            disabled={savingId === r.id_admision}
                                                            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#0D3B66] hover:bg-[#0a2d4f] text-white disabled:opacity-60"
                                                        >
                                                            <Save className="w-3.5 h-3.5" />
                                                            {savingId === r.id_admision ? 'Guardando...' : 'Guardar'}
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

            {/* Paginación compacta */}
            {total > pageSize && (
                <div className="flex items-center justify-between text-xs text-slate-600 pt-1">
                    <span>
                        Mostrando {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} de {total} admisiones
                    </span>
                    <div className="flex items-center gap-1.5">
                        <button
                            type="button"
                            disabled={page <= 1}
                            onClick={() => setPage((p) => Math.max(1, p - 1))}
                            className="p-1.5 rounded-lg border border-slate-300 disabled:opacity-40 hover:bg-slate-50"
                        >
                            <ChevronLeft className="w-4 h-4" />
                        </button>
                        <span className="px-2 font-semibold">
                            Página {page} / {totalPages}
                        </span>
                        <button
                            type="button"
                            disabled={page >= totalPages}
                            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                            className="p-1.5 rounded-lg border border-slate-300 disabled:opacity-40 hover:bg-slate-50"
                        >
                            <ChevronRight className="w-4 h-4" />
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
