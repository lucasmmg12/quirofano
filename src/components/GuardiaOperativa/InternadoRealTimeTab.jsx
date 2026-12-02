import { useState, useEffect, useMemo, useCallback } from 'react';
import {
    BedDouble, Table2, LayoutGrid, RefreshCw, Download, Search, Phone,
    ShieldCheck, Receipt, Wallet, AlertTriangle, History, X, Clock, User
} from 'lucide-react';
import {
    fetchInternadoCamas,
    fetchCamaHistorial,
    saveInternadoGestion,
    triggerGuardiaSalusSync,
    getArgTodayISO,
    cleanDniKey,
} from '../../services/guardiaOperativaService';
import { exportInternadoRealTimeExcel } from '../../utils/guardiaOperativaExcel';

const ESTADOS_COBRO_ALTA = ['Pendiente', 'Cobrado', 'Con Depósito Suficiente', 'Exento / Cubierto 100%', 'Derivado a Facturación'];

function formatARS(val) {
    const n = Number(val) || 0;
    return n.toLocaleString('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
}

function formatDateTimeAR(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleString('es-AR', {
        timeZone: 'America/Argentina/Buenos_Aires',
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit',
    });
}

export default function InternadoRealTimeTab({ garantiasIndex, currentUser, addToast }) {
    const [viewMode, setViewMode] = useState('mapa'); // 'mapa' | 'excel'
    const [camas, setCamas] = useState([]);
    const [gestionMap, setGestionMap] = useState(new Map());
    const [loading, setLoading] = useState(true);
    const [syncing, setSyncing] = useState(false);
    const [lastUpdated, setLastUpdated] = useState(null);

    // Filtros
    const [plantaFiltro, setPlantaFiltro] = useState('TODAS');
    const [soloOcupadas, setSoloOcupadas] = useState(false);
    const [soloConSaldo, setSoloConSaldo] = useState(false);
    const [searchText, setSearchText] = useState('');

    // Modal 1: Ficha completa del paciente (clic en paciente)
    const [selectedPatientBed, setSelectedPatientBed] = useState(null);

    // Modal 2: Historial de la cama (clic en cama)
    const [selectedHistoryBed, setSelectedHistoryBed] = useState(null);
    const [histDesde, setHistDesde] = useState(() => getArgTodayISO(0));
    const [histHasta, setHistHasta] = useState(() => getArgTodayISO(0));
    const [bedHistoryRows, setBedHistoryRows] = useState([]);
    const [loadingHistory, setLoadingHistory] = useState(false);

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
            const newest = cList.reduce((acc, c) => (c.updated_at && (!acc || c.updated_at > acc) ? c.updated_at : acc), null);
            setLastUpdated(newest || new Date().toISOString());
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
            const res = await triggerGuardiaSalusSync({ mode: 'internado' });
            await loadCamas(true);
            addToast?.(`SALUS actualizado en vivo: ${res.ocupadas ?? 0} de ${res.total_camas ?? 0} camas ocupadas.`, 'success');
        } catch (err) {
            addToast?.('Error conectando con sync-server SALUS: ' + err.message, 'error');
        } finally {
            setSyncing(false);
        }
    };

    const getGarantiaForBed = useCallback((bed) => {
        if (!bed || bed.estado !== 'OCUPADA') return null;
        if (bed.numero_admision && garantiasIndex?.byAdmision?.has(bed.numero_admision)) {
            return garantiasIndex.byAdmision.get(bed.numero_admision);
        }
        const dni = cleanDniKey(bed.dni);
        if (dni && garantiasIndex?.byDni?.has(dni)) {
            return garantiasIndex.byDni.get(dni)[0] || null;
        }
        return null;
    }, [garantiasIndex]);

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

    const filteredCamas = useMemo(() => {
        const q = searchText.trim().toLowerCase();
        return camas.filter(c => {
            if (plantaFiltro !== 'TODAS' && c.nombre_planta !== plantaFiltro) return false;
            if (soloOcupadas && c.estado !== 'OCUPADA') return false;
            if (soloConSaldo && !(Number(c.total_deuda || 0) > 0 || Number(c.total_depositos_sin_imputar || 0) > 0 || c.es_osp_sin_coseguro)) return false;
            if (q) {
                const hay = [
                    c.nombre_planta, c.nombre_habitacion, c.nombre_cama,
                    c.paciente, c.dni, c.nhc, c.obra_social, c.coseguro,
                    c.doctor, c.servicio, c.telefono1, c.telefono2, c.numero_admision,
                ].join(' ').toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [camas, plantaFiltro, soloOcupadas, soloConSaldo, searchText]);

    const camasPorPlanta = useMemo(() => {
        const map = new Map();
        for (const c of filteredCamas) {
            if (!map.has(c.nombre_planta)) map.set(c.nombre_planta, []);
            map.get(c.nombre_planta).push(c);
        }
        return Array.from(map.entries());
    }, [filteredCamas]);

    const kpis = useMemo(() => {
        const total = filteredCamas.length;
        const ocupadas = filteredCamas.filter(c => c.estado === 'OCUPADA');
        const deudaTotal = ocupadas.reduce((s, c) => s + (Number(c.total_deuda) || 0), 0);
        const depositosTotal = ocupadas.reduce((s, c) => s + (Number(c.total_depositos_sin_imputar) || 0), 0);
        const conGarantia = ocupadas.filter(c => Boolean(getGarantiaForBed(c))).length;
        const ospSinCos = ocupadas.filter(c => c.es_osp_sin_coseguro).length;
        return {
            total,
            ocupadas: ocupadas.length,
            pct: total > 0 ? Math.round((ocupadas.length / total) * 100) : 0,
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
                    {lastUpdated && (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', color: '#059669', fontWeight: 700, background: '#ECFDF5', padding: '5px 10px', borderRadius: '999px', border: '1px solid #A7F3D0' }}>
                            <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: '#10B981' }} />
                            SALUS: {new Date(lastUpdated).toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                        </span>
                    )}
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

            {loading ? (
                <div style={{ background: '#FFF', borderRadius: '10px', border: '1px solid #E2E8F0', padding: '40px', textAlign: 'center', color: '#64748B' }}>
                    Cargando mapa de internado en tiempo real...
                </div>
            ) : viewMode === 'mapa' ? (
                /* ═══════ VISTA 1: MAPA DE CAMAS INTERACTIVO ═══════ */
                <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                    {camasPorPlanta.map(([planta, list]) => {
                        const ocupCount = list.filter(x => x.estado === 'OCUPADA').length;
                        return (
                            <div key={planta} style={{ background: '#FFFFFF', borderRadius: '10px', border: '1px solid #E2E8F0', overflow: 'hidden' }}>
                                <div style={{
                                    padding: '10px 16px', background: '#F8FAFC', borderBottom: '1px solid #E2E8F0',
                                    display: 'flex', justifyContent: 'space-between', alignItems: 'center'
                                }}>
                                    <div style={{ fontWeight: 800, fontSize: '0.88rem', color: '#003B73', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                        <BedDouble size={16} /> {planta}
                                    </div>
                                    <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#475569' }}>
                                        {ocupCount} ocupadas · {list.length - ocupCount} libres
                                    </span>
                                </div>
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

                                        return (
                                            <div
                                                key={bed.id_cama}
                                                style={{
                                                    borderRadius: '10px',
                                                    border: isOcc
                                                        ? (hasDebt ? '1.5px solid #FCA5A5' : '1.5px solid #93C5FD')
                                                        : isBlk ? '1.5px dashed #F59E0B' : '1px solid #E2E8F0',
                                                    background: isOcc ? '#FFFFFF' : isBlk ? '#FFFBEB' : '#F8FAFC',
                                                    overflow: 'hidden',
                                                    boxShadow: isOcc ? '0 1px 4px rgba(0,59,115,0.06)' : 'none',
                                                    display: 'flex', flexDirection: 'column',
                                                }}
                                            >
                                                {/* Cabecera de la CAMA -> Clic abre Historial de la Cama */}
                                                <button
                                                    type="button"
                                                    onClick={(e) => openBedHistory(bed, e)}
                                                    title="Clic para ver historial de ocupación de esta cama"
                                                    style={{
                                                        width: '100%', border: 'none', cursor: 'pointer',
                                                        padding: '7px 10px',
                                                        background: isOcc ? '#003B73' : isBlk ? '#D97706' : '#E2E8F0',
                                                        color: isOcc || isBlk ? '#FFFFFF' : '#475569',
                                                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                                                        fontSize: '0.76rem', fontWeight: 800,
                                                    }}
                                                >
                                                    <span>Hab. {bed.nombre_habitacion} · {bed.nombre_cama}</span>
                                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.68rem', opacity: 0.92 }}>
                                                        <History size={12} /> Historial
                                                    </span>
                                                </button>

                                                {/* Cuerpo del PACIENTE -> Clic abre Ficha Completa del Paciente */}
                                                {isOcc ? (
                                                    <div
                                                        onClick={() => setSelectedPatientBed(bed)}
                                                        style={{ padding: '10px', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}
                                                    >
                                                        <div style={{ fontWeight: 800, fontSize: '0.82rem', color: '#0F172A', lineHeight: 1.25 }}>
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
                                                    <div style={{ padding: '16px 10px', textAlign: 'center', fontSize: '0.76rem', color: '#94A3B8', fontWeight: 600 }}>
                                                        {isBlk ? 'Cama Bloqueada' : 'Cama Disponible'}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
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

                                    return (
                                        <tr
                                            key={bed.id_cama}
                                            style={{
                                                borderBottom: '1px solid #E2E8F0',
                                                background: hasDebt ? '#FEF2F2' : isOcc ? '#FFFFFF' : '#F8FAFC',
                                            }}
                                        >
                                            <td style={{ padding: '7px 8px', whiteSpace: 'nowrap' }}>
                                                <button
                                                    type="button"
                                                    onClick={(e) => openBedHistory(bed, e)}
                                                    style={{ border: 'none', background: '#EFF6FF', color: '#003B73', padding: '3px 7px', borderRadius: '6px', fontWeight: 800, fontSize: '0.74rem', cursor: 'pointer' }}
                                                >
                                                    {bed.nombre_habitacion} · {bed.nombre_cama}
                                                </button>
                                                <div style={{ fontSize: '0.67rem', color: '#64748B', marginTop: '2px' }}>{bed.nombre_planta}</div>
                                            </td>
                                            <td style={{ padding: '7px 8px', cursor: isOcc ? 'pointer' : 'default' }} onClick={() => isOcc && setSelectedPatientBed(bed)}>
                                                {isOcc ? (
                                                    <>
                                                        <div style={{ fontWeight: 700, color: '#0F172A' }}>{bed.paciente}</div>
                                                        <div style={{ fontSize: '0.7rem', color: '#64748B' }}>DNI {bed.dni || '—'} · Adm {bed.numero_admision || '—'}</div>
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
                    position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.5)', zIndex: 1000,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px'
                }}>
                    <div onClick={e => e.stopPropagation()} style={{
                        background: '#FFFFFF', borderRadius: '12px', width: '100%', maxWidth: '780px', maxHeight: '88vh',
                        display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 24px 50px rgba(15,23,42,0.25)'
                    }}>
                        <div style={{ background: '#003B73', color: '#FFF', padding: '14px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div>
                                <div style={{ fontSize: '1.02rem', fontWeight: 800 }}>{selectedPatientBed.paciente}</div>
                                <div style={{ fontSize: '0.78rem', opacity: 0.9 }}>
                                    {selectedPatientBed.nombre_planta} · Hab. {selectedPatientBed.nombre_habitacion} Cama {selectedPatientBed.nombre_cama} · Admisión {selectedPatientBed.numero_admision}
                                </div>
                            </div>
                            <button type="button" onClick={() => setSelectedPatientBed(null)} style={{ border: 'none', background: 'transparent', color: '#FFF', cursor: 'pointer' }}>
                                <X size={20} />
                            </button>
                        </div>

                        <div style={{ padding: '18px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px', fontSize: '0.83rem' }}>
                            {/* Datos Personales, Teléfonos 1 y 2 y Garantía */}
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px', background: '#F8FAFC', padding: '12px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                <div><strong>DNI / NHC:</strong> {selectedPatientBed.dni || '—'} / {selectedPatientBed.nhc || '—'}</div>
                                <div><strong>Teléfono 1:</strong> {selectedPatientBed.telefono1 || 'No cargado'}</div>
                                <div><strong>Teléfono 2:</strong> {selectedPatientBed.telefono2 || 'No cargado'}</div>
                                <div><strong>Obra Social:</strong> {selectedPatientBed.obra_social || 'Particular'}</div>
                                <div><strong>Coseguro:</strong> {selectedPatientBed.coseguro || (selectedPatientBed.es_osp_sin_coseguro ? '⚠️ SIN COSEGURO' : '—')}</div>
                                <div><strong>Ingreso:</strong> {formatDateTimeAR(selectedPatientBed.fecha_ingreso)}</div>
                                <div><strong>Servicio / Médico:</strong> {selectedPatientBed.servicio || '—'} · {selectedPatientBed.doctor || '—'}</div>
                                <div>
                                    <strong>Garantía:</strong>{' '}
                                    {(() => {
                                        const g = getGarantiaForBed(selectedPatientBed);
                                        return g ? `${g.garantia_estado}${g.garantia_ubicacion ? ` (${g.garantia_ubicacion})` : ''}` : 'Sin garantía';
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
                                <div style={{ fontWeight: 800, color: '#003B73', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                    <Receipt size={15} /> Facturas Relacionadas ({(selectedPatientBed.facturas_json || []).length})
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
                                            {selectedPatientBed.facturas_json.map((f, i) => (
                                                <tr key={i} style={{ borderTop: '1px solid #E2E8F0' }}>
                                                    <td style={{ padding: '6px 8px' }}>{f.fecha}</td>
                                                    <td style={{ padding: '6px 8px', fontWeight: 700 }}>{f.numero_factura}</td>
                                                    <td style={{ padding: '6px 8px' }}>{f.forma_pago || f.tipo_cliente || '—'}</td>
                                                    <td style={{ padding: '6px 8px', textAlign: 'right' }}>{formatARS(f.total)}</td>
                                                    <td style={{ padding: '6px 8px', textAlign: 'right' }}>{formatARS(f.cobrado)}</td>
                                                    <td style={{ padding: '6px 8px', textAlign: 'right', fontWeight: 700, color: f.deuda > 0 ? '#DC2626' : '#059669' }}>{formatARS(f.deuda)}</td>
                                                </tr>
                                            ))}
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
                        <div style={{ background: '#003B73', color: '#FFF', padding: '14px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div>
                                <div style={{ fontSize: '1rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <History size={17} /> Historial de Cama · Hab. {selectedHistoryBed.nombre_habitacion} ({selectedHistoryBed.nombre_cama})
                                </div>
                                <div style={{ fontSize: '0.76rem', opacity: 0.85 }}>{selectedHistoryBed.nombre_planta}</div>
                            </div>
                            <button type="button" onClick={() => setSelectedHistoryBed(null)} style={{ border: 'none', background: 'transparent', color: '#FFF', cursor: 'pointer' }}>
                                <X size={20} />
                            </button>
                        </div>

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
                                    {bedHistoryRows.map(h => (
                                        <div key={h.id_asignacion} style={{
                                            borderRadius: '8px', border: h.fecha_fin ? '1px solid #E2E8F0' : '1.5px solid #93C5FD',
                                            background: h.es_bloqueo ? '#FFFBEB' : h.fecha_fin ? '#FFFFFF' : '#EFF6FF',
                                            padding: '10px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px'
                                        }}>
                                            <div>
                                                <div style={{ fontWeight: 800, fontSize: '0.86rem', color: '#0F172A' }}>
                                                    {h.es_bloqueo ? 'Bloqueo de cama' : (h.paciente || 'Paciente sin identificar')}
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
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
