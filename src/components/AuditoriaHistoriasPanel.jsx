/**
 * AuditoriaHistoriasPanel.jsx
 * Auditor de Historias Clínicas conectado a SALUS (Internados Activos + Altas 60 días)
 *
 * UX Calidad-QOAG (Sanatorio Argentino):
 *  - Segmentación por Sector de Internación en 1 clic (UCI, Neonatología, Pediatría, Internación Adultos, Hospital de Día, Guardia/Otros)
 *  - Chips rápidos por tipo de falla (Gaps, Copy-Paste, Fojas Quirúrgicas, Sin Alta Médica)
 *  - Dos modos de vista: "Por Sector" (ordenado por cama) o "Prioridad Crítica"
 *  - Progreso de auditoría ("Revisadas X / Y") + toggle rápido "Solo sin revisar"
 *  - Filtros secundarios (Obra Social, Riesgo, Estado) agrupados en "Más filtros" para mantener la vista limpia
 *  - Detalle clínico bajo demanda en Drawer lateral (AuditoriaHCDrawer)
 */
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
    Search, RefreshCw, Download, ChevronDown, ChevronRight,
    CheckCircle2, FileText, Users, ChevronLeft, SlidersHorizontal,
    Activity, Baby, BedDouble, Building2, Stethoscope, ShieldAlert,
    LayoutGrid, ArrowUpDown, EyeOff, X
} from 'lucide-react';
import {
    fetchAuditoriaHCScope,
    fetchAuditoriaHCDetalle,
    fetchAuditoriaHCMetadata,
    updateAuditoriaGestion,
    triggerSalusAuditoriaSync,
    pollSalusSyncStatus,
} from '../services/hcSalusAuditoriaService';
import { generarExcelAuditoriaHC } from '../utils/hcAuditoriaExcelExporter';
import AuditoriaHCDrawer from './AuditoriaHCDrawer';

const ESTADOS_GESTION = ['En Revisión', 'Notificado', 'Corregido', 'Aprobado'];

const SECTORS = [
    { id: 'todos', label: 'Todos los sectores', short: 'Todos', icon: LayoutGrid, accent: '#003B73' },
    { id: 'uci', label: 'UCI Adultos', short: 'UCI Adultos', icon: Activity, accent: '#7E22CE' },
    { id: 'neo', label: 'Neonatología', short: 'Neonatología', icon: Baby, accent: '#0284C7' },
    { id: 'pediatria', label: 'Pediatría', short: 'Pediatría', icon: Stethoscope, accent: '#0D9488' },
    { id: 'internacion', label: 'Internación Adultos', short: 'Internación', icon: BedDouble, accent: '#0056A6' },
    { id: 'hdd', label: 'Hospital de Día', short: 'Hosp. de Día', icon: Building2, accent: '#D97706' },
    { id: 'otros', label: 'Guardia / Otros', short: 'Guardia/Otros', icon: ShieldAlert, accent: '#475569' },
];

const SECTOR_ORDER = ['uci', 'neo', 'pediatria', 'internacion', 'hdd', 'otros'];

const EXCLUDED_NON_INPATIENT_RE = /(TOMOGRAF|ECOGRAF|RAYOS|RESONANC|MAMOGRAF|HEMOTERAP|LABORAT|CONSULTOR)/i;

function isExcludedNonInpatient(row) {
    const num = String(row.numero_admision || '').toUpperCase().trim();
    if (/^A\d/.test(num)) return true;
    const text = `${row.habitacion || ''} ${row.servicio || ''}`;
    return EXCLUDED_NON_INPATIENT_RE.test(text);
}

function classifySector(row) {
    const num = String(row.numero_admision || '').toUpperCase().trim();
    const serv = String(row.servicio || '').toUpperCase().trim();
    const hab = String(row.habitacion || '').toUpperCase().trim();

    // 1. Hospital de Día primero (evita que "Box 1-B1" de HDD se confunda con UCI)
    if (num.startsWith('H') || /HOSPITAL\s+DE\s+D[IÍ]A/.test(serv)) return 'hdd';

    // 2. Shock Room / Guardia
    if (num.startsWith('SR') || /SHOCK\s*ROOM/.test(serv)) return 'otros';

    // 3. UCI Adultos / Terapia Intermedia
    if (num.startsWith('UCI') || /\b(UCI|UTI|TERAPIA\s+INTENSIVA|TERAPIA\s+INTERMEDIA|CUIDADOS\s+INTENSIVOS)\b/.test(serv)) {
        return 'uci';
    }

    // 4. Neonatología
    if (num.startsWith('N0') || /NEO(NATOL)?/.test(serv) || /\bCUNA\b/.test(hab)) return 'neo';

    // 5. Pediatría
    if (/PEDIATR/.test(serv) || num.startsWith('P') || num.startsWith('T')) return 'pediatria';

    // 6. Internación Adultos / Pisos / Quirófanos Centrales
    if (
        num.startsWith('I')
        || /INTERNAD|INTERNACION|QUIROFANOS\s+CENTRALES|CLINICA\s+MEDICA|CIRUGIA|GINECOLOGIA|TRAUMATOLOGIA|UROLOGIA|CARDIOLOGIA/.test(serv)
    ) {
        return 'internacion';
    }

    return 'otros';
}

function isRealUci(row) {
    return classifySector(row) === 'uci';
}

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
    // Alcance principal
    const [scope, setScope] = useState('activos');
    const [sector, setSector] = useState('todos');
    const [fallaChip, setFallaChip] = useState('todas'); // 'todas' | 'gaps' | 'duplicados' | 'fojas' | 'alta_medica' | 'endoscopia'
    const [soloConFallas, setSoloConFallas] = useState(true);
    const [soloSinRevisar, setSoloSinRevisar] = useState(false);
    const [viewMode, setViewMode] = useState('sector'); // 'sector' | 'prioridad'

    // Filtros secundarios (ocultos bajo "Más filtros")
    const [showMoreFilters, setShowMoreFilters] = useState(false);
    const [riesgo, setRiesgo] = useState('todos'); // 'todos' | 'CRITICO' | 'MEDIO' | 'OK'
    const [obraSocial, setObraSocial] = useState('todas');
    const [estadoGestion, setEstadoGestion] = useState('todos');
    const [fechaDesde, setFechaDesde] = useState('');
    const [fechaHasta, setFechaHasta] = useState('');

    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const pageSize = 30;

    // Sectores colapsados en vista agrupada (todos colapsados por defecto)
    const [collapsedSectors, setCollapsedSectors] = useState(() => new Set(SECTOR_ORDER));

    // Datos cargados del scope actual (solo columnas escalares, ultra-liviano)
    const [allRows, setAllRows] = useState([]);
    const [loading, setLoading] = useState(true);

    const [obrasSociales, setObrasSociales] = useState([]);
    const [rankingMedicos, setRankingMedicos] = useState([]);
    const [lastSyncedAt, setLastSyncedAt] = useState(null);
    const [showRanking, setShowRanking] = useState(false);

    // Drawer + detalle bajo demanda
    const [expandedIds, setExpandedIds] = useState(new Set());
    const [detallesMap, setDetallesMap] = useState({});
    const [loadingDetalleIds, setLoadingDetalleIds] = useState(new Set());

    const [editDrafts, setEditDrafts] = useState({});
    const [savingId, setSavingId] = useState(null);

    const [syncing, setSyncing] = useState(false);
    const [exporting, setExporting] = useState(false);
    const pollRef = useRef(null);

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

    const loadScopeRows = useCallback(async () => {
        setLoading(true);
        try {
            const data = await fetchAuditoriaHCScope(scope);
            setAllRows(data);
        } catch (err) {
            console.error('[AuditoriaHC] Scope error:', err);
            addToast?.(`Error cargando auditoría HC: ${err.message}`, 'error');
        } finally {
            setLoading(false);
        }
    }, [scope, addToast]);

    useEffect(() => { loadMetadata(); }, [loadMetadata]);
    useEffect(() => { loadScopeRows(); setPage(1); }, [loadScopeRows]);
    useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current); }, []);

    // Enriquecer filas con sector calculado, excluir habitaciones no-internación y filtrar por Desde/Hasta
    const enrichedRows = useMemo(() => {
        return allRows
            .filter((r) => !isExcludedNonInpatient(r))
            .map((r) => ({ ...r, _sector: classifySector(r) }))
            .filter((r) => {
                if (!fechaDesde && !fechaHasta) return true;
                const refIso = scope === 'altas60' ? (r.fecha_alta || r.fecha_ingreso) : r.fecha_ingreso;
                if (!refIso) return false;
                const ymd = String(refIso).slice(0, 10);
                if (fechaDesde && ymd < fechaDesde) return false;
                if (fechaHasta && ymd > fechaHasta) return false;
                return true;
            });
    }, [allRows, fechaDesde, fechaHasta, scope]);

    // Contadores por sector (sobre el alcance actual, sin filtrar por sector)
    const sectorStats = useMemo(() => {
        const stats = {
            todos: { total: enrichedRows.length, conFallas: 0 },
        };
        for (const s of SECTOR_ORDER) stats[s] = { total: 0, conFallas: 0 };
        for (const r of enrichedRows) {
            const hasFail = Number(r.total_inconsistencias || 0) > 0;
            if (hasFail) stats.todos.conFallas++;
            if (stats[r._sector]) {
                stats[r._sector].total++;
                if (hasFail) stats[r._sector].conFallas++;
            }
        }
        return stats;
    }, [enrichedRows]);

    // Base filtrada por sector + búsqueda + filtros secundarios (para contar los chips de falla)
    const sectorAndSecondaryFiltered = useMemo(() => {
        const q = String(search || '').trim().toLowerCase();
        return enrichedRows.filter((r) => {
            if (sector !== 'todos' && r._sector !== sector) return false;
            if (obraSocial !== 'todas' && r.obra_social !== obraSocial) return false;
            if (estadoGestion !== 'todos' && (r.estado_gestion || 'En Revisión') !== estadoGestion) return false;
            if (soloSinRevisar && ['Notificado', 'Corregido', 'Aprobado'].includes(r.estado_gestion)) return false;
            if (riesgo !== 'todos' && r.nivel_riesgo !== riesgo) return false;
            if (q) {
                const hay = [
                    r.paciente, r.numero_admision, r.dni, r.medico_cabecera,
                    r.obra_social, r.habitacion, r.servicio,
                ].filter(Boolean).join(' ').toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [enrichedRows, sector, obraSocial, estadoGestion, soloSinRevisar, riesgo, search]);

    // Contadores de chips de falla
    const chipCounts = useMemo(() => {
        let gaps = 0, duplicados = 0, fojas = 0, alta_medica = 0, endoscopia = 0, conFallas = 0;
        for (const r of sectorAndSecondaryFiltered) {
            if (Number(r.total_inconsistencias || 0) > 0) conFallas++;
            if (Number(r.gaps_count || 0) > 0) gaps++;
            if (Number(r.duplicados_count || 0) > 0) duplicados++;
            if (r.foja_faltante || r.foja_incompleta) fojas++;
            if (r.alta_medica_faltante || r.epicrisis_faltante) alta_medica++;
            if (r.es_video_endoscopia) endoscopia++;
        }
        return { gaps, duplicados, fojas, alta_medica, endoscopia, conFallas, total: sectorAndSecondaryFiltered.length };
    }, [sectorAndSecondaryFiltered]);

    // Progreso de revisión (sobre historias con fallas del sector actual)
    const auditProgress = useMemo(() => {
        const scopeBase = sector === 'todos'
            ? enrichedRows
            : enrichedRows.filter((r) => r._sector === sector);
        const withIssues = scopeBase.filter((r) => Number(r.total_inconsistencias || 0) > 0);
        const reviewed = withIssues.filter((r) => ['Notificado', 'Corregido', 'Aprobado'].includes(r.estado_gestion)).length;
        return { reviewed, total: withIssues.length };
    }, [enrichedRows, sector]);

    // Lista final filtrada
    const filteredRows = useMemo(() => {
        let list = sectorAndSecondaryFiltered;
        if (fallaChip === 'gaps') list = list.filter((r) => Number(r.gaps_count || 0) > 0);
        else if (fallaChip === 'duplicados') list = list.filter((r) => Number(r.duplicados_count || 0) > 0);
        else if (fallaChip === 'fojas') list = list.filter((r) => r.foja_faltante || r.foja_incompleta);
        else if (fallaChip === 'alta_medica') list = list.filter((r) => r.alta_medica_faltante || r.epicrisis_faltante);
        else if (fallaChip === 'endoscopia') list = list.filter((r) => r.es_video_endoscopia);
        else if (soloConFallas && riesgo !== 'OK') {
            list = list.filter((r) => Number(r.total_inconsistencias || 0) > 0);
        }

        if (viewMode === 'prioridad') {
            return [...list].sort((a, b) => {
                const diff = Number(b.total_inconsistencias || 0) - Number(a.total_inconsistencias || 0);
                if (diff !== 0) return diff;
                return String(b.fecha_ingreso || '').localeCompare(String(a.fecha_ingreso || ''));
            });
        }

        // Modo Por Sector: orden natural por cama / habitación dentro de cada sector
        return [...list].sort((a, b) => {
            const habA = String(a.habitacion || 'ZZZ');
            const habB = String(b.habitacion || 'ZZZ');
            const cmpHab = habA.localeCompare(habB, 'es', { numeric: true });
            if (cmpHab !== 0) return cmpHab;
            return Number(b.total_inconsistencias || 0) - Number(a.total_inconsistencias || 0);
        });
    }, [sectorAndSecondaryFiltered, fallaChip, soloConFallas, riesgo, viewMode]);

    // Agrupación por sector (cuando viewMode === 'sector')
    const groupedBySector = useMemo(() => {
        if (viewMode !== 'sector') return [];
        const groups = new Map();
        for (const r of filteredRows) {
            if (!groups.has(r._sector)) groups.set(r._sector, []);
            groups.get(r._sector).push(r);
        }
        return SECTOR_ORDER
            .filter((sId) => groups.has(sId))
            .map((sId) => {
                const meta = SECTORS.find((x) => x.id === sId) || SECTORS[SECTORS.length - 1];
                const items = groups.get(sId);
                const criticos = items.filter((x) => x.nivel_riesgo === 'CRITICO').length;
                return { sectorId: sId, meta, items, criticos };
            });
    }, [filteredRows, viewMode]);

    const activeSecondaryCount = (riesgo !== 'todos' ? 1 : 0)
        + (obraSocial !== 'todas' ? 1 : 0)
        + (estadoGestion !== 'todos' ? 1 : 0)
        + (fallaChip === 'endoscopia' ? 1 : 0)
        + (fechaDesde ? 1 : 0)
        + (fechaHasta ? 1 : 0);

    const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
    const pagedRows = useMemo(() => {
        const start = (page - 1) * pageSize;
        return filteredRows.slice(start, start + pageSize);
    }, [filteredRows, page]);

    const handleToggleExpand = async (row) => {
        const id = row.id_admision;
        if (expandedIds.has(id)) {
            setExpandedIds(new Set());
            return;
        }
        setExpandedIds(new Set([id]));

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
            setAllRows((prev) => prev.map((r) => (r.id_admision === id ? updated : r)));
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
                        await Promise.all([loadScopeRows(), loadMetadata()]);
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
        if (exporting || filteredRows.length === 0) return;
        setExporting(true);
        try {
            const scopeName = scope === 'activos' ? 'Internados Activos' : scope === 'altas60' ? 'Altas 60 días' : 'Todas';
            const sectorLabel = SECTORS.find((s) => s.id === sector)?.label || 'Todos';
            await generarExcelAuditoriaHC({
                rows: filteredRows,
                rankingMedicos,
                filtroLabel: `${scopeName} · ${sectorLabel}`,
            });
            addToast?.(`Excel profesional generado (${filteredRows.length} admisiones)`, 'success');
        } catch (err) {
            addToast?.(`Error generando Excel: ${err.message}`, 'error');
        } finally {
            setExporting(false);
        }
    };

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

    const toggleSectorCollapse = (sId) => {
        setCollapsedSectors((prev) => {
            const next = new Set(prev);
            if (next.has(sId)) next.delete(sId);
            else next.add(sId);
            return next;
        });
    };

    const renderAdmissionRow = (r, isFirst) => {
        const isOpen = expandedIds.has(r.id_admision);
        const rk = badgeRiesgo(r.nivel_riesgo);
        const bgGest = badgeGestion(r.estado_gestion);
        const showUciBadge = isRealUci(r);

        return (
            <div
                key={r.id_admision}
                style={{
                    borderTop: isFirst ? 'none' : '1px solid #E2E8F0',
                    background: '#FFFFFF',
                }}
            >
                <button
                    type="button"
                    onClick={() => handleToggleExpand(r)}
                    style={{
                        width: '100%',
                        padding: '11px 16px',
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                        border: 'none',
                        background: isOpen ? '#EFF6FF' : '#FFFFFF',
                        textAlign: 'left',
                        cursor: 'pointer',
                        transition: 'background 0.12s ease',
                    }}
                >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: '1 1 380px' }}>
                        <span style={{ color: isOpen ? '#003B73' : '#94A3B8', flexShrink: 0, display: 'inline-flex' }}>
                            {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                        </span>
                        <div style={{ minWidth: 0 }}>
                            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '7px' }}>
                                {r.habitacion && (
                                    <span style={{
                                        fontSize: '0.72rem', fontWeight: 800, color: '#003B73',
                                        background: '#E0F2FE', border: '1px solid #BAE6FD',
                                        padding: '2px 7px', borderRadius: '6px',
                                    }}>
                                        {r.habitacion}
                                    </span>
                                )}
                                <span style={{
                                    fontSize: '0.73rem', fontWeight: 700, color: '#475569',
                                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                                    background: '#F1F5F9', padding: '2px 7px', borderRadius: '6px',
                                }}>
                                    {r.numero_admision}
                                </span>
                                <span style={{ fontSize: '0.86rem', fontWeight: 800, color: '#0F172A' }}>
                                    {r.paciente}
                                </span>
                                {showUciBadge && (
                                    <span style={{
                                        fontSize: '0.65rem', fontWeight: 800, padding: '2px 7px',
                                        borderRadius: '6px', background: '#F3E8FF', color: '#7E22CE',
                                        border: '1px solid #E9D5FF',
                                    }}>
                                        UCI
                                    </span>
                                )}
                                {r.es_video_endoscopia && (
                                    <span style={{
                                        fontSize: '0.66rem', fontWeight: 700, padding: '2px 7px',
                                        borderRadius: '6px', background: '#F0FDFA', color: '#0F766E',
                                        border: '1px solid #99F6E4',
                                    }}>
                                        Video Endoscopía (exenta FQ)
                                    </span>
                                )}
                            </div>
                            <div style={{
                                fontSize: '0.74rem', color: '#64748B', marginTop: '4px',
                                display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px',
                            }}>
                                <span style={{ fontWeight: 600, color: '#334155' }}>{r.obra_social}</span>
                                <span>·</span>
                                <span>Dr/a: {r.medico_cabecera || '—'}</span>
                                <span>·</span>
                                <span>{fmtDate(r.fecha_ingreso)} → {r.fecha_alta ? fmtDate(r.fecha_alta) : 'Actual'} ({r.dias_estadia}d)</span>
                            </div>
                        </div>
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                        {(r.inconsistencias_resumen || []).length > 0 ? (
                            r.inconsistencias_resumen.map((inc, i) => (
                                <span
                                    key={i}
                                    style={{
                                        fontSize: '0.71rem', fontWeight: 700,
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
                                fontSize: '0.71rem', fontWeight: 700,
                                padding: '3px 9px', borderRadius: '999px',
                                background: '#ECFDF5', color: '#047857',
                                border: '1px solid #A7F3D0',
                                display: 'inline-flex', alignItems: 'center', gap: '4px',
                            }}>
                                <CheckCircle2 size={12} /> Completa
                            </span>
                        )}

                        <span style={{
                            fontSize: '0.69rem', fontWeight: 800,
                            padding: '3px 9px', borderRadius: '999px',
                            background: rk.bg, color: rk.color, border: `1px solid ${rk.border}`,
                        }}>
                            {rk.label}
                        </span>

                        <span style={{
                            fontSize: '0.69rem', fontWeight: 700,
                            padding: '3px 9px', borderRadius: '999px',
                            background: bgGest.bg, color: bgGest.color, border: `1px solid ${bgGest.border}`,
                        }}>
                            {r.estado_gestion || 'En Revisión'}
                        </span>
                    </div>
                </button>
            </div>
        );
    };

    return (
        <div style={{
            padding: '14px 18px',
            width: '100%',
            boxSizing: 'border-box',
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
                gap: '14px',
            }}>
                {/* ─── CABECERA LIMPIA + PROGRESO + ACCIONES ─── */}
                <div style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    paddingBottom: '12px',
                    borderBottom: '1px solid #E2E8F0',
                }}>
                    <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                            <div style={{
                                width: '34px', height: '34px', borderRadius: '9px',
                                background: '#EFF6FF', border: '1px solid #BFDBFE',
                                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                            }}>
                                <FileText size={18} color="#003B73" />
                            </div>
                            <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: '#003B73', letterSpacing: '-0.02em' }}>
                                Auditoría de Historias Clínicas — SALUS
                            </h2>
                            <span style={{
                                fontSize: '0.73rem', fontWeight: 700, padding: '3px 10px',
                                borderRadius: '999px', background: '#EFF6FF', color: '#003B73',
                                border: '1px solid #BFDBFE',
                            }}>
                                Revisadas: {auditProgress.reviewed} / {auditProgress.total}
                            </span>
                        </div>
                        <p style={{ margin: '5px 0 0', fontSize: '0.76rem', color: '#64748B' }}>
                            Segmentado por sector de internación · Video Endoscopías exentas de foja quirúrgica.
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
                                border: showRanking ? '1px solid #003B73' : '1px solid #CBD5E1',
                                background: showRanking ? '#003B73' : '#FFFFFF',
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
                            disabled={exporting || filteredRows.length === 0}
                            style={{
                                display: 'inline-flex', alignItems: 'center', gap: '6px',
                                height: '34px', padding: '0 14px', borderRadius: '8px',
                                border: 'none', background: '#059669', color: '#FFFFFF',
                                fontSize: '0.78rem', fontWeight: 700,
                                cursor: exporting || filteredRows.length === 0 ? 'not-allowed' : 'pointer',
                                opacity: exporting || filteredRows.length === 0 ? 0.55 : 1,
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
                                border: 'none', background: '#003B73', color: '#FFFFFF',
                                fontSize: '0.78rem', fontWeight: 700,
                                cursor: syncing ? 'wait' : 'pointer',
                                opacity: syncing ? 0.7 : 1,
                            }}
                        >
                            <RefreshCw size={14} style={syncing ? { animation: 'spin 1s linear infinite' } : undefined} />
                            <span>{syncing ? 'Sincronizando...' : 'Sincronizar SALUS'}</span>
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
                            <span style={{ fontSize: '0.76rem', fontWeight: 800, color: '#003B73', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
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
                                        <tr style={{ background: '#003B73', color: '#FFFFFF', position: 'sticky', top: 0 }}>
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
                                                onClick={() => { setSearch(m.medico); setSector('todos'); setShowRanking(false); }}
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

                {/* ─── 1. TARJETAS DE SECTOR DE INTERNACIÓN (1 CLIC) ─── */}
                <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
                    gap: '9px',
                }}>
                    {SECTORS.map((s) => {
                        const Icon = s.icon;
                        const st = sectorStats[s.id] || { total: 0, conFallas: 0 };
                        const active = sector === s.id;
                        return (
                            <button
                                key={s.id}
                                type="button"
                                onClick={() => {
                                    setSector(s.id);
                                    setPage(1);
                                    if (s.id === 'todos') {
                                        setCollapsedSectors(new Set(SECTOR_ORDER));
                                    } else {
                                        setCollapsedSectors((prev) => {
                                            const next = new Set(prev);
                                            next.delete(s.id);
                                            return next;
                                        });
                                    }
                                }}
                                style={{
                                    padding: '11px 13px',
                                    borderRadius: '11px',
                                    border: active ? '1px solid #003B73' : '1px solid #DBEAFE',
                                    borderTop: active ? '3px solid #38BDF8' : '3px solid #93C5FD',
                                    background: active
                                        ? 'linear-gradient(135deg, #003B73 0%, #0056A6 100%)'
                                        : 'linear-gradient(180deg, #FFFFFF 0%, #F8FBFF 100%)',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '7px',
                                    textAlign: 'left',
                                    cursor: 'pointer',
                                    transition: 'all 0.15s ease',
                                    boxShadow: active
                                        ? '0 6px 16px rgba(0, 59, 115, 0.22)'
                                        : '0 1px 3px rgba(0, 59, 115, 0.05)',
                                }}
                            >
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', width: '100%' }}>
                                    <span style={{
                                        display: 'inline-flex', alignItems: 'center', gap: '6px',
                                        fontSize: '0.76rem', fontWeight: 800,
                                        color: active ? '#FFFFFF' : '#003B73',
                                    }}>
                                        <Icon size={14} color={active ? '#7DD3FC' : '#0056A6'} />
                                        {s.short}
                                    </span>
                                    <span style={{
                                        fontSize: '0.73rem', fontWeight: 800,
                                        padding: '1px 7px', borderRadius: '999px',
                                        background: active ? 'rgba(255,255,255,0.18)' : '#EFF6FF',
                                        color: active ? '#FFFFFF' : '#003B73',
                                    }}>
                                        {st.total}
                                    </span>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                                    {st.conFallas > 0 ? (
                                        <span style={{
                                            fontSize: '0.68rem', fontWeight: 800,
                                            padding: '2px 8px', borderRadius: '999px',
                                            background: active ? 'rgba(254, 226, 226, 0.95)' : '#FEE2E2',
                                            color: '#B91C1C',
                                            border: '1px solid #FECACA',
                                        }}>
                                            {st.conFallas} con fallas
                                        </span>
                                    ) : (
                                        <span style={{
                                            fontSize: '0.68rem', fontWeight: 700,
                                            padding: '2px 8px', borderRadius: '999px',
                                            background: active ? 'rgba(236, 253, 245, 0.95)' : '#ECFDF5',
                                            color: '#047857',
                                            border: '1px solid #A7F3D0',
                                        }}>
                                            Todo OK
                                        </span>
                                    )}
                                </div>
                            </button>
                        );
                    })}
                </div>

                {/* ─── 2. FILA PRINCIPAL LIMPIA: ALCANCE + MODO DE VISTA + BUSCADOR + MÁS FILTROS ─── */}
                <div style={{
                    display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px',
                    padding: '10px 12px',
                    borderRadius: '11px',
                    background: '#F0F6FC',
                    border: '1px solid #DBEAFE',
                }}>
                    {/* Segmentado de alcance */}
                    <div style={{
                        display: 'inline-flex', padding: '3px', borderRadius: '9px',
                        background: '#F1F5F9', border: '1px solid #E2E8F0',
                    }}>
                        {[
                            { id: 'activos', label: 'Internados Activos' },
                            { id: 'altas60', label: 'Altas (60d)' },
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
                                        background: active ? '#003B73' : 'transparent',
                                        color: active ? '#FFFFFF' : '#475569',
                                        fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer',
                                    }}
                                >
                                    {s.label}
                                </button>
                            );
                        })}
                    </div>

                    {/* Toggle Vista: Por Sector vs Prioridad Crítica */}
                    <div style={{
                        display: 'inline-flex', padding: '3px', borderRadius: '9px',
                        background: '#F1F5F9', border: '1px solid #E2E8F0',
                    }}>
                        {[
                            { id: 'sector', label: 'Por Sector' },
                            { id: 'prioridad', label: 'Prioridad Crítica' },
                        ].map((m) => {
                            const active = viewMode === m.id;
                            return (
                                <button
                                    key={m.id}
                                    type="button"
                                    onClick={() => { setViewMode(m.id); setPage(1); }}
                                    style={{
                                        padding: '5px 10px', borderRadius: '7px', border: 'none',
                                        background: active ? '#FFFFFF' : 'transparent',
                                        color: active ? '#003B73' : '#64748B',
                                        boxShadow: active ? '0 1px 3px rgba(15,23,42,0.08)' : 'none',
                                        fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer',
                                        display: 'inline-flex', alignItems: 'center', gap: '4px',
                                    }}
                                >
                                    {m.id === 'prioridad' && <ArrowUpDown size={12} />}
                                    {m.label}
                                </button>
                            );
                        })}
                    </div>

                    {/* Toggle rápido: Solo sin revisar */}
                    <button
                        type="button"
                        onClick={() => { setSoloSinRevisar((v) => !v); setPage(1); }}
                        style={{
                            height: '34px', padding: '0 11px', borderRadius: '8px',
                            border: soloSinRevisar ? '1px solid #003B73' : '1px solid #CBD5E1',
                            background: soloSinRevisar ? '#EFF6FF' : '#FFFFFF',
                            color: soloSinRevisar ? '#003B73' : '#475569',
                            fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer',
                            display: 'inline-flex', alignItems: 'center', gap: '5px',
                        }}
                    >
                        <EyeOff size={13} />
                        Solo sin revisar
                    </button>

                    {/* Buscador */}
                    <div style={{ position: 'relative', flex: '1 1 220px', minWidth: '190px' }}>
                        <Search size={14} color="#94A3B8" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                            placeholder="Buscar paciente, cama, DNI, admisión o médico..."
                            style={{
                                width: '100%', height: '34px', padding: '0 28px 0 32px',
                                borderRadius: '8px', border: '1px solid #CBD5E1',
                                fontSize: '0.77rem', color: '#0F172A', outline: 'none',
                                boxSizing: 'border-box',
                            }}
                        />
                        {search && (
                            <button
                                type="button"
                                onClick={() => setSearch('')}
                                style={{
                                    position: 'absolute', right: '7px', top: '50%', transform: 'translateY(-50%)',
                                    background: 'none', border: 'none', color: '#94A3B8', cursor: 'pointer', padding: '2px', display: 'inline-flex',
                                }}
                            >
                                <X size={13} />
                            </button>
                        )}
                    </div>

                    {/* Botón Más Filtros */}
                    <button
                        type="button"
                        onClick={() => setShowMoreFilters((v) => !v)}
                        style={{
                            height: '34px', padding: '0 12px', borderRadius: '8px',
                            border: showMoreFilters || activeSecondaryCount > 0 ? '1px solid #003B73' : '1px solid #CBD5E1',
                            background: showMoreFilters ? '#003B73' : activeSecondaryCount > 0 ? '#EFF6FF' : '#FFFFFF',
                            color: showMoreFilters ? '#FFFFFF' : activeSecondaryCount > 0 ? '#003B73' : '#475569',
                            fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer',
                            display: 'inline-flex', alignItems: 'center', gap: '6px',
                        }}
                    >
                        <SlidersHorizontal size={13} />
                        <span>Más filtros{activeSecondaryCount > 0 ? ` (${activeSecondaryCount})` : ''}</span>
                    </button>
                </div>

                {/* ─── PANEL DESPLEGABLE DE FILTROS SECUNDARIOS ─── */}
                {showMoreFilters && (
                    <div style={{
                        padding: '12px 14px',
                        borderRadius: '10px',
                        background: '#F8FAFC',
                        border: '1px solid #E2E8F0',
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        gap: '10px',
                    }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ fontSize: '0.73rem', fontWeight: 700, color: '#475569' }}>Desde:</span>
                            <input
                                type="date"
                                value={fechaDesde}
                                onChange={(e) => { setFechaDesde(e.target.value); setPage(1); }}
                                style={{ ...selectStyle, padding: '0 8px' }}
                            />
                            <span style={{ fontSize: '0.73rem', fontWeight: 700, color: '#475569' }}>Hasta:</span>
                            <input
                                type="date"
                                value={fechaHasta}
                                onChange={(e) => { setFechaHasta(e.target.value); setPage(1); }}
                                style={{ ...selectStyle, padding: '0 8px' }}
                            />
                        </div>

                        <select value={riesgo} onChange={(e) => { setRiesgo(e.target.value); setPage(1); }} style={selectStyle}>
                            <option value="todos">Riesgo: Todos</option>
                            <option value="CRITICO">Solo Crítico</option>
                            <option value="MEDIO">Solo Medio</option>
                            <option value="OK">Sin Inconsistencias (OK)</option>
                        </select>

                        <select value={obraSocial} onChange={(e) => { setObraSocial(e.target.value); setPage(1); }} style={{ ...selectStyle, maxWidth: '240px' }}>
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

                        <button
                            type="button"
                            onClick={() => { setFallaChip((v) => (v === 'endoscopia' ? 'todas' : 'endoscopia')); setPage(1); }}
                            style={{
                                height: '34px', padding: '0 11px', borderRadius: '8px',
                                border: fallaChip === 'endoscopia' ? '1px solid #0F766E' : '1px solid #CBD5E1',
                                background: fallaChip === 'endoscopia' ? '#F0FDFA' : '#FFFFFF',
                                color: fallaChip === 'endoscopia' ? '#0F766E' : '#475569',
                                fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer',
                            }}
                        >
                            Video Endoscopías exentas ({chipCounts.endoscopia})
                        </button>

                        {activeSecondaryCount > 0 && (
                            <button
                                type="button"
                                onClick={() => {
                                    setRiesgo('todos');
                                    setObraSocial('todas');
                                    setEstadoGestion('todos');
                                    setFechaDesde('');
                                    setFechaHasta('');
                                    if (fallaChip === 'endoscopia') setFallaChip('todas');
                                }}
                                style={{
                                    height: '34px', padding: '0 10px', borderRadius: '8px',
                                    border: 'none', background: 'transparent', color: '#DC2626',
                                    fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer',
                                }}
                            >
                                Limpiar filtros
                            </button>
                        )}
                    </div>
                )}

                {/* ─── 3. CHIPS RÁPIDOS POR TIPO DE FALLA (1 CLIC) ─── */}
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' }}>
                        {[
                            { id: 'todas', label: soloConFallas ? 'Todas las fallas' : 'Todas las historias', count: soloConFallas ? chipCounts.conFallas : chipCounts.total, dot: '#003B73' },
                            { id: 'gaps', label: 'Sin Evolución (Gaps)', count: chipCounts.gaps, dot: '#DC2626' },
                            { id: 'duplicados', label: 'Copy-Paste', count: chipCounts.duplicados, dot: '#D97706' },
                            { id: 'fojas', label: 'Fojas Quirúrgicas', count: chipCounts.fojas, dot: '#2563EB' },
                            { id: 'alta_medica', label: 'Sin Alta Médica', count: chipCounts.alta_medica, dot: '#7E22CE' },
                        ].map((c) => {
                            const active = fallaChip === c.id;
                            return (
                                <button
                                    key={c.id}
                                    type="button"
                                    onClick={() => { setFallaChip(c.id); setPage(1); }}
                                    style={{
                                        padding: '5px 11px',
                                        borderRadius: '999px',
                                        border: active ? `1.5px solid ${c.dot}` : '1px solid #E2E8F0',
                                        background: active ? '#F8FAFC' : '#FFFFFF',
                                        color: active ? '#0F172A' : '#475569',
                                        fontSize: '0.74rem',
                                        fontWeight: active ? 800 : 600,
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '6px',
                                    }}
                                >
                                    <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: c.dot }} />
                                    <span>{c.label}</span>
                                    <span style={{
                                        fontSize: '0.7rem', fontWeight: 800,
                                        padding: '1px 6px', borderRadius: '999px',
                                        background: active ? c.dot : '#F1F5F9',
                                        color: active ? '#FFFFFF' : '#475569',
                                    }}>
                                        {c.count}
                                    </span>
                                </button>
                            );
                        })}
                    </div>

                    {/* Switch compacto: Solo con fallas vs Incluir OK */}
                    <label style={{
                        display: 'inline-flex', alignItems: 'center', gap: '6px',
                        fontSize: '0.74rem', fontWeight: 700, color: '#475569', cursor: 'pointer', userSelect: 'none',
                    }}>
                        <input
                            type="checkbox"
                            checked={!soloConFallas}
                            onChange={(e) => { setSoloConFallas(!e.target.checked); setPage(1); }}
                            style={{ accentColor: '#003B73', cursor: 'pointer' }}
                        />
                        Mostrar también historias OK
                    </label>
                </div>

                {/* ─── 4. LISTADO: AGRUPADO POR SECTOR O PRIORIDAD CRÍTICA ─── */}
                {loading ? (
                    <div style={{ padding: '44px 16px', textAlign: 'center', fontSize: '0.84rem', color: '#64748B', border: '1px solid #E2E8F0', borderRadius: '10px' }}>
                        Cargando auditoría de historias clínicas...
                    </div>
                ) : filteredRows.length === 0 ? (
                    <div style={{ padding: '44px 16px', textAlign: 'center', fontSize: '0.84rem', color: '#64748B', border: '1px solid #E2E8F0', borderRadius: '10px' }}>
                        No se encontraron historias clínicas con los filtros seleccionados.
                    </div>
                ) : viewMode === 'sector' ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        {groupedBySector.map(({ sectorId, meta, items, criticos }) => {
                            const Icon = meta.icon;
                            const isCollapsed = collapsedSectors.has(sectorId);
                            const visibleItems = items.slice(0, 60);
                            return (
                                <div
                                    key={sectorId}
                                    style={{
                                        border: isCollapsed ? '1px solid #BFDBFE' : '1px solid #0056A6',
                                        borderLeft: '4px solid #003B73',
                                        borderRadius: '11px',
                                        overflow: 'hidden',
                                        background: '#FFFFFF',
                                        boxShadow: isCollapsed
                                            ? '0 1px 4px rgba(0, 59, 115, 0.05)'
                                            : '0 4px 14px rgba(0, 59, 115, 0.10)',
                                        transition: 'all 0.15s ease',
                                    }}
                                >
                                    <button
                                        type="button"
                                        onClick={() => toggleSectorCollapse(sectorId)}
                                        style={{
                                            width: '100%',
                                            padding: '11px 16px',
                                            background: isCollapsed
                                                ? 'linear-gradient(90deg, #EFF6FF 0%, #F8FBFF 55%, #FFFFFF 100%)'
                                                : 'linear-gradient(90deg, #003B73 0%, #0056A6 100%)',
                                            border: 'none',
                                            borderBottom: isCollapsed ? 'none' : '1px solid #003B73',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            gap: '10px',
                                            cursor: 'pointer',
                                            transition: 'background 0.15s ease',
                                        }}
                                    >
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                            {isCollapsed
                                                ? <ChevronRight size={16} color="#0056A6" />
                                                : <ChevronDown size={16} color="#BAE6FD" />}
                                            <span style={{
                                                width: '28px', height: '28px', borderRadius: '8px',
                                                background: isCollapsed ? '#DBEAFE' : 'rgba(255,255,255,0.16)',
                                                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                                            }}>
                                                <Icon size={15} color={isCollapsed ? '#003B73' : '#7DD3FC'} />
                                            </span>
                                            <span style={{
                                                fontSize: '0.86rem', fontWeight: 800,
                                                color: isCollapsed ? '#003B73' : '#FFFFFF',
                                                letterSpacing: '-0.01em',
                                            }}>
                                                {meta.label}
                                            </span>
                                            <span style={{
                                                fontSize: '0.72rem', fontWeight: 700, padding: '2px 9px',
                                                borderRadius: '999px',
                                                background: isCollapsed ? '#DBEAFE' : 'rgba(255,255,255,0.18)',
                                                color: isCollapsed ? '#003B73' : '#FFFFFF',
                                            }}>
                                                {items.length} {items.length === 1 ? 'historia' : 'historias'}
                                            </span>
                                        </div>
                                        {criticos > 0 && (
                                            <span style={{
                                                fontSize: '0.71rem', fontWeight: 800, padding: '3px 10px',
                                                borderRadius: '999px',
                                                background: isCollapsed ? '#FEE2E2' : 'rgba(254, 226, 226, 0.95)',
                                                color: '#B91C1C',
                                                border: '1px solid #FECACA',
                                            }}>
                                                {criticos} {criticos === 1 ? 'crítico' : 'críticos'}
                                            </span>
                                        )}
                                    </button>

                                    {!isCollapsed && (
                                        <div>
                                            {visibleItems.map((r, idx) => renderAdmissionRow(r, idx === 0))}
                                            {items.length > 60 && (
                                                <div style={{
                                                    padding: '10px 16px', background: '#F8FAFC', borderTop: '1px solid #E2E8F0',
                                                    fontSize: '0.75rem', color: '#475569', textAlign: 'center',
                                                }}>
                                                    Mostrando las primeras 60 historias de {meta.label} ({items.length} totales). Usá el buscador o cambiá a <strong>Prioridad Crítica</strong> para paginar todas.
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                ) : (
                    <>
                        <div style={{ border: '1px solid #E2E8F0', borderRadius: '10px', overflow: 'hidden' }}>
                            {pagedRows.map((r, idx) => renderAdmissionRow(r, idx === 0))}
                        </div>

                        {filteredRows.length > pageSize && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.78rem', color: '#475569', paddingTop: '4px' }}>
                                <span>
                                    Mostrando {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, filteredRows.length)} de {filteredRows.length} historias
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
                    </>
                )}

                {/* ─── DRAWER LATERAL DE AUDITORÍA HC (MONITOR HOSPITALARIO SANATORIO ARGENTINO) ─── */}
                {(() => {
                    const activeAdmId = Array.from(expandedIds)[0] || null;
                    const activeRow = activeAdmId ? (allRows.find((x) => x.id_admision === activeAdmId) || null) : null;
                    const activeDet = activeRow ? detallesMap[activeRow.id_admision] : null;
                    const activeDraft = activeRow
                        ? (editDrafts[activeRow.id_admision] || {
                            estado_gestion: activeRow.estado_gestion || 'En Revisión',
                            observaciones_auditor: activeRow.observaciones_auditor || '',
                        })
                        : null;
                    return (
                        <AuditoriaHCDrawer
                            open={Boolean(activeRow)}
                            row={activeRow}
                            detalle={activeDet}
                            loadingDetalle={Boolean(activeRow && loadingDetalleIds.has(activeRow.id_admision))}
                            draft={activeDraft}
                            saving={Boolean(activeRow && savingId === activeRow.id_admision)}
                            onDraftChange={(nextDraft) => {
                                if (!activeRow) return;
                                setEditDrafts((prev) => ({ ...prev, [activeRow.id_admision]: nextDraft }));
                            }}
                            onSaveGestion={(r) => handleSaveGestion(r)}
                            onClose={() => setExpandedIds(new Set())}
                            addToast={addToast}
                        />
                    );
                })()}
            </div>
        </div>
    );
}
