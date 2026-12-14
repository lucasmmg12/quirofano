import { Fragment, useState, useEffect, useMemo, useCallback } from 'react';
import {
    BedDouble, Table2, LayoutGrid, RefreshCw, Download, Search, Phone,
    ShieldCheck, Receipt, Wallet, AlertTriangle, History, X, Clock, User, Crown, Sparkles,
    ChevronDown, ChevronRight
} from 'lucide-react';
import {
    fetchInternadoCamas,
    fetchCamaHistorial,
    fetchAdmisionFichaCompleta,
    saveInternadoGestion,
    triggerGuardiaSalusSync,
    getArgTodayISO,
    lookupGarantias,
    getHabitacionCategoria,
    formatCamaCodigo,
} from '../../services/guardiaOperativaService';
import { cambiarEstadoGarantia } from '../../services/garantiasService';
import { exportInternadoRealTimeExcel } from '../../utils/guardiaOperativaExcel';

const ESTADOS_COBRO_ALTA = ['Pendiente', 'Cobrado', 'Con Depósito Suficiente', 'Exento / Cubierto 100%', 'Derivado a Facturación'];

// Paleta diferenciada de azules y celestes claros pasteles para cada sector de internación
const SECTOR_PASTEL_PALETTE = [
    { bg: '#E0F2FE', bgOpen: '#CBEAFB', border: '#7DD3FC', accent: '#0284C7', text: '#0C4A6E' }, // 0: Celeste Cielo Pastel (Planta Baja)
    { bg: '#DBEAFE', bgOpen: '#C7DFFE', border: '#93C5FD', accent: '#2563EB', text: '#1E3A8A' }, // 1: Azul Aciano Pastel (Planta Alta)
    { bg: '#CFFAFE', bgOpen: '#B4F4FC', border: '#67E8F9', accent: '#0891B2', text: '#164E63' }, // 2: Celeste Agua / Aqua Pastel (Hosp de Día)
    { bg: '#E0E7FF', bgOpen: '#CDD8FE', border: '#A5B4FC', accent: '#4F46E5', text: '#312E81' }, // 3: Azul Bígaro / Periwinkle Pastel (Neonatología)
    { bg: '#E2F6F8', bgOpen: '#CCEBF0', border: '#7DD3DC', accent: '#0E7490', text: '#155E75' }, // 4: Celeste Glacial Pastel (Pediatría UTIP)
    { bg: '#DCE8F5', bgOpen: '#C9DCF0', border: '#8EB4DA', accent: '#1D4ED8', text: '#0F2E5A' }, // 5: Azul Acero Claro Pastel (Shock Room)
    { bg: '#EAF4FF', bgOpen: '#D6E9FF', border: '#93C2F7', accent: '#0369A1', text: '#0B3B66' }, // 6: Azul Polvo / Powder Blue (Tomografía)
    { bg: '#D3E3FA', bgOpen: '#BED5F7', border: '#7AA6EA', accent: '#003B73', text: '#002B55' }, // 7: Azul Cobalto Suave Pastel (UCI)
];

function getSectorPastelTheme(planta, idx = 0) {
    const p = String(planta || '').toUpperCase();
    if (p.includes('PLANTA BAJA')) return SECTOR_PASTEL_PALETTE[0];
    if (p.includes('PLANTA ALTA')) return SECTOR_PASTEL_PALETTE[1];
    if (p.includes('HOSP') && p.includes('DIA')) return SECTOR_PASTEL_PALETTE[2];
    if (p.includes('NEO')) return SECTOR_PASTEL_PALETTE[3];
    if (p.includes('PEDIATR') || p.includes('UTIP')) return SECTOR_PASTEL_PALETTE[4];
    if (p.includes('SHOCK')) return SECTOR_PASTEL_PALETTE[5];
    if (p.includes('TOMOGRAF')) return SECTOR_PASTEL_PALETTE[6];
    if (p.includes('UCI')) return SECTOR_PASTEL_PALETTE[7];
    return SECTOR_PASTEL_PALETTE[idx % SECTOR_PASTEL_PALETTE.length];
}

function formatARS(val) {
    const n = Number(val) || 0;
    return n.toLocaleString('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
}

function isCamaAuxiliar(bed) {
    const txt = `${bed?.nombre_habitacion || ''} ${bed?.nombre_cama || ''}`.toLowerCase();
    return txt.includes('auxiliar');
}

function formatDateTimeAR(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleString('es-AR', {
        timeZone: 'America/Argentina/Buenos_Aires',
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit',
    });
}

function getRoomVisualTheme(categoria, isOcc, isBlk, hasDebt) {
    if (categoria === 'SUITE') {
        if (isBlk) {
            return {
                cardBorder: '1.5px dashed #D97706',
                cardBg: 'linear-gradient(180deg, #FFFBEB 0%, #FEF3C7 100%)',
                cardShadow: '0 3px 10px rgba(180, 130, 25, 0.12)',
                headerBg: 'linear-gradient(135deg, #92400E 0%, #78350F 100%)',
                headerColor: '#FEF3C7',
                topRibbon: 'linear-gradient(90deg, #92400E 0%, #F59E0B 35%, #FDE68A 50%, #D97706 75%, #92400E 100%)',
                freeText: 'Suite Bloqueada',
                freeColor: '#92400E',
            };
        }
        if (isOcc) {
            return {
                cardBorder: hasDebt ? '1.5px solid #EF4444' : '1.5px solid #D97706',
                cardBg: 'linear-gradient(180deg, #FFFDF5 0%, #FFFFFF 55%, #FEFCE8 100%)',
                cardShadow: '0 6px 18px rgba(180, 130, 25, 0.15), inset 0 0 0 1px rgba(245, 158, 11, 0.18)',
                headerBg: 'linear-gradient(135deg, #0F172A 0%, #1E293B 52%, #78350F 100%)',
                headerColor: '#FEF3C7',
                topRibbon: 'linear-gradient(90deg, #92400E 0%, #F59E0B 30%, #FDE68A 50%, #D97706 75%, #92400E 100%)',
                freeText: '',
                freeColor: '#92400E',
            };
        }
        return {
            cardBorder: '1.5px solid #FCD34D',
            cardBg: 'linear-gradient(180deg, #FFFBEB 0%, #FFFFFF 100%)',
            cardShadow: '0 3px 12px rgba(217, 119, 6, 0.09)',
            headerBg: 'linear-gradient(135deg, #FEF3C7 0%, #FDE68A 100%)',
            headerColor: '#78350F',
            topRibbon: 'linear-gradient(90deg, #B45309 0%, #F59E0B 40%, #FDE68A 60%, #D97706 100%)',
            freeText: 'Suite Disponible',
            freeColor: '#92400E',
        };
    }

    if (categoria === 'INDIVIDUAL') {
        if (isBlk) {
            return {
                cardBorder: '1.5px dashed #F59E0B',
                cardBg: '#FFFBEB',
                cardShadow: 'none',
                headerBg: '#D97706',
                headerColor: '#FFFFFF',
                topRibbon: null,
                freeText: 'Individual Bloqueada',
                freeColor: '#B45309',
            };
        }
        if (isOcc) {
            return {
                cardBorder: hasDebt ? '1.5px solid #FCA5A5' : '1.5px solid #2DD4BF',
                cardBg: 'linear-gradient(180deg, #F0FDFA 0%, #FFFFFF 52%)',
                cardShadow: '0 3px 10px rgba(13, 148, 136, 0.10)',
                headerBg: 'linear-gradient(135deg, #115E59 0%, #0D9488 100%)',
                headerColor: '#FFFFFF',
                topRibbon: null,
                freeText: '',
                freeColor: '#0F766E',
            };
        }
        return {
            cardBorder: '1px solid #99F6E4',
            cardBg: '#F0FDFA',
            cardShadow: 'none',
            headerBg: '#CCFBF1',
            headerColor: '#115E59',
            topRibbon: null,
            freeText: 'Individual Disponible',
            freeColor: '#0F766E',
        };
    }

    // ESTANDAR (Compartida / UCI / UTIP / Shock Room)
    return {
        cardBorder: isOcc
            ? (hasDebt ? '1.5px solid #FCA5A5' : '1.5px solid #93C5FD')
            : isBlk ? '1.5px dashed #F59E0B' : '1px solid #E2E8F0',
        cardBg: isOcc ? '#FFFFFF' : isBlk ? '#FFFBEB' : '#F8FAFC',
        cardShadow: isOcc ? '0 1px 4px rgba(0,59,115,0.06)' : 'none',
        headerBg: isOcc ? '#003B73' : isBlk ? '#D97706' : '#E2E8F0',
        headerColor: isOcc || isBlk ? '#FFFFFF' : '#475569',
        topRibbon: null,
        freeText: isBlk ? 'Cama Bloqueada' : 'Cama Disponible',
        freeColor: '#94A3B8',
    };
}

export default function InternadoRealTimeTab({ garantiasIndex, onRefreshGarantias, currentUser, addToast }) {
    const [viewMode, setViewMode] = useState('mapa'); // 'mapa' | 'excel'
    const [camas, setCamas] = useState([]);
    const [gestionMap, setGestionMap] = useState(new Map());
    const [loading, setLoading] = useState(true);
    const [syncing, setSyncing] = useState(false);

    // Filtros
    const [plantaFiltro, setPlantaFiltro] = useState('TODAS');
    const [categoriaFiltro, setCategoriaFiltro] = useState('TODAS'); // 'TODAS' | 'SUITE' | 'INDIVIDUAL' | 'ESTANDAR'
    const [soloOcupadas, setSoloOcupadas] = useState(false);
    const [soloConSaldo, setSoloConSaldo] = useState(false);
    const [searchText, setSearchText] = useState('');

    // Sectores colapsados por defecto: solo se despliegan los que el operador toca
    const [expandedPlantas, setExpandedPlantas] = useState(() => new Set());

    const togglePlanta = useCallback((planta) => {
        setExpandedPlantas(prev => {
            const next = new Set(prev);
            if (next.has(planta)) next.delete(planta);
            else next.add(planta);
            return next;
        });
    }, []);

    // Modal 1: Ficha completa del paciente (clic en paciente)
    const [selectedPatientBed, setSelectedPatientBed] = useState(null);
    const [expandedFacturaKey, setExpandedFacturaKey] = useState(null);

    // Modal 2: Historial de la cama (clic en cama)
    const [selectedHistoryBed, setSelectedHistoryBed] = useState(null);
    const [histDesde, setHistDesde] = useState(() => getArgTodayISO(0));
    const [histHasta, setHistHasta] = useState(() => getArgTodayISO(0));
    const [bedHistoryRows, setBedHistoryRows] = useState([]);
    const [loadingHistory, setLoadingHistory] = useState(false);
    const [loadingHistoryFichaId, setLoadingHistoryFichaId] = useState(null);

    // Borradores inline Excel
    const [draftNotes, setDraftNotes] = useState({});
    const [draftMontos, setDraftMontos] = useState({});
    const [savingAdm, setSavingAdm] = useState(null);

    const operatorName = currentUser?.nombre || currentUser?.usuario || 'Operador';

    const loadCamas = useCallback(async (silent = false) => {
        if (!silent) setLoading(true);
        try {
            const { camas: cList, gestionMap: gMap } = await fetchInternadoCamas();
            setCamas(cList);
            setGestionMap(gMap);
        } catch (err) {
            console.error('[InternadoRealTimeTab] Error:', err);
            if (!silent) addToast?.('Error cargando internado: ' + err.message, 'error');
        } finally {
            if (!silent) setLoading(false);
        }
    }, [addToast]);

    // Carga inicial + refresco silencioso cada 60s
    useEffect(() => {
        loadCamas(false);
        const timer = setInterval(() => loadCamas(true), 60000);
        return () => clearInterval(timer);
    }, [loadCamas]);

    // Cargar historial de cama al abrir modal o cambiar fechas
    useEffect(() => {
        if (!selectedHistoryBed) return;
        let cancelled = false;
        (async () => {
            setLoadingHistory(true);
            try {
                const rows = await fetchCamaHistorial({
                    idCama: selectedHistoryBed.id_cama,
                    fechaDesde: histDesde,
                    fechaHasta: histHasta,
                });
                if (!cancelled) setBedHistoryRows(rows);
            } catch (err) {
                if (!cancelled) addToast?.('Error cargando historial de cama: ' + err.message, 'error');
            } finally {
                if (!cancelled) setLoadingHistory(false);
            }
        })();
        return () => { cancelled = true; };
    }, [selectedHistoryBed, histDesde, histHasta, addToast]);

    const handleSyncNow = async () => {
        setSyncing(true);
        try {
            const res = await triggerGuardiaSalusSync({ mode: 'all', requestedBy: operatorName });
            await loadCamas(true);
            const ocup = res?.internado?.ocupadas ?? res?.ocupadas ?? 0;
            const tot = res?.internado?.total_camas ?? res?.total_camas ?? 0;
            addToast?.(`Guardias Operativas actualizadas desde SALUS (${ocup}/${tot} camas ocupadas).`, 'success');
        } catch (err) {
            addToast?.('Error actualizando Guardias Operativas desde SALUS: ' + err.message, 'error');
        } finally {
            setSyncing(false);
        }
    };

    const getGarantiaForBed = useCallback((bed) => {
        if (!bed || bed.estado !== 'OCUPADA') return null;
        return lookupGarantias(garantiasIndex, {
            numeroAdmision: bed.numero_admision,
            dni: bed.dni,
            paciente: bed.paciente,
        })[0] || null;
    }, [garantiasIndex]);

    const handleQuickGarantiaChange = async (garId, nuevoEstado) => {
        try {
            await cambiarEstadoGarantia(garId, { garantia_estado: nuevoEstado }, operatorName, 'Actualizado desde Internado Tiempo Real');
            await onRefreshGarantias?.();
            addToast?.(`Garantía actualizada a "${nuevoEstado}" en el módulo de Garantías.`, 'success');
        } catch (err) {
            addToast?.('Error actualizando garantía: ' + err.message, 'error');
        }
    };

    const handleSaveGestion = async (bed, { estado, monto, nota }) => {
        if (!bed?.numero_admision) return;
        setSavingAdm(bed.numero_admision);
        try {
            await saveInternadoGestion({
                numeroAdmision: bed.numero_admision,
                estadoCobroAlta: estado,
                montoEstimadoAlta: monto,
                notaGuardia: nota,
                actualizadoPor: operatorName,
            });
            setGestionMap(prev => {
                const next = new Map(prev);
                next.set(bed.numero_admision, {
                    numero_admision: bed.numero_admision,
                    estado_cobro_alta: estado,
                    monto_estimado_alta: monto === '' || monto === null ? null : Number(monto),
                    nota_guardia: nota,
                    actualizado_por: operatorName,
                    updated_at: new Date().toISOString(),
                });
                return next;
            });
            addToast?.('Gestión de alta guardada.', 'success');
        } catch (err) {
            addToast?.('Error guardando gestión: ' + err.message, 'error');
        } finally {
            setSavingAdm(null);
        }
    };

    const plantas = useMemo(() => {
        const set = new Set(camas.map(c => c.nombre_planta));
        return Array.from(set);
    }, [camas]);

    const categoriaStats = useMemo(() => {
        const stats = {
            SUITE: { total: 0, ocupadas: 0 },
            INDIVIDUAL: { total: 0, ocupadas: 0 },
            ESTANDAR: { total: 0, ocupadas: 0 },
        };
        for (const c of camas) {
            if (isCamaAuxiliar(c)) continue;
            if (plantaFiltro !== 'TODAS' && c.nombre_planta !== plantaFiltro) continue;
            const cat = getHabitacionCategoria(c.nombre_habitacion, c.nombre_planta);
            stats[cat].total += 1;
            if (c.estado === 'OCUPADA') stats[cat].ocupadas += 1;
        }
        return stats;
    }, [camas, plantaFiltro]);

    const filteredCamas = useMemo(() => {
        const q = searchText.trim().toLowerCase();
        return camas.filter(c => {
            // No contar ni mostrar camas auxiliares libres (si está ocupada se muestra al paciente sin computar en el total de camas)
            if (isCamaAuxiliar(c) && c.estado !== 'OCUPADA') return false;
            if (plantaFiltro !== 'TODAS' && c.nombre_planta !== plantaFiltro) return false;
            const cat = getHabitacionCategoria(c.nombre_habitacion, c.nombre_planta);
            if (categoriaFiltro !== 'TODAS' && cat !== categoriaFiltro) return false;
            if (soloOcupadas && c.estado !== 'OCUPADA') return false;
            if (soloConSaldo && !(Number(c.total_deuda || 0) > 0 || Number(c.total_depositos_sin_imputar || 0) > 0 || c.es_osp_sin_coseguro)) return false;
            if (q) {
                const hay = [
                    c.nombre_planta, c.nombre_habitacion, c.nombre_cama, cat,
                    c.paciente, c.dni, c.nhc, c.obra_social, c.coseguro,
                    c.doctor, c.servicio, c.telefono1, c.telefono2, c.numero_admision,
                ].join(' ').toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [camas, plantaFiltro, categoriaFiltro, soloOcupadas, soloConSaldo, searchText]);

    const camasPorPlanta = useMemo(() => {
        const map = new Map();
        for (const c of filteredCamas) {
            if (!map.has(c.nombre_planta)) map.set(c.nombre_planta, []);
            map.get(c.nombre_planta).push(c);
        }
        return Array.from(map.entries());
    }, [filteredCamas]);

    const kpis = useMemo(() => {
        const camasComputables = filteredCamas.filter(c => !isCamaAuxiliar(c));
        const total = camasComputables.length;
        const ocupadasComputables = camasComputables.filter(c => c.estado === 'OCUPADA');
        const todasOcupadas = filteredCamas.filter(c => c.estado === 'OCUPADA');
        const deudaTotal = todasOcupadas.reduce((s, c) => s + (Number(c.total_deuda) || 0), 0);
        const depositosTotal = todasOcupadas.reduce((s, c) => s + (Number(c.total_depositos_sin_imputar) || 0), 0);
        const conGarantia = todasOcupadas.filter(c => Boolean(getGarantiaForBed(c))).length;
        const ospSinCos = todasOcupadas.filter(c => c.es_osp_sin_coseguro).length;
        return {
            total,
            ocupadas: ocupadasComputables.length,
            pct: total > 0 ? Math.round((ocupadasComputables.length / total) * 100) : 0,
            deudaTotal,
            depositosTotal,
            conGarantia,
            ospSinCos,
        };
    }, [filteredCamas, getGarantiaForBed]);

    const handleExport = async () => {
        try {
            await exportInternadoRealTimeExcel({
                camas: filteredCamas,
                gestionMap,
                garantiasIndex,
                plantaFiltro,
            });
            addToast?.(`Excel oficial de Internado descargado (${filteredCamas.length} camas).`, 'success');
        } catch (err) {
            addToast?.('Error exportando Excel: ' + err.message, 'error');
        }
    };

    const openBedHistory = (bed, e) => {
        e?.stopPropagation();
        setHistDesde(getArgTodayISO(0));
        setHistHasta(getArgTodayISO(0));
        setSelectedHistoryBed(bed);
    };

    const handleOpenHistoryAdmission = async (h) => {
        if (!h || h.es_bloqueo) return;
        setExpandedFacturaKey(null);
        // Si la admisión sigue actualmente en alguna cama en vivo, abrirla al instante
        const liveMatch = h.numero_admision
            ? camas.find(c => c.estado === 'OCUPADA' && String(c.numero_admision || '').trim() === String(h.numero_admision).trim())
            : null;
        if (liveMatch) {
            setSelectedPatientBed(liveMatch);
            return;
        }
        // Si ya fue dada de alta / histórica, traer ficha completa desde SALUS
        setLoadingHistoryFichaId(h.id_asignacion);
        try {
            const ficha = await fetchAdmisionFichaCompleta(h, selectedHistoryBed);
            setSelectedPatientBed(ficha);
        } catch (err) {
            addToast?.('No se pudo abrir la ficha de admisión: ' + err.message, 'error');
        } finally {
            setLoadingHistoryFichaId(null);
        }
    };

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Barra superior de control + switcher Mapa / Excel */}
            <div style={{
                background: '#FFFFFF', borderRadius: '10px', border: '1px solid #E2E8F0',
                padding: '14px 16px', boxShadow: '0 1px 2px rgba(15,23,42,0.04)',
                display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center', justifyContent: 'space-between'
            }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
                    {/* Selector Vista: Mapa vs Excel */}
                    <div style={{ display: 'inline-flex', background: '#F1F5F9', padding: '3px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                        <button
                            type="button"
                            onClick={() => setViewMode('mapa')}
                            style={{
                                display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px',
                                borderRadius: '6px', border: 'none', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 700,
                                background: viewMode === 'mapa' ? '#003B73' : 'transparent',
                                color: viewMode === 'mapa' ? '#FFFFFF' : '#475569',
                            }}
                        >
                            <LayoutGrid size={14} /> Mapa de Camas
                        </button>
                        <button
                            type="button"
                            onClick={() => setViewMode('excel')}
                            style={{
                                display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px',
                                borderRadius: '6px', border: 'none', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 700,
                                background: viewMode === 'excel' ? '#003B73' : 'transparent',
                                color: viewMode === 'excel' ? '#FFFFFF' : '#475569',
                            }}
                        >
                            <Table2 size={14} /> Vista Planilla (Excel)
                        </button>
                    </div>

                    <select
                        value={plantaFiltro}
                        onChange={(e) => setPlantaFiltro(e.target.value)}
                        style={{ padding: '6px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.82rem', fontWeight: 600, background: '#FFF' }}
                    >
                        <option value="TODAS">Todas las Plantas ({camas.length} camas)</option>
                        {plantas.map(p => <option key={p} value={p}>{p}</option>)}
                    </select>

                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', fontWeight: 600, color: '#334155', cursor: 'pointer' }}>
                        <input type="checkbox" checked={soloOcupadas} onChange={e => setSoloOcupadas(e.target.checked)} />
                        Solo ocupadas
                    </label>

                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', fontWeight: 600, color: '#334155', cursor: 'pointer' }}>
                        <input type="checkbox" checked={soloConSaldo} onChange={e => setSoloConSaldo(e.target.checked)} />
                        Solo con deuda / depósito / OSP s/cos
                    </label>

                    <div style={{ position: 'relative', width: '240px' }}>
                        <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#64748B' }} />
                        <input
                            type="text" value={searchText} onChange={e => setSearchText(e.target.value)}
                            placeholder="Hab, paciente, DNI, OS..."
                            style={{ width: '100%', padding: '6px 10px 6px 30px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.8rem' }}
                        />
                    </div>
                </div>

                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <button
                        type="button" onClick={handleSyncNow} disabled={syncing}
                        style={{
                            display: 'flex', alignItems: 'center', gap: '6px', padding: '7px 12px',
                            borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF',
                            color: '#0F172A', fontSize: '0.8rem', fontWeight: 700, cursor: syncing ? 'wait' : 'pointer'
                        }}
                    >
                        <RefreshCw size={14} className={syncing ? 'animate-spin' : ''} />
                        {syncing ? 'Actualizando...' : 'Actualizar SALUS'}
                    </button>
                    <button
                        type="button" onClick={handleExport}
                        style={{
                            display: 'flex', alignItems: 'center', gap: '6px', padding: '7px 14px',
                            borderRadius: '8px', border: 'none', background: '#003B73',
                            color: '#FFFFFF', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer'
                        }}
                    >
                        <Download size={14} /> Exportar Excel
                    </button>
                </div>
            </div>

            {/* KPIs */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
                <div style={{ background: '#FFF', borderRadius: '10px', border: '1px solid #E2E8F0', padding: '14px 16px' }}>
                    <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Ocupación en Vivo</div>
                    <div style={{ fontSize: '1.5rem', fontWeight: 800, color: '#003B73', marginTop: '4px' }}>
                        {kpis.ocupadas} / {kpis.total}
                        <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#0284C7', marginLeft: '8px' }}>({kpis.pct}%)</span>
                    </div>
                </div>
                <div style={{ background: kpis.deudaTotal > 0 ? '#FEF2F2' : '#FFF', borderRadius: '10px', border: kpis.deudaTotal > 0 ? '1px solid #FCA5A5' : '1px solid #E2E8F0', padding: '14px 16px' }}>
                    <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#991B1B', textTransform: 'uppercase' }}>Deuda Facturada Pendiente</div>
                    <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#DC2626', marginTop: '4px' }}>{formatARS(kpis.deudaTotal)}</div>
                </div>
                <div style={{ background: '#ECFDF5', borderRadius: '10px', border: '1px solid #A7F3D0', padding: '14px 16px' }}>
                    <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#065F46', textTransform: 'uppercase' }}>Depósitos Sin Imputar</div>
                    <div style={{ fontSize: '1.45rem', fontWeight: 800, color: '#059669', marginTop: '4px' }}>{formatARS(kpis.depositosTotal)}</div>
                </div>
                <div style={{ background: '#FFF', borderRadius: '10px', border: '1px solid #E2E8F0', padding: '14px 16px' }}>
                    <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>Pacientes con Garantía</div>
                    <div style={{ fontSize: '1.5rem', fontWeight: 800, color: '#0F172A', marginTop: '4px' }}>{kpis.conGarantia}</div>
                </div>
            </div>

            {/* Leyenda cromática y filtro rápido por tipo de habitación (Suite · Individual · Estándar) */}
            <div style={{
                background: '#FFFFFF', borderRadius: '10px', border: '1px solid #E2E8F0',
                padding: '9px 14px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px'
            }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.03em', marginRight: '4px' }}>
                        Tipo de Habitación:
                    </span>

                    <button
                        type="button"
                        onClick={() => setCategoriaFiltro('TODAS')}
                        style={{
                            padding: '5px 11px', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer',
                            border: categoriaFiltro === 'TODAS' ? '1.5px solid #0F172A' : '1px solid #CBD5E1',
                            background: categoriaFiltro === 'TODAS' ? '#0F172A' : '#F8FAFC',
                            color: categoriaFiltro === 'TODAS' ? '#FFFFFF' : '#475569',
                        }}
                    >
                        Todas ({categoriaStats.SUITE.total + categoriaStats.INDIVIDUAL.total + categoriaStats.ESTANDAR.total})
                    </button>

                    <button
                        type="button"
                        onClick={() => setCategoriaFiltro(prev => prev === 'SUITE' ? 'TODAS' : 'SUITE')}
                        title="Habitaciones Suite: 209, 210 y 216"
                        style={{
                            display: 'inline-flex', alignItems: 'center', gap: '6px',
                            padding: '5px 12px', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 800, cursor: 'pointer',
                            border: categoriaFiltro === 'SUITE' ? '1.5px solid #B45309' : '1px solid #F59E0B',
                            background: categoriaFiltro === 'SUITE'
                                ? 'linear-gradient(135deg, #0F172A 0%, #78350F 100%)'
                                : 'linear-gradient(135deg, #FFFBEB 0%, #FEF3C7 100%)',
                            color: categoriaFiltro === 'SUITE' ? '#FEF3C7' : '#78350F',
                            boxShadow: categoriaFiltro === 'SUITE' ? '0 2px 8px rgba(180, 83, 9, 0.25)' : 'none',
                        }}
                    >
                        <Crown size={13} style={{ color: '#D97706' }} />
                        Suite · 209, 210, 216 ({categoriaStats.SUITE.ocupadas}/{categoriaStats.SUITE.total} ocup.)
                    </button>

                    <button
                        type="button"
                        onClick={() => setCategoriaFiltro(prev => prev === 'INDIVIDUAL' ? 'TODAS' : 'INDIVIDUAL')}
                        title="Habitaciones Individuales: 120, 122, 124, 207, 208, 215, 217, 218, 219 y 220"
                        style={{
                            display: 'inline-flex', alignItems: 'center', gap: '6px',
                            padding: '5px 12px', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 800, cursor: 'pointer',
                            border: categoriaFiltro === 'INDIVIDUAL' ? '1.5px solid #0F766E' : '1px solid #5EEAD4',
                            background: categoriaFiltro === 'INDIVIDUAL'
                                ? 'linear-gradient(135deg, #115E59 0%, #0D9488 100%)'
                                : '#F0FDFA',
                            color: categoriaFiltro === 'INDIVIDUAL' ? '#FFFFFF' : '#0F766E',
                        }}
                    >
                        <User size={13} />
                        Individual ({categoriaStats.INDIVIDUAL.ocupadas}/{categoriaStats.INDIVIDUAL.total} ocup.)
                    </button>

                    <button
                        type="button"
                        onClick={() => setCategoriaFiltro(prev => prev === 'ESTANDAR' ? 'TODAS' : 'ESTANDAR')}
                        style={{
                            display: 'inline-flex', alignItems: 'center', gap: '6px',
                            padding: '5px 12px', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer',
                            border: categoriaFiltro === 'ESTANDAR' ? '1.5px solid #003B73' : '1px solid #BFDBFE',
                            background: categoriaFiltro === 'ESTANDAR' ? '#003B73' : '#EFF6FF',
                            color: categoriaFiltro === 'ESTANDAR' ? '#FFFFFF' : '#003B73',
                        }}
                    >
                        <BedDouble size={13} />
                        Compartida / Unidades ({categoriaStats.ESTANDAR.ocupadas}/{categoriaStats.ESTANDAR.total} ocup.)
                    </button>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    {categoriaFiltro !== 'TODAS' && (
                        <button
                            type="button"
                            onClick={() => setCategoriaFiltro('TODAS')}
                            style={{ border: 'none', background: 'transparent', color: '#64748B', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}
                        >
                            Limpiar filtro de categoría
                        </button>
                    )}
                    {viewMode === 'mapa' && camasPorPlanta.length > 0 && (
                        <button
                            type="button"
                            onClick={() => {
                                const allExpanded = camasPorPlanta.every(([p]) => expandedPlantas.has(p));
                                setExpandedPlantas(allExpanded ? new Set() : new Set(camasPorPlanta.map(([p]) => p)));
                            }}
                            style={{
                                border: '1px solid #CBD5E1', background: '#F8FAFC', color: '#334155',
                                padding: '4px 10px', borderRadius: '8px', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer'
                            }}
                        >
                            {camasPorPlanta.every(([p]) => expandedPlantas.has(p)) ? 'Colapsar sectores' : 'Desplegar todos'}
                        </button>
                    )}
                </div>
            </div>

            {loading ? (
                <div style={{ background: '#FFF', borderRadius: '10px', border: '1px solid #E2E8F0', padding: '40px', textAlign: 'center', color: '#64748B' }}>
                    Cargando mapa de internado en tiempo real...
                </div>
            ) : viewMode === 'mapa' ? (
                /* ═══════ VISTA 1: MAPA DE CAMAS INTERACTIVO (SECTORES COLAPSABLES) ═══════ */
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {camasPorPlanta.map(([planta, list], sectorIdx) => {
                        const listComputable = list.filter(x => !isCamaAuxiliar(x));
                        const ocupCount = listComputable.filter(x => x.estado === 'OCUPADA').length;
                        const freeCount = listComputable.length - ocupCount;
                        const isExpanded = expandedPlantas.has(planta);
                        const suiteBeds = listComputable.filter(x => getHabitacionCategoria(x.nombre_habitacion, x.nombre_planta) === 'SUITE');
                        const indivBeds = listComputable.filter(x => getHabitacionCategoria(x.nombre_habitacion, x.nombre_planta) === 'INDIVIDUAL');
                        const debtCount = list.filter(x => x.estado === 'OCUPADA' && Number(x.total_deuda || 0) > 0).length;
                        const sTheme = getSectorPastelTheme(planta, sectorIdx);

                        return (
                            <div
                                key={planta}
                                style={{
                                    background: '#FFFFFF',
                                    borderRadius: '10px',
                                    border: `1.5px solid ${sTheme.border}`,
                                    borderLeft: `5px solid ${sTheme.accent}`,
                                    overflow: 'hidden',
                                    boxShadow: isExpanded ? '0 3px 10px rgba(0,59,115,0.09)' : '0 1px 3px rgba(15,23,42,0.04)',
                                }}
                            >
                                <button
                                    type="button"
                                    onClick={() => togglePlanta(planta)}
                                    style={{
                                        width: '100%', border: 'none', cursor: 'pointer', textAlign: 'left',
                                        padding: '12px 16px',
                                        background: isExpanded ? sTheme.bgOpen : sTheme.bg,
                                        borderBottom: isExpanded ? `1px solid ${sTheme.border}` : 'none',
                                        display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap',
                                        transition: 'background 0.15s ease',
                                    }}
                                >
                                    <div style={{ fontWeight: 800, fontSize: '0.9rem', color: sTheme.text, display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                        {isExpanded ? <ChevronDown size={18} style={{ color: sTheme.accent }} /> : <ChevronRight size={18} style={{ color: sTheme.accent }} />}
                                        <BedDouble size={16} style={{ color: sTheme.accent }} />
                                        <span>{planta}</span>
                                        {suiteBeds.length > 0 && (
                                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', background: '#FEF3C7', color: '#92400E', border: '1px solid #F59E0B', padding: '2px 7px', borderRadius: '999px', fontSize: '0.67rem', fontWeight: 800 }}>
                                                <Crown size={10} /> {suiteBeds.filter(x => x.estado === 'OCUPADA').length}/{suiteBeds.length} Suite
                                            </span>
                                        )}
                                        {indivBeds.length > 0 && (
                                            <span style={{ background: '#CCFBF1', color: '#115E59', border: '1px solid #5EEAD4', padding: '2px 7px', borderRadius: '999px', fontSize: '0.67rem', fontWeight: 800 }}>
                                                {indivBeds.filter(x => x.estado === 'OCUPADA').length}/{indivBeds.length} Indiv.
                                            </span>
                                        )}
                                        {debtCount > 0 && (
                                            <span style={{ background: '#FEF2F2', color: '#DC2626', border: '1px solid #FCA5A5', padding: '2px 7px', borderRadius: '999px', fontSize: '0.67rem', fontWeight: 800 }}>
                                                {debtCount} c/deuda
                                            </span>
                                        )}
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                        <span style={{ fontSize: '0.77rem', fontWeight: 700, color: '#334155', background: 'rgba(255,255,255,0.92)', padding: '3px 10px', borderRadius: '999px', border: `1px solid ${sTheme.border}` }}>
                                            <strong style={{ color: sTheme.text }}>{ocupCount}</strong> ocupadas · <strong style={{ color: '#059669' }}>{freeCount}</strong> libres
                                        </span>
                                        <span style={{ fontSize: '0.72rem', fontWeight: 800, color: sTheme.accent }}>
                                            {isExpanded ? 'Ocultar' : 'Ver camas'}
                                        </span>
                                    </div>
                                </button>
                                {isExpanded && (
                                <div style={{
                                    padding: '14px', display: 'grid',
                                    gridTemplateColumns: 'repeat(auto-fill, minmax(235px, 1fr))', gap: '12px'
                                }}>
                                    {list.map(bed => {
                                        const isOcc = bed.estado === 'OCUPADA';
                                        const isBlk = bed.estado === 'BLOQUEADA';
                                        const gar = getGarantiaForBed(bed);
                                        const hasDebt = Number(bed.total_deuda || 0) > 0;
                                        const hasDep = Number(bed.total_depositos_sin_imputar || 0) > 0;
                                        const categoria = getHabitacionCategoria(bed.nombre_habitacion, bed.nombre_planta);
                                        const isSuite = categoria === 'SUITE';
                                        const isIndiv = categoria === 'INDIVIDUAL';
                                        const camaCod = formatCamaCodigo(bed.nombre_cama);
                                        const theme = getRoomVisualTheme(categoria, isOcc, isBlk, hasDebt);

                                        return (
                                            <div
                                                key={bed.id_cama}
                                                style={{
                                                    borderRadius: '10px',
                                                    border: theme.cardBorder,
                                                    background: theme.cardBg,
                                                    overflow: 'hidden',
                                                    boxShadow: theme.cardShadow,
                                                    display: 'flex', flexDirection: 'column',
                                                    position: 'relative',
                                                }}
                                            >
                                                {theme.topRibbon && (
                                                    <div style={{ height: '3px', width: '100%', background: theme.topRibbon }} />
                                                )}

                                                {/* Cabecera de la CAMA -> Clic abre Historial de la Cama */}
                                                <button
                                                    type="button"
                                                    onClick={(e) => openBedHistory(bed, e)}
                                                    title="Clic para ver historial de ocupación de esta cama"
                                                    style={{
                                                        width: '100%', border: 'none', cursor: 'pointer',
                                                        padding: isSuite ? '8px 10px' : '7px 10px',
                                                        background: theme.headerBg,
                                                        color: theme.headerColor,
                                                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                                                        fontSize: '0.76rem', fontWeight: 800, gap: '6px',
                                                    }}
                                                >
                                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                                                        <span>Hab. {bed.nombre_habitacion}{camaCod ? ` · ${camaCod}` : ''}</span>
                                                        {isSuite && (
                                                            <span style={{
                                                                display: 'inline-flex', alignItems: 'center', gap: '3px',
                                                                padding: '1.5px 6px', borderRadius: '999px',
                                                                fontSize: '0.62rem', fontWeight: 900, letterSpacing: '0.05em',
                                                                background: isOcc || isBlk
                                                                    ? 'linear-gradient(135deg, #FEF3C7 0%, #FDE68A 100%)'
                                                                    : '#78350F',
                                                                color: isOcc || isBlk ? '#78350F' : '#FEF3C7',
                                                                border: isOcc || isBlk ? '1px solid #F59E0B' : '1px solid #92400E',
                                                                boxShadow: '0 1px 2px rgba(0,0,0,0.18)',
                                                            }}>
                                                                <Crown size={10} /> SUITE
                                                            </span>
                                                        )}
                                                        {isIndiv && (
                                                            <span style={{
                                                                display: 'inline-flex', alignItems: 'center', gap: '3px',
                                                                padding: '1.5px 6px', borderRadius: '999px',
                                                                fontSize: '0.61rem', fontWeight: 800, letterSpacing: '0.03em',
                                                                background: isOcc ? 'rgba(204, 251, 241, 0.95)' : '#0F766E',
                                                                color: isOcc ? '#115E59' : '#FFFFFF',
                                                                border: isOcc ? '1px solid #5EEAD4' : 'none',
                                                            }}>
                                                                <User size={9} /> INDIV.
                                                            </span>
                                                        )}
                                                    </span>
                                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.67rem', opacity: 0.92, flexShrink: 0 }}>
                                                        <History size={12} /> Historial
                                                    </span>
                                                </button>

                                                {/* Cuerpo del PACIENTE -> Clic abre Ficha Completa del Paciente */}
                                                {isOcc ? (
                                                    <div
                                                        onClick={() => setSelectedPatientBed(bed)}
                                                        style={{ padding: '10px', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}
                                                    >
                                                        <div style={{ fontWeight: 800, fontSize: '0.82rem', color: isSuite ? '#1E293B' : '#0F172A', lineHeight: 1.25 }}>
                                                            {bed.paciente}
                                                        </div>
                                                        <div style={{ fontSize: '0.72rem', color: '#475569' }}>
                                                            DNI {bed.dni || '—'} · {bed.obra_social || 'Particular'}
                                                        </div>
                                                        {(bed.telefono1 || bed.telefono2) && (
                                                            <div style={{ fontSize: '0.7rem', color: '#64748B', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                                <Phone size={11} /> {bed.telefono1 || bed.telefono2}
                                                            </div>
                                                        )}
                                                        {(bed.fecha_ingreso || bed.numero_admision) && (
                                                            <div style={{
                                                                fontSize: '0.69rem',
                                                                color: '#0369A1',
                                                                fontWeight: 600,
                                                                display: 'flex',
                                                                alignItems: 'center',
                                                                gap: '4px',
                                                                flexWrap: 'wrap',
                                                            }}>
                                                                <Clock size={11} style={{ flexShrink: 0 }} />
                                                                <span>
                                                                    Internación: {bed.fecha_ingreso ? formatDateTimeAR(bed.fecha_ingreso) : '—'}
                                                                    {bed.numero_admision ? ` · Adm. ${bed.numero_admision}` : ''}
                                                                </span>
                                                            </div>
                                                        )}

                                                        {/* Badges financieros y garantía */}
                                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: 'auto', paddingTop: '4px' }}>
                                                            {hasDebt && (
                                                                <span style={{ background: '#FEF2F2', color: '#DC2626', border: '1px solid #FCA5A5', padding: '2px 6px', borderRadius: '5px', fontSize: '0.68rem', fontWeight: 800 }}>
                                                                    Deuda: {formatARS(bed.total_deuda)}
                                                                </span>
                                                            )}
                                                            {hasDep && (
                                                                <span style={{ background: '#ECFDF5', color: '#059669', border: '1px solid #A7F3D0', padding: '2px 6px', borderRadius: '5px', fontSize: '0.68rem', fontWeight: 800 }}>
                                                                    Depósito: {formatARS(bed.total_depositos_sin_imputar)}
                                                                </span>
                                                            )}
                                                            {bed.cantidad_facturas > 0 && !hasDebt && (
                                                                <span style={{ background: '#EFF6FF', color: '#1D4ED8', padding: '2px 6px', borderRadius: '5px', fontSize: '0.68rem', fontWeight: 700 }}>
                                                                    {bed.cantidad_facturas} fact.
                                                                </span>
                                                            )}
                                                            {gar && (
                                                                <span style={{ background: '#F0FDF4', color: '#15803D', border: '1px solid #BBF7D0', padding: '2px 6px', borderRadius: '5px', fontSize: '0.68rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                                                    <ShieldCheck size={10} /> {gar.garantia_estado}
                                                                </span>
                                                            )}
                                                            {bed.es_osp_sin_coseguro && (
                                                                <span style={{ background: '#DC2626', color: '#FFF', padding: '2px 6px', borderRadius: '5px', fontSize: '0.66rem', fontWeight: 800 }}>
                                                                    OSP s/Coseguro
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <div style={{
                                                        padding: '16px 10px', textAlign: 'center', fontSize: '0.76rem',
                                                        color: theme.freeColor, fontWeight: isSuite || isIndiv ? 700 : 600,
                                                        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px', flex: 1,
                                                    }}>
                                                        {isSuite && <Sparkles size={13} style={{ color: '#D97706' }} />}
                                                        {theme.freeText}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            ) : (
                /* ═══════ VISTA 2: PLANILLA TIPO EXCEL INTERACTIVA ═══════ */
                <div style={{ background: '#FFFFFF', borderRadius: '10px', border: '1px solid #E2E8F0', overflow: 'hidden' }}>
                    <div style={{ overflowX: 'auto', maxHeight: '65vh' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
                            <thead style={{ position: 'sticky', top: 0, zIndex: 5, background: '#003B73', color: '#FFFFFF' }}>
                                <tr>
                                    <th style={{ padding: '9px 8px', textAlign: 'left' }}>Hab / Cama</th>
                                    <th style={{ padding: '9px 8px', textAlign: 'left' }}>Paciente · Admisión</th>
                                    <th style={{ padding: '9px 8px', textAlign: 'left' }}>Tel 1 y Tel 2</th>
                                    <th style={{ padding: '9px 8px', textAlign: 'left' }}>Obra Social / Cos.</th>
                                    <th style={{ padding: '9px 8px', textAlign: 'left' }}>Garantía</th>
                                    <th style={{ padding: '9px 8px', textAlign: 'right' }}>Facturado</th>
                                    <th style={{ padding: '9px 8px', textAlign: 'right' }}>Cobrado</th>
                                    <th style={{ padding: '9px 8px', textAlign: 'right' }}>Deuda</th>
                                    <th style={{ padding: '9px 8px', textAlign: 'right' }}>Depósito Disp.</th>
                                    <th style={{ padding: '9px 8px', textAlign: 'left' }}>Estado Alta (Excel)</th>
                                    <th style={{ padding: '9px 8px', textAlign: 'left' }}>Nota Guardia</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredCamas.map(bed => {
                                    const isOcc = bed.estado === 'OCUPADA';
                                    const gar = getGarantiaForBed(bed);
                                    const gest = bed.numero_admision ? gestionMap.get(bed.numero_admision) : null;
                                    const estadoVal = gest?.estado_cobro_alta || 'Pendiente';
                                    const notaVal = draftNotes[bed.numero_admision] ?? gest?.nota_guardia ?? '';
                                    const montoVal = draftMontos[bed.numero_admision] ?? (gest?.monto_estimado_alta ?? '');
                                    const hasDebt = Number(bed.total_deuda || 0) > 0;
                                    const categoria = getHabitacionCategoria(bed.nombre_habitacion, bed.nombre_planta);
                                    const isSuite = categoria === 'SUITE';
                                    const isIndiv = categoria === 'INDIVIDUAL';
                                    const camaCod = formatCamaCodigo(bed.nombre_cama);

                                    return (
                                        <tr
                                            key={bed.id_cama}
                                            style={{
                                                borderBottom: '1px solid #E2E8F0',
                                                borderLeft: isSuite ? '4px solid #D97706' : isIndiv ? '4px solid #0D9488' : '4px solid transparent',
                                                background: hasDebt
                                                    ? '#FEF2F2'
                                                    : isSuite
                                                        ? '#FFFDF5'
                                                        : isIndiv && isOcc
                                                            ? '#F0FDFA'
                                                            : isOcc ? '#FFFFFF' : '#F8FAFC',
                                            }}
                                        >
                                            <td style={{ padding: '7px 8px', whiteSpace: 'nowrap' }}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                                                    <button
                                                        type="button"
                                                        onClick={(e) => openBedHistory(bed, e)}
                                                        style={{
                                                            border: isSuite ? '1px solid #F59E0B' : isIndiv ? '1px solid #5EEAD4' : 'none',
                                                            background: isSuite
                                                                ? 'linear-gradient(135deg, #0F172A 0%, #78350F 100%)'
                                                                : isIndiv
                                                                    ? '#CCFBF1'
                                                                    : '#EFF6FF',
                                                            color: isSuite ? '#FEF3C7' : isIndiv ? '#115E59' : '#003B73',
                                                            padding: '3px 7px', borderRadius: '6px', fontWeight: 800, fontSize: '0.74rem', cursor: 'pointer',
                                                        }}
                                                    >
                                                        {bed.nombre_habitacion}{camaCod ? ` · ${camaCod}` : ''}
                                                    </button>
                                                    {isSuite && (
                                                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', background: '#FEF3C7', color: '#92400E', border: '1px solid #F59E0B', padding: '1px 5px', borderRadius: '999px', fontSize: '0.62rem', fontWeight: 900 }}>
                                                            <Crown size={9} /> SUITE
                                                        </span>
                                                    )}
                                                    {isIndiv && (
                                                        <span style={{ background: '#F0FDFA', color: '#0F766E', border: '1px solid #99F6E4', padding: '1px 5px', borderRadius: '999px', fontSize: '0.62rem', fontWeight: 800 }}>
                                                            INDIV.
                                                        </span>
                                                    )}
                                                </div>
                                                <div style={{ fontSize: '0.67rem', color: '#64748B', marginTop: '2px' }}>{bed.nombre_planta}</div>
                                            </td>
                                            <td style={{ padding: '7px 8px', cursor: isOcc ? 'pointer' : 'default' }} onClick={() => isOcc && setSelectedPatientBed(bed)}>
                                                {isOcc ? (
                                                    <>
                                                        <div style={{ fontWeight: 700, color: '#0F172A' }}>{bed.paciente}</div>
                                                        <div style={{ fontSize: '0.7rem', color: '#64748B' }}>DNI {bed.dni || '—'} · Adm {bed.numero_admision || '—'}</div>
                                                        {bed.fecha_ingreso && (
                                                            <div style={{ fontSize: '0.68rem', color: '#0369A1', fontWeight: 600, marginTop: '1px' }}>
                                                                Int.: {formatDateTimeAR(bed.fecha_ingreso)}
                                                            </div>
                                                        )}
                                                    </>
                                                ) : (
                                                    <span style={{ color: '#94A3B8', fontStyle: 'italic' }}>{bed.estado}</span>
                                                )}
                                            </td>
                                            <td style={{ padding: '7px 8px', fontSize: '0.72rem' }}>
                                                {isOcc ? (
                                                    <>
                                                        <div>T1: {bed.telefono1 || '—'}</div>
                                                        <div>T2: {bed.telefono2 || '—'}</div>
                                                    </>
                                                ) : '—'}
                                            </td>
                                            <td style={{ padding: '7px 8px', fontSize: '0.74rem' }}>
                                                {isOcc ? (
                                                    <>
                                                        <div style={{ fontWeight: 600 }}>{bed.obra_social || 'Particular'}</div>
                                                        <div style={{ fontSize: '0.7rem', color: bed.es_osp_sin_coseguro ? '#DC2626' : '#059669', fontWeight: 700 }}>
                                                            {bed.coseguro || (bed.es_osp_sin_coseguro ? 'SIN COSEGURO' : '')}
                                                        </div>
                                                    </>
                                                ) : '—'}
                                            </td>
                                            <td style={{ padding: '7px 8px', fontSize: '0.72rem' }}>
                                                {gar ? (
                                                    <span style={{ background: '#ECFDF5', color: '#065F46', padding: '2px 6px', borderRadius: '5px', fontWeight: 700 }}>
                                                        {gar.garantia_estado}
                                                    </span>
                                                ) : (isOcc ? <span style={{ color: '#94A3B8' }}>Sin garantía</span> : '—')}
                                            </td>
                                            <td style={{ padding: '7px 8px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                                                {isOcc ? formatARS(bed.total_facturado) : '—'}
                                            </td>
                                            <td style={{ padding: '7px 8px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                                                {isOcc ? formatARS(bed.total_cobrado) : '—'}
                                            </td>
                                            <td style={{ padding: '7px 8px', textAlign: 'right', fontWeight: hasDebt ? 800 : 500, color: hasDebt ? '#DC2626' : '#334155', fontVariantNumeric: 'tabular-nums' }}>
                                                {isOcc ? formatARS(bed.total_deuda) : '—'}
                                            </td>
                                            <td style={{ padding: '7px 8px', textAlign: 'right', fontWeight: Number(bed.total_depositos_sin_imputar || 0) > 0 ? 800 : 500, color: Number(bed.total_depositos_sin_imputar || 0) > 0 ? '#059669' : '#334155', fontVariantNumeric: 'tabular-nums' }}>
                                                {isOcc ? formatARS(bed.total_depositos_sin_imputar) : '—'}
                                            </td>
                                            <td style={{ padding: '7px 8px' }}>
                                                {isOcc && bed.numero_admision ? (
                                                    <select
                                                        value={estadoVal}
                                                        disabled={savingAdm === bed.numero_admision}
                                                        onChange={(e) => handleSaveGestion(bed, { estado: e.target.value, monto: montoVal, nota: notaVal })}
                                                        style={{ padding: '4px 6px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '0.73rem', fontWeight: 700 }}
                                                    >
                                                        {ESTADOS_COBRO_ALTA.map(st => <option key={st} value={st}>{st}</option>)}
                                                    </select>
                                                ) : '—'}
                                            </td>
                                            <td style={{ padding: '7px 8px', minWidth: '170px' }}>
                                                {isOcc && bed.numero_admision ? (
                                                    <input
                                                        type="text"
                                                        value={notaVal}
                                                        onChange={(e) => setDraftNotes(prev => ({ ...prev, [bed.numero_admision]: e.target.value }))}
                                                        onBlur={() => {
                                                            if (notaVal !== (gest?.nota_guardia ?? '')) {
                                                                handleSaveGestion(bed, { estado: estadoVal, monto: montoVal, nota: notaVal });
                                                            }
                                                        }}
                                                        placeholder="Nota al alta..."
                                                        style={{ width: '100%', padding: '4px 6px', borderRadius: '6px', border: '1px solid #E2E8F0', fontSize: '0.73rem' }}
                                                    />
                                                ) : '—'}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* ═══════ MODAL 1: FICHA COMPLETA DEL PACIENTE (CLIC EN PACIENTE) ═══════ */}
            {selectedPatientBed && (
                <div onClick={() => setSelectedPatientBed(null)} style={{
                    position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.52)', zIndex: 1020,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px'
                }}>
                    <div onClick={e => e.stopPropagation()} style={{
                        background: '#FFFFFF', borderRadius: '12px', width: '100%', maxWidth: '780px', maxHeight: '88vh',
                        display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 24px 50px rgba(15,23,42,0.25)'
                    }}>
                        {(() => {
                            const mCat = getHabitacionCategoria(selectedPatientBed.nombre_habitacion, selectedPatientBed.nombre_planta);
                            const mHeaderBg = mCat === 'SUITE'
                                ? 'linear-gradient(135deg, #0F172A 0%, #1E293B 55%, #78350F 100%)'
                                : mCat === 'INDIVIDUAL'
                                    ? 'linear-gradient(135deg, #115E59 0%, #0D9488 100%)'
                                    : '#003B73';
                            const mCama = formatCamaCodigo(selectedPatientBed.nombre_cama);
                            return (
                                <div style={{ background: mHeaderBg, color: '#FFF', padding: '14px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <div>
                                        <div style={{ fontSize: '1.02rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                            <span>{selectedPatientBed.paciente}</span>
                                            {mCat === 'SUITE' && (
                                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: 'linear-gradient(135deg, #FEF3C7 0%, #FDE68A 100%)', color: '#78350F', border: '1px solid #F59E0B', padding: '2px 8px', borderRadius: '999px', fontSize: '0.68rem', fontWeight: 900 }}>
                                                    <Crown size={11} /> HABITACIÓN SUITE
                                                </span>
                                            )}
                                            {mCat === 'INDIVIDUAL' && (
                                                <span style={{ background: '#CCFBF1', color: '#115E59', padding: '2px 8px', borderRadius: '999px', fontSize: '0.68rem', fontWeight: 800 }}>
                                                    HABITACIÓN INDIVIDUAL
                                                </span>
                                            )}
                                        </div>
                                        <div style={{ fontSize: '0.78rem', opacity: 0.9, marginTop: '2px' }}>
                                            {selectedPatientBed.nombre_planta} · Hab. {selectedPatientBed.nombre_habitacion}{mCama ? ` Cama ${mCama}` : ''} · Admisión {selectedPatientBed.numero_admision}
                                        </div>
                                    </div>
                                    <button type="button" onClick={() => setSelectedPatientBed(null)} style={{ border: 'none', background: 'transparent', color: '#FFF', cursor: 'pointer' }}>
                                        <X size={20} />
                                    </button>
                                </div>
                            );
                        })()}

                        <div style={{ padding: '18px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px', fontSize: '0.83rem' }}>
                            {/* Datos Personales, Teléfonos 1 y 2 y Garantía */}
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px', background: '#F8FAFC', padding: '12px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                <div><strong>DNI / NHC:</strong> {selectedPatientBed.dni || '—'} / {selectedPatientBed.nhc || '—'}</div>
                                <div><strong>Teléfono 1:</strong> {selectedPatientBed.telefono1 || 'No cargado'}</div>
                                <div><strong>Teléfono 2:</strong> {selectedPatientBed.telefono2 || 'No cargado'}</div>
                                <div><strong>Obra Social:</strong> {selectedPatientBed.obra_social || 'Particular'}</div>
                                <div><strong>Coseguro:</strong> {selectedPatientBed.coseguro || (selectedPatientBed.es_osp_sin_coseguro ? '⚠️ SIN COSEGURO' : '—')}</div>
                                <div><strong>Ingreso:</strong> {formatDateTimeAR(selectedPatientBed.fecha_ingreso)}</div>
                                {selectedPatientBed.fecha_alta && (
                                    <div><strong>Alta:</strong> {formatDateTimeAR(selectedPatientBed.fecha_alta)}</div>
                                )}
                                <div><strong>Servicio / Médico:</strong> {selectedPatientBed.servicio || '—'} · {selectedPatientBed.doctor || '—'}</div>
                                {selectedPatientBed.especialidad && (
                                    <div><strong>Especialidad:</strong> {selectedPatientBed.especialidad}</div>
                                )}
                                {selectedPatientBed.proceso && (
                                    <div><strong>Proceso / Diagnóstico:</strong> {selectedPatientBed.proceso}</div>
                                )}
                                <div>
                                    <strong>Garantía:</strong>{' '}
                                    {(() => {
                                        const g = getGarantiaForBed(selectedPatientBed);
                                        if (!g) return 'Sin garantía';
                                        return (
                                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                                <select
                                                    value={g.garantia_estado || 'Pendiente'}
                                                    onChange={(e) => handleQuickGarantiaChange(g.id, e.target.value)}
                                                    style={{ padding: '2px 6px', borderRadius: '6px', border: '1px solid #10B981', background: '#ECFDF5', color: '#065F46', fontWeight: 700, fontSize: '0.76rem' }}
                                                >
                                                    {['Pendiente', 'Activa', 'Archivada', 'Separada para Deuda', 'Gestión Judicial', 'Entregado a Paciente', 'Destruida'].map(st => (
                                                        <option key={st} value={st}>{st}</option>
                                                    ))}
                                                </select>
                                                {g.garantia_ubicacion && <span style={{ color: '#475569', fontSize: '0.75rem' }}>({g.garantia_ubicacion})</span>}
                                            </span>
                                        );
                                    })()}
                                </div>
                            </div>

                            {/* Resumen Financiero al Alta */}
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px' }}>
                                <div style={{ background: '#F8FAFC', padding: '10px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                    <div style={{ fontSize: '0.7rem', color: '#64748B', fontWeight: 700 }}>FACTURADO</div>
                                    <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#0F172A' }}>{formatARS(selectedPatientBed.total_facturado)}</div>
                                </div>
                                <div style={{ background: '#F8FAFC', padding: '10px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                    <div style={{ fontSize: '0.7rem', color: '#64748B', fontWeight: 700 }}>COBRADO</div>
                                    <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#0369A1' }}>{formatARS(selectedPatientBed.total_cobrado)}</div>
                                </div>
                                <div style={{ background: '#FEF2F2', padding: '10px', borderRadius: '8px', border: '1px solid #FCA5A5' }}>
                                    <div style={{ fontSize: '0.7rem', color: '#991B1B', fontWeight: 700 }}>DEUDA PENDIENTE</div>
                                    <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#DC2626' }}>{formatARS(selectedPatientBed.total_deuda)}</div>
                                </div>
                                <div style={{ background: '#ECFDF5', padding: '10px', borderRadius: '8px', border: '1px solid #A7F3D0' }}>
                                    <div style={{ fontSize: '0.7rem', color: '#065F46', fontWeight: 700 }}>DEPÓSITO A FAVOR</div>
                                    <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#059669' }}>{formatARS(selectedPatientBed.total_depositos_sin_imputar)}</div>
                                </div>
                            </div>

                            {/* Facturas Relacionadas */}
                            <div>
                                <div style={{ fontWeight: 800, color: '#003B73', marginBottom: '6px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                        <Receipt size={15} /> Facturas Relacionadas ({(selectedPatientBed.facturas_json || []).length})
                                    </span>
                                    {(selectedPatientBed.facturas_json || []).length > 0 && (
                                        <span style={{ fontSize: '0.7rem', fontWeight: 600, color: '#64748B' }}>
                                            Tocá una factura para ver sus conceptos
                                        </span>
                                    )}
                                </div>
                                {(selectedPatientBed.facturas_json || []).length === 0 ? (
                                    <div style={{ color: '#64748B', fontSize: '0.8rem' }}>Sin facturas emitidas en los últimos 60 días.</div>
                                ) : (
                                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.77rem', border: '1px solid #E2E8F0' }}>
                                        <thead style={{ background: '#F1F5F9' }}>
                                            <tr>
                                                <th style={{ padding: '6px 8px', textAlign: 'left' }}>Fecha</th>
                                                <th style={{ padding: '6px 8px', textAlign: 'left' }}>N° Factura</th>
                                                <th style={{ padding: '6px 8px', textAlign: 'left' }}>Forma Pago</th>
                                                <th style={{ padding: '6px 8px', textAlign: 'right' }}>Total</th>
                                                <th style={{ padding: '6px 8px', textAlign: 'right' }}>Cobrado</th>
                                                <th style={{ padding: '6px 8px', textAlign: 'right' }}>Deuda</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {selectedPatientBed.facturas_json.map((f, i) => {
                                                const fKey = `${f.id_factura || f.numero_factura || i}`;
                                                const isExpanded = expandedFacturaKey === fKey;
                                                const conceptos = Array.isArray(f.conceptos) ? f.conceptos : [];
                                                return (
                                                    <Fragment key={fKey}>
                                                        <tr
                                                            onClick={() => setExpandedFacturaKey(prev => prev === fKey ? null : fKey)}
                                                            title="Clic para ver los conceptos facturados"
                                                            style={{
                                                                borderTop: '1px solid #E2E8F0',
                                                                cursor: 'pointer',
                                                                background: isExpanded ? '#EFF6FF' : '#FFFFFF',
                                                            }}
                                                        >
                                                            <td style={{ padding: '7px 8px', whiteSpace: 'nowrap' }}>{f.fecha}</td>
                                                            <td style={{ padding: '7px 8px', fontWeight: 700, color: '#003B73' }}>
                                                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                                                                    {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                                                                    <span>{String(f.numero_factura || '').replace(/\s*TOTAL FACTURA\s*->\s*$/i, '').trim()}</span>
                                                                    {conceptos.length > 0 && (
                                                                        <span style={{
                                                                            fontSize: '0.65rem', fontWeight: 700,
                                                                            background: '#DBEAFE', color: '#1D4ED8',
                                                                            padding: '1px 6px', borderRadius: '999px',
                                                                        }}>
                                                                            {conceptos.length} ítem{conceptos.length !== 1 ? 's' : ''}
                                                                        </span>
                                                                    )}
                                                                </span>
                                                            </td>
                                                            <td style={{ padding: '7px 8px' }}>{f.forma_pago || f.tipo_cliente || '—'}</td>
                                                            <td style={{ padding: '7px 8px', textAlign: 'right' }}>{formatARS(f.total)}</td>
                                                            <td style={{ padding: '7px 8px', textAlign: 'right' }}>{formatARS(f.cobrado)}</td>
                                                            <td style={{ padding: '7px 8px', textAlign: 'right', fontWeight: 700, color: f.deuda > 0 ? '#DC2626' : '#059669' }}>{formatARS(f.deuda)}</td>
                                                        </tr>
                                                        {isExpanded && (
                                                            <tr style={{ background: '#F8FAFC', borderTop: '1px dashed #BFDBFE' }}>
                                                                <td colSpan={6} style={{ padding: '10px 12px' }}>
                                                                    <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#003B73', marginBottom: '6px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                                        <span>Conceptos facturados ({conceptos.length})</span>
                                                                        {f.usuario && <span style={{ fontWeight: 600, color: '#64748B' }}>Cajero: {f.usuario}</span>}
                                                                    </div>
                                                                    {conceptos.length === 0 ? (
                                                                        <div style={{ fontSize: '0.75rem', color: '#64748B' }}>
                                                                            Sin líneas detalladas en SALUS para esta factura. Tocá <strong>Sincronizar SALUS</strong> para actualizar.
                                                                        </div>
                                                                    ) : (
                                                                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.74rem', background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '6px', overflow: 'hidden' }}>
                                                                            <thead style={{ background: '#EFF6FF', color: '#003B73' }}>
                                                                                <tr>
                                                                                    <th style={{ padding: '5px 8px', textAlign: 'left' }}>Concepto / Práctica</th>
                                                                                    <th style={{ padding: '5px 8px', textAlign: 'left' }}>Rubro / Servicio</th>
                                                                                    <th style={{ padding: '5px 8px', textAlign: 'center' }}>Cant.</th>
                                                                                    <th style={{ padding: '5px 8px', textAlign: 'right' }}>P. Unit.</th>
                                                                                    <th style={{ padding: '5px 8px', textAlign: 'right' }}>Subtotal</th>
                                                                                </tr>
                                                                            </thead>
                                                                            <tbody>
                                                                                {conceptos.map((c, cIdx) => (
                                                                                    <tr key={cIdx} style={{ borderTop: '1px solid #F1F5F9' }}>
                                                                                        <td style={{ padding: '5px 8px', fontWeight: 600, color: '#0F172A' }}>
                                                                                            {c.codigo ? <span style={{ color: '#64748B', marginRight: '5px' }}>[{c.codigo}]</span> : null}
                                                                                            {c.descripcion}
                                                                                        </td>
                                                                                        <td style={{ padding: '5px 8px', color: '#64748B', fontSize: '0.7rem' }}>
                                                                                            {[c.familia, c.servicio].filter(Boolean).join(' · ') || '—'}
                                                                                        </td>
                                                                                        <td style={{ padding: '5px 8px', textAlign: 'center', fontWeight: 700 }}>{c.cantidad}</td>
                                                                                        <td style={{ padding: '5px 8px', textAlign: 'right' }}>{formatARS(c.unitario)}</td>
                                                                                        <td style={{ padding: '5px 8px', textAlign: 'right', fontWeight: 700, color: '#0F172A' }}>{formatARS(c.total)}</td>
                                                                                    </tr>
                                                                                ))}
                                                                            </tbody>
                                                                        </table>
                                                                    )}
                                                                </td>
                                                            </tr>
                                                        )}
                                                    </Fragment>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                )}
                            </div>

                            {/* Cobros y Depósitos */}
                            <div>
                                <div style={{ fontWeight: 800, color: '#003B73', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                    <Wallet size={15} /> Cobros y Depósitos ({(selectedPatientBed.cobros_json || []).length})
                                </div>
                                {(selectedPatientBed.cobros_json || []).length === 0 ? (
                                    <div style={{ color: '#64748B', fontSize: '0.8rem' }}>Sin cobros ni depósitos registrados en los últimos 90 días.</div>
                                ) : (
                                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.77rem', border: '1px solid #E2E8F0' }}>
                                        <thead style={{ background: '#F1F5F9' }}>
                                            <tr>
                                                <th style={{ padding: '6px 8px', textAlign: 'left' }}>Fecha</th>
                                                <th style={{ padding: '6px 8px', textAlign: 'left' }}>Tipo</th>
                                                <th style={{ padding: '6px 8px', textAlign: 'left' }}>Forma Pago / Caja</th>
                                                <th style={{ padding: '6px 8px', textAlign: 'right' }}>Importe</th>
                                                <th style={{ padding: '6px 8px', textAlign: 'right' }}>Saldo Disp.</th>
                                                <th style={{ padding: '6px 8px', textAlign: 'left' }}>Comentario</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {selectedPatientBed.cobros_json.map((cb, i) => (
                                                <tr key={i} style={{ borderTop: '1px solid #E2E8F0', background: cb.es_deposito_sin_imputar ? '#ECFDF5' : '#FFF' }}>
                                                    <td style={{ padding: '6px 8px' }}>{cb.fecha}</td>
                                                    <td style={{ padding: '6px 8px', fontWeight: 700 }}>
                                                        {cb.es_deposito_sin_imputar ? 'DEPÓSITO SIN IMPUTAR' : cb.clasificacion}
                                                    </td>
                                                    <td style={{ padding: '6px 8px' }}>{cb.forma_pago || '—'} · {cb.caja || '—'}</td>
                                                    <td style={{ padding: '6px 8px', textAlign: 'right', fontWeight: 700 }}>{formatARS(cb.importe)}</td>
                                                    <td style={{ padding: '6px 8px', textAlign: 'right', fontWeight: 800, color: cb.saldo_disponible > 0 ? '#059669' : '#64748B' }}>
                                                        {cb.saldo_disponible > 0 ? formatARS(cb.saldo_disponible) : '—'}
                                                    </td>
                                                    <td style={{ padding: '6px 8px', fontSize: '0.72rem', color: '#475569' }}>{cb.comentario || cb.usuario || '—'}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ═══════ MODAL 2: HISTORIAL DE LA CAMA (CLIC EN CAMA) ═══════ */}
            {selectedHistoryBed && (
                <div onClick={() => setSelectedHistoryBed(null)} style={{
                    position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.5)', zIndex: 1000,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px'
                }}>
                    <div onClick={e => e.stopPropagation()} style={{
                        background: '#FFFFFF', borderRadius: '12px', width: '100%', maxWidth: '680px', maxHeight: '85vh',
                        display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 24px 50px rgba(15,23,42,0.25)'
                    }}>
                        {(() => {
                            const hCat = getHabitacionCategoria(selectedHistoryBed.nombre_habitacion, selectedHistoryBed.nombre_planta);
                            const hHeaderBg = hCat === 'SUITE'
                                ? 'linear-gradient(135deg, #0F172A 0%, #1E293B 55%, #78350F 100%)'
                                : hCat === 'INDIVIDUAL'
                                    ? 'linear-gradient(135deg, #115E59 0%, #0D9488 100%)'
                                    : '#003B73';
                            const hCama = formatCamaCodigo(selectedHistoryBed.nombre_cama);
                            return (
                                <div style={{ background: hHeaderBg, color: '#FFF', padding: '14px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <div>
                                        <div style={{ fontSize: '1rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                            <History size={17} />
                                            <span>Historial de Cama · Hab. {selectedHistoryBed.nombre_habitacion}{hCama ? ` (${hCama})` : ''}</span>
                                            {hCat === 'SUITE' && (
                                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: 'linear-gradient(135deg, #FEF3C7 0%, #FDE68A 100%)', color: '#78350F', border: '1px solid #F59E0B', padding: '2px 8px', borderRadius: '999px', fontSize: '0.68rem', fontWeight: 900 }}>
                                                    <Crown size={11} /> SUITE
                                                </span>
                                            )}
                                            {hCat === 'INDIVIDUAL' && (
                                                <span style={{ background: '#CCFBF1', color: '#115E59', padding: '2px 8px', borderRadius: '999px', fontSize: '0.68rem', fontWeight: 800 }}>
                                                    INDIVIDUAL
                                                </span>
                                            )}
                                        </div>
                                        <div style={{ fontSize: '0.76rem', opacity: 0.85, marginTop: '2px' }}>{selectedHistoryBed.nombre_planta}</div>
                                    </div>
                                    <button type="button" onClick={() => setSelectedHistoryBed(null)} style={{ border: 'none', background: 'transparent', color: '#FFF', cursor: 'pointer' }}>
                                        <X size={20} />
                                    </button>
                                </div>
                            );
                        })()}

                        <div style={{ padding: '12px 18px', background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                            <label style={{ fontSize: '0.76rem', fontWeight: 700, color: '#475569' }}>Período:</label>
                            <input type="date" value={histDesde} onChange={e => setHistDesde(e.target.value)} style={{ padding: '5px 8px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '0.8rem' }} />
                            <span style={{ fontSize: '0.8rem', color: '#64748B' }}>a</span>
                            <input type="date" value={histHasta} onChange={e => setHistHasta(e.target.value)} style={{ padding: '5px 8px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '0.8rem' }} />
                            <button
                                type="button"
                                onClick={() => { const t = getArgTodayISO(0); setHistDesde(t); setHistHasta(t); }}
                                style={{ padding: '5px 10px', borderRadius: '6px', border: '1px solid #003B73', background: '#EFF6FF', color: '#003B73', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}
                            >
                                Solo Hoy
                            </button>
                            <button
                                type="button"
                                onClick={() => { setHistDesde(getArgTodayISO(-7)); setHistHasta(getArgTodayISO(0)); }}
                                style={{ padding: '5px 10px', borderRadius: '6px', border: '1px solid #CBD5E1', background: '#FFF', color: '#334155', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}
                            >
                                Últimos 7 días
                            </button>
                        </div>

                        <div style={{ padding: '16px 18px', overflowY: 'auto' }}>
                            {loadingHistory ? (
                                <div style={{ padding: '24px', textAlign: 'center', color: '#64748B' }}>Consultando movimientos de cama...</div>
                            ) : bedHistoryRows.length === 0 ? (
                                <div style={{ padding: '24px', textAlign: 'center', color: '#64748B' }}>Sin ocupación registrada para esta cama en el período seleccionado.</div>
                            ) : (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                    <div style={{ fontSize: '0.73rem', color: '#64748B', fontWeight: 600 }}>
                                        Tocá cualquier paciente para abrir la ficha entera de su admisión (datos, facturas, conceptos y cobros).
                                    </div>
                                    {bedHistoryRows.map(h => {
                                        const isLoadingThis = loadingHistoryFichaId === h.id_asignacion;
                                        const clickable = !h.es_bloqueo;
                                        return (
                                            <div
                                                key={h.id_asignacion}
                                                onClick={() => clickable && handleOpenHistoryAdmission(h)}
                                                title={clickable ? 'Clic para ver la ficha completa de esta admisión' : undefined}
                                                style={{
                                                    borderRadius: '8px', border: h.fecha_fin ? '1px solid #E2E8F0' : '1.5px solid #93C5FD',
                                                    background: h.es_bloqueo ? '#FFFBEB' : h.fecha_fin ? '#FFFFFF' : '#EFF6FF',
                                                    padding: '10px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px',
                                                    cursor: clickable ? 'pointer' : 'default',
                                                    opacity: isLoadingThis ? 0.7 : 1,
                                                    transition: 'box-shadow 0.15s ease, border-color 0.15s ease',
                                                }}
                                            >
                                                <div style={{ minWidth: 0 }}>
                                                    <div style={{ fontWeight: 800, fontSize: '0.86rem', color: '#0F172A', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                                        <span>{h.es_bloqueo ? 'Bloqueo de cama' : (h.paciente || 'Paciente sin identificar')}</span>
                                                        {clickable && (
                                                            <span style={{
                                                                fontSize: '0.67rem', fontWeight: 700,
                                                                background: '#EFF6FF', color: '#003B73', border: '1px solid #BFDBFE',
                                                                padding: '1px 7px', borderRadius: '999px',
                                                            }}>
                                                                {isLoadingThis ? 'Cargando ficha...' : 'Ver ficha →'}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div style={{ fontSize: '0.75rem', color: '#475569', marginTop: '2px' }}>
                                                        {h.dni ? `DNI ${h.dni}` : ''} {h.numero_admision ? `· Adm ${h.numero_admision}` : ''} {h.obra_social ? `· ${h.obra_social}` : ''}
                                                    </div>
                                                </div>
                                                <div style={{ textAlign: 'right', fontSize: '0.74rem', color: '#334155', whiteSpace: 'nowrap' }}>
                                                    <div><strong>Desde:</strong> {formatDateTimeAR(h.fecha_inicio)}</div>
                                                    <div>
                                                        <strong>Hasta:</strong>{' '}
                                                        {h.fecha_fin ? formatDateTimeAR(h.fecha_fin) : (
                                                            <span style={{ color: '#059669', fontWeight: 800 }}>ACTUALMENTE EN CAMA</span>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
