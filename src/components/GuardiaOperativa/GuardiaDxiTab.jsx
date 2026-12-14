import { useState, useEffect, useMemo, useCallback } from 'react';
import {
    Search, RefreshCw, Download, Users, Plus, X, AlertTriangle, Phone,
    ShieldCheck, CheckCircle2, Clock, Filter, FileSpreadsheet, Save, History, ExternalLink,
    Receipt, Wallet, ChevronDown, ChevronRight
} from 'lucide-react';
import {
    fetchGuardiaDxiEstudios,
    fetchGuardiaDxiWhitelist,
    searchSalusPersonalCatalog,
    addUserToDxiWhitelist,
    removeUserFromDxiWhitelist,
    saveGuardiaDxiGestion,
    triggerGuardiaSalusSync,
    getArgTodayISO,
    lookupGarantias,
} from '../../services/guardiaOperativaService';
import { cambiarEstadoGarantia, fetchHistorialGarantia } from '../../services/garantiasService';
import { exportGuardiaDxiExcel } from '../../utils/guardiaOperativaExcel';

const GARANTIA_ESTADOS = [
    'Pendiente',
    'Activa',
    'Archivada',
    'Separada para Deuda',
    'Gestión Judicial',
    'Entregado a Paciente',
    'Destruida',
];

function getGarantiaBadgeStyle(estado) {
    if (estado === 'Activa') return { bg: '#ECFDF5', color: '#065F46', border: '#A7F3D0' };
    if (estado === 'Pendiente') return { bg: '#FFFBEB', color: '#92400E', border: '#FCD34D' };
    if (estado === 'Separada para Deuda' || estado === 'Gestión Judicial') return { bg: '#FEF2F2', color: '#991B1B', border: '#FCA5A5' };
    return { bg: '#F1F5F9', color: '#475569', border: '#CBD5E1' };
}

const MODALIDAD_STYLES = {
    TOMOGRAFIA: { bg: '#F3E8FF', color: '#6B21A8', label: 'TC · Tomografía' },
    RADIOLOGIA: { bg: '#E0F2FE', color: '#0369A1', label: 'RX · Radiología' },
    ECOGRAFIA: { bg: '#DCFCE7', color: '#15803D', label: 'ECO · Ecografía' },
};

const ESTADOS_COBRO = ['Pendiente', 'Cobrado', 'Derivado a Caja', 'Exento', 'No Aplica'];

function formatARS(val) {
    const n = Number(val) || 0;
    return n.toLocaleString('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
}

function getFacturaSalusMeta(row) {
    const st = row?.estado_factura_salus || 'SIN_FACTURA';
    if (st === 'COBRADO') {
        return {
            label: `Cobrado · ${formatARS(row.total_cobrado)}`,
            sub: `${row.cantidad_facturas || 1} fact.`,
            bg: '#ECFDF5', color: '#065F46', border: '#A7F3D0',
        };
    }
    if (st === 'PARCIAL') {
        return {
            label: `Parcial · ${formatARS(row.total_cobrado)}`,
            sub: `Deuda ${formatARS(row.total_deuda)}`,
            bg: '#FFFBEB', color: '#92400E', border: '#FCD34D',
        };
    }
    if (st === 'CON_DEUDA') {
        return {
            label: `Deuda · ${formatARS(row.total_deuda)}`,
            sub: `${row.cantidad_facturas || 1} fact.`,
            bg: '#FEF2F2', color: '#991B1B', border: '#FCA5A5',
        };
    }
    if (st === 'SOLO_COBRO') {
        return {
            label: `Cobro · ${formatARS(row.total_cobrado)}`,
            sub: `${(row.cobros_json || []).length} mov.`,
            bg: '#F0FDFA', color: '#0F766E', border: '#99F6E4',
        };
    }
    return {
        label: 'Sin factura',
        sub: null,
        bg: row?.es_osp_sin_coseguro ? '#FEF2F2' : '#F8FAFC',
        color: row?.es_osp_sin_coseguro ? '#B91C1C' : '#64748B',
        border: row?.es_osp_sin_coseguro ? '#FCA5A5' : '#E2E8F0',
    };
}

export default function GuardiaDxiTab({ garantiasIndex, onRefreshGarantias, currentUser, addToast }) {
    const [fechaDesde, setFechaDesde] = useState(() => getArgTodayISO(-14));
    const [fechaHasta, setFechaHasta] = useState(() => getArgTodayISO(0));
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(true);
    const [syncing, setSyncing] = useState(false);
    const [selectedGarantia, setSelectedGarantia] = useState(null);
    const [garantiaHistorial, setGarantiaHistorial] = useState([]);
    const [loadingGarHist, setLoadingGarHist] = useState(false);
    const [savingGarantia, setSavingGarantia] = useState(false);

    // Filtros
    const [modalidadFiltro, setModalidadFiltro] = useState('TODAS');
    const [soloOspCobrar, setSoloOspCobrar] = useState(false);
    const [soloHorarioGuardia, setSoloHorarioGuardia] = useState(false);
    const [usuarioFiltro, setUsuarioFiltro] = useState('TODOS');
    const [searchText, setSearchText] = useState('');

    // Whitelist dinámica de Usuario Creación
    const [whitelist, setWhitelist] = useState([]);
    const [showUsersPanel, setShowUsersPanel] = useState(false);
    const [userSearch, setUserSearch] = useState('');
    const [catalogResults, setCatalogResults] = useState([]);
    const [searchingCatalog, setSearchingCatalog] = useState(false);
    const [savingWhitelist, setSavingWhitelist] = useState(false);

    // Modal detalle paciente
    const [selectedRow, setSelectedRow] = useState(null);
    const [expandedDxiFacturaKey, setExpandedDxiFacturaKey] = useState(null);
    // Ediciones inline tipo Excel
    const [editingNotes, setEditingNotes] = useState({});
    const [savingId, setSavingId] = useState(null);

    const operatorName = currentUser?.nombre || currentUser?.usuario || 'Operador';

    const loadData = useCallback(async () => {
        setLoading(true);
        try {
            const [estudios, wl] = await Promise.all([
                fetchGuardiaDxiEstudios({ fechaDesde, fechaHasta }),
                fetchGuardiaDxiWhitelist(),
            ]);
            setRows(estudios);
            setWhitelist(wl);
        } catch (err) {
            console.error('[GuardiaDxiTab] Error cargando:', err);
            addToast?.('Error cargando Guardia DxI: ' + err.message, 'error');
        } finally {
            setLoading(false);
        }
    }, [fechaDesde, fechaHasta, addToast]);

    useEffect(() => {
        loadData();
    }, [loadData]);

    // Buscador dinámico sobre catálogo completo de Personal SALUS
    useEffect(() => {
        if (!showUsersPanel) return;
        const q = userSearch.trim();
        if (q.length < 2) {
            setCatalogResults([]);
            return;
        }
        let cancelled = false;
        const timer = setTimeout(async () => {
            setSearchingCatalog(true);
            try {
                const res = await searchSalusPersonalCatalog(q);
                if (!cancelled) setCatalogResults(res);
            } catch (err) {
                console.error(err);
            } finally {
                if (!cancelled) setSearchingCatalog(false);
            }
        }, 250);
        return () => { cancelled = true; clearTimeout(timer); };
    }, [userSearch, showUsersPanel]);

    const handleAddWhitelistUser = async (personalItem) => {
        setSavingWhitelist(true);
        try {
            await addUserToDxiWhitelist({
                nombreSalus: personalItem.nombre,
                salusPersonalId: personalItem.salus_personal_id,
                agregadoPor: operatorName,
            });
            setUserSearch('');
            setCatalogResults([]);
            const wl = await fetchGuardiaDxiWhitelist();
            setWhitelist(wl);
            addToast?.(`Usuario "${personalItem.nombre}" agregado. Re-mapeando con SALUS...`, 'info');
            try {
                await triggerGuardiaSalusSync({ mode: 'dxi', fechaDesde, fechaHasta });
                await loadData();
                addToast?.('Mapeo con SALUS actualizado correctamente.', 'success');
            } catch {
                addToast?.('Usuario guardado en whitelist. El próximo ciclo automático de sync-server lo mapeará.', 'warning');
            }
        } catch (err) {
            addToast?.('Error agregando usuario: ' + err.message, 'error');
        } finally {
            setSavingWhitelist(false);
        }
    };

    const handleRemoveWhitelistUser = async (wlItem) => {
        setSavingWhitelist(true);
        try {
            await removeUserFromDxiWhitelist(wlItem.id);
            const wl = await fetchGuardiaDxiWhitelist();
            setWhitelist(wl);
            addToast?.(`Usuario "${wlItem.nombre_salus}" quitado. Re-mapeando con SALUS...`, 'info');
            try {
                await triggerGuardiaSalusSync({ mode: 'dxi', fechaDesde, fechaHasta });
                await loadData();
                addToast?.('Mapeo actualizado.', 'success');
            } catch {
                await loadData();
            }
        } catch (err) {
            addToast?.('Error quitando usuario: ' + err.message, 'error');
        } finally {
            setSavingWhitelist(false);
        }
    };

    const handleManualSync = async () => {
        setSyncing(true);
        try {
            const res = await triggerGuardiaSalusSync({ mode: 'dxi', fechaDesde, fechaHasta, requestedBy: operatorName });
            await loadData();
            addToast?.(`Guardia DxI sincronizada desde SALUS: ${res?.dxi?.total ?? res?.total ?? 0} estudios mapeados.`, 'success');
        } catch (err) {
            addToast?.('Error actualizando Guardia DxI desde SALUS: ' + err.message, 'error');
        } finally {
            setSyncing(false);
        }
    };

    const handleInlineGestionChange = async (row, nextEstado, nextNota) => {
        setSavingId(row.salus_visita_id);
        try {
            await saveGuardiaDxiGestion({
                salusVisitaId: row.salus_visita_id,
                estadoCobro: nextEstado,
                notaGestion: nextNota,
                gestionadoPor: operatorName,
            });
            setRows(prev => prev.map(r => (
                r.salus_visita_id === row.salus_visita_id
                    ? { ...r, estado_cobro: nextEstado, nota_gestion: nextNota, gestionado_por: operatorName }
                    : r
            )));
            addToast?.('Gestión guardada.', 'success');
        } catch (err) {
            addToast?.('Error guardando gestión: ' + err.message, 'error');
        } finally {
            setSavingId(null);
        }
    };

    const filteredRows = useMemo(() => {
        const q = searchText.trim().toLowerCase();
        return rows.filter(r => {
            if (modalidadFiltro !== 'TODAS' && r.modalidad !== modalidadFiltro) return false;
            if (soloOspCobrar && !r.es_osp_sin_coseguro) return false;
            if (soloHorarioGuardia && !r.es_horario_guardia) return false;
            if (usuarioFiltro !== 'TODOS' && r.usuario_creacion !== usuarioFiltro) return false;
            if (q) {
                const hay = [
                    r.paciente, r.dni, r.nhc, r.obra_social, r.coseguro,
                    r.estudio, r.codigo_estudio, r.usuario_creacion,
                    r.telefono1, r.telefono2,
                ].join(' ').toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [rows, modalidadFiltro, soloOspCobrar, soloHorarioGuardia, usuarioFiltro, searchText]);

    const kpis = useMemo(() => {
        let tc = 0, rx = 0, eco = 0, ospSinCos = 0, ospPendientes = 0;
        for (const r of filteredRows) {
            if (r.modalidad === 'TOMOGRAFIA') tc++;
            else if (r.modalidad === 'RADIOLOGIA') rx++;
            else if (r.modalidad === 'ECOGRAFIA') eco++;
            if (r.es_osp_sin_coseguro) {
                ospSinCos++;
                const cobradoEnSalus = r.estado_factura_salus === 'COBRADO' || r.estado_factura_salus === 'SOLO_COBRO';
                if (!cobradoEnSalus && r.estado_cobro !== 'Cobrado' && r.estado_cobro !== 'Exento') ospPendientes++;
            }
        }
        return { total: filteredRows.length, tc, rx, eco, ospSinCos, ospPendientes };
    }, [filteredRows]);

    const handleExport = async () => {
        try {
            await exportGuardiaDxiExcel({
                rows: filteredRows,
                fechaDesde,
                fechaHasta,
                garantiasIndex,
            });
            addToast?.(`Excel oficial descargado (${filteredRows.length} registros).`, 'success');
        } catch (err) {
            addToast?.('Error exportando Excel: ' + err.message, 'error');
        }
    };

    const activeWhitelistSet = useMemo(
        () => new Set(whitelist.filter(w => w.activo).map(w => w.nombre_salus.toUpperCase())),
        [whitelist]
    );

    const getGarantiasForRow = (row) => {
        if (!row) return [];
        return lookupGarantias(garantiasIndex, { dni: row.dni, paciente: row.paciente });
    };

    const openGarantiaModal = async (gar, e) => {
        e?.stopPropagation();
        setSelectedGarantia(gar);
        setLoadingGarHist(true);
        try {
            const hist = await fetchHistorialGarantia(gar.id);
            setGarantiaHistorial(hist || []);
        } catch {
            setGarantiaHistorial([]);
        } finally {
            setLoadingGarHist(false);
        }
    };

    const handleChangeGarantiaEstado = async (gar, nuevoEstado) => {
        if (!gar?.id) return;
        setSavingGarantia(true);
        try {
            await cambiarEstadoGarantia(gar.id, { garantia_estado: nuevoEstado }, operatorName, 'Actualizado desde Guardia DxI');
            setSelectedGarantia(prev => (prev && prev.id === gar.id ? { ...prev, garantia_estado: nuevoEstado } : prev));
            await onRefreshGarantias?.();
            addToast?.(`Garantía actualizada a "${nuevoEstado}" en el módulo de Garantías.`, 'success');
        } catch (err) {
            addToast?.('Error actualizando garantía: ' + err.message, 'error');
        } finally {
            setSavingGarantia(false);
        }
    };

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Barra de Filtros y Acciones */}
            <div style={{
                background: '#FFFFFF', borderRadius: '10px', border: '1px solid #E2E8F0',
                padding: '14px 16px', boxShadow: '0 1px 2px rgba(15,23,42,0.04)',
                display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center', justifyContent: 'space-between'
            }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#475569' }}>Desde</label>
                        <input
                            type="date" value={fechaDesde} onChange={(e) => setFechaDesde(e.target.value)}
                            style={{ padding: '6px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.82rem', color: '#0F172A' }}
                        />
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#475569' }}>Hasta</label>
                        <input
                            type="date" value={fechaHasta} onChange={(e) => setFechaHasta(e.target.value)}
                            style={{ padding: '6px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.82rem', color: '#0F172A' }}
                        />
                    </div>

                    <select
                        value={modalidadFiltro} onChange={(e) => setModalidadFiltro(e.target.value)}
                        style={{ padding: '6px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.82rem', fontWeight: 600, color: '#0F172A', background: '#FFF' }}
                    >
                        <option value="TODAS">Todas las modalidades</option>
                        <option value="TOMOGRAFIA">TC · Tomografía</option>
                        <option value="RADIOLOGIA">RX · Radiología</option>
                        <option value="ECOGRAFIA">ECO · Ecografía</option>
                    </select>

                    <select
                        value={usuarioFiltro} onChange={(e) => setUsuarioFiltro(e.target.value)}
                        style={{ padding: '6px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.82rem', color: '#0F172A', background: '#FFF', maxWidth: '220px' }}
                    >
                        <option value="TODOS">Todos los Usuarios Creación ({whitelist.filter(w => w.activo).length})</option>
                        {whitelist.filter(w => w.activo).map(w => (
                            <option key={w.id} value={w.nombre_salus}>{w.nombre_salus}</option>
                        ))}
                    </select>

                    <button
                        type="button"
                        onClick={() => setSoloOspCobrar(v => !v)}
                        style={{
                            display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px',
                            borderRadius: '8px', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer',
                            border: soloOspCobrar ? '1px solid #DC2626' : '1px solid #FCA5A5',
                            background: soloOspCobrar ? '#DC2626' : '#FEF2F2',
                            color: soloOspCobrar ? '#FFFFFF' : '#991B1B',
                        }}
                    >
                        <AlertTriangle size={14} />
                        OSP sin Coseguro (Cobrar)
                    </button>

                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', fontWeight: 600, color: '#475569', cursor: 'pointer', padding: '4px 8px', borderRadius: '8px', background: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                        <input type="checkbox" checked={soloHorarioGuardia} onChange={e => setSoloHorarioGuardia(e.target.checked)} />
                        Solo franja 21–07 / Finde 13–07
                    </label>
                </div>

                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <button
                        type="button"
                        onClick={() => setShowUsersPanel(v => !v)}
                        style={{
                            display: 'flex', alignItems: 'center', gap: '6px', padding: '7px 12px',
                            borderRadius: '8px', border: '1px solid #003B73',
                            background: showUsersPanel ? '#003B73' : '#EFF6FF',
                            color: showUsersPanel ? '#FFFFFF' : '#003B73',
                            fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer',
                        }}
                    >
                        <Users size={15} />
                        Usuarios Creación ({whitelist.filter(w => w.activo).length})
                    </button>
                    <button
                        type="button"
                        onClick={handleManualSync}
                        disabled={syncing}
                        style={{
                            display: 'flex', alignItems: 'center', gap: '6px', padding: '7px 12px',
                            borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF',
                            color: '#0F172A', fontSize: '0.8rem', fontWeight: 700, cursor: syncing ? 'wait' : 'pointer',
                        }}
                    >
                        <RefreshCw size={14} className={syncing ? 'animate-spin' : ''} />
                        {syncing ? 'Sincronizando...' : 'Sincronizar SALUS'}
                    </button>
                    <button
                        type="button"
                        onClick={handleExport}
                        style={{
                            display: 'flex', alignItems: 'center', gap: '6px', padding: '7px 14px',
                            borderRadius: '8px', border: 'none', background: '#003B73',
                            color: '#FFFFFF', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer',
                        }}
                    >
                        <Download size={14} />
                        Exportar Excel
                    </button>
                </div>
            </div>

            {/* Panel Dinámico de Usuarios Creación (Whitelist SALUS) */}
            {showUsersPanel && (
                <div style={{
                    background: '#FFFFFF', borderRadius: '10px', border: '1px solid #BFDBFE',
                    padding: '16px', boxShadow: '0 2px 6px rgba(0,59,115,0.06)',
                    display: 'flex', flexDirection: 'column', gap: '12px'
                }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                            <div style={{ fontSize: '0.92rem', fontWeight: 800, color: '#003B73' }}>
                                Usuarios Creación habilitados para Guardia DxI (Sede 2 · SAN LUIS SUR)
                            </div>
                            <div style={{ fontSize: '0.76rem', color: '#64748B' }}>
                                Buscá cualquier operador de SALUS por apellido o nombre para agregarlo; el sistema re-mapea automáticamente sus estudios.
                            </div>
                        </div>
                        <button type="button" onClick={() => setShowUsersPanel(false)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#64748B' }}>
                            <X size={18} />
                        </button>
                    </div>

                    {/* Buscador sobre Personal SALUS */}
                    <div style={{ position: 'relative', maxWidth: '460px' }}>
                        <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#64748B' }} />
                        <input
                            type="text"
                            value={userSearch}
                            onChange={(e) => setUserSearch(e.target.value)}
                            placeholder="Escribir apellido o nombre en SALUS para agregar..."
                            style={{
                                width: '100%', padding: '8px 12px 8px 34px', borderRadius: '8px',
                                border: '1px solid #93C5FD', fontSize: '0.83rem', outline: 'none'
                            }}
                        />
                        {userSearch.trim().length >= 2 && (
                            <div style={{
                                position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 30,
                                background: '#FFFFFF', border: '1px solid #CBD5E1', borderRadius: '8px',
                                marginTop: '4px', maxHeight: '220px', overflowY: 'auto',
                                boxShadow: '0 8px 20px rgba(15,23,42,0.12)'
                            }}>
                                {searchingCatalog ? (
                                    <div style={{ padding: '10px 12px', fontSize: '0.8rem', color: '#64748B' }}>Buscando en SALUS...</div>
                                ) : catalogResults.length === 0 ? (
                                    <div style={{ padding: '10px 12px', fontSize: '0.8rem', color: '#64748B' }}>Sin coincidencias en Personal SALUS.</div>
                                ) : (
                                    catalogResults.map(u => {
                                        const yaEsta = activeWhitelistSet.has(u.nombre.toUpperCase());
                                        return (
                                            <button
                                                key={u.salus_personal_id}
                                                type="button"
                                                disabled={yaEsta || savingWhitelist}
                                                onClick={() => handleAddWhitelistUser(u)}
                                                style={{
                                                    width: '100%', textAlign: 'left', padding: '8px 12px',
                                                    border: 'none', borderBottom: '1px solid #F1F5F9',
                                                    background: yaEsta ? '#F8FAFC' : '#FFFFFF',
                                                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                                                    cursor: yaEsta ? 'default' : 'pointer', fontSize: '0.82rem',
                                                    color: yaEsta ? '#94A3B8' : '#0F172A'
                                                }}
                                            >
                                                <span>{u.nombre}</span>
                                                {yaEsta ? (
                                                    <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#059669' }}>Ya incluido</span>
                                                ) : (
                                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.74rem', fontWeight: 700, color: '#003B73' }}>
                                                        <Plus size={13} /> Agregar
                                                    </span>
                                                )}
                                            </button>
                                        );
                                    })
                                )}
                            </div>
                        )}
                    </div>

                    {/* Chips de usuarios activos */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                        {whitelist.map(w => (
                            <span key={w.id} style={{
                                display: 'inline-flex', alignItems: 'center', gap: '6px',
                                padding: '5px 10px', borderRadius: '999px',
                                background: '#EFF6FF', border: '1px solid #BFDBFE',
                                color: '#003B73', fontSize: '0.76rem', fontWeight: 700
                            }}>
                                {w.nombre_salus}
                                <button
                                    type="button"
                                    disabled={savingWhitelist}
                                    onClick={() => handleRemoveWhitelistUser(w)}
                                    title="Quitar de la lista"
                                    style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#DC2626', display: 'flex', padding: 0 }}
                                >
                                    <X size={13} />
                                </button>
                            </span>
                        ))}
                    </div>
                </div>
            )}

            {/* KPIs */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '12px' }}>
                <div style={{ background: '#FFF', borderRadius: '10px', border: '1px solid #E2E8F0', padding: '14px 16px' }}>
                    <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Total Estudios Guardia</div>
                    <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#003B73', marginTop: '4px' }}>{kpis.total.toLocaleString('es-AR')}</div>
                </div>
                <div style={{ background: '#FFF', borderRadius: '10px', border: '1px solid #E2E8F0', padding: '14px 16px' }}>
                    <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#6B21A8', textTransform: 'uppercase' }}>Tomografía (TC)</div>
                    <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#6B21A8', marginTop: '4px' }}>{kpis.tc.toLocaleString('es-AR')}</div>
                </div>
                <div style={{ background: '#FFF', borderRadius: '10px', border: '1px solid #E2E8F0', padding: '14px 16px' }}>
                    <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#0369A1', textTransform: 'uppercase' }}>Radiología (RX)</div>
                    <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#0369A1', marginTop: '4px' }}>{kpis.rx.toLocaleString('es-AR')}</div>
                </div>
                <div style={{ background: '#FFF', borderRadius: '10px', border: '1px solid #E2E8F0', padding: '14px 16px' }}>
                    <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#15803D', textTransform: 'uppercase' }}>Ecografía (ECO)</div>
                    <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#15803D', marginTop: '4px' }}>{kpis.eco.toLocaleString('es-AR')}</div>
                </div>
                <div
                    onClick={() => setSoloOspCobrar(v => !v)}
                    style={{
                        background: kpis.ospPendientes > 0 ? '#FEF2F2' : '#FFFFFF',
                        borderRadius: '10px',
                        border: kpis.ospPendientes > 0 ? '1.5px solid #FCA5A5' : '1px solid #E2E8F0',
                        padding: '14px 16px', cursor: 'pointer'
                    }}
                >
                    <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#991B1B', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '5px' }}>
                        <AlertTriangle size={13} /> OSP sin Coseguro (Cobrar)
                    </div>
                    <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#DC2626', marginTop: '4px' }}>
                        {kpis.ospSinCos.toLocaleString('es-AR')}
                        <span style={{ fontSize: '0.76rem', fontWeight: 600, color: '#991B1B', marginLeft: '6px' }}>
                            ({kpis.ospPendientes} pend.)
                        </span>
                    </div>
                </div>
            </div>

            {/* Buscador + Tabla Planilla */}
            <div style={{ background: '#FFFFFF', borderRadius: '10px', border: '1px solid #E2E8F0', overflow: 'hidden' }}>
                <div style={{
                    padding: '12px 16px', borderBottom: '1px solid #E2E8F0', background: '#F8FAFC',
                    display: 'flex', flexWrap: 'wrap', gap: '10px', justifyContent: 'space-between', alignItems: 'center'
                }}>
                    <div style={{ fontSize: '0.86rem', fontWeight: 800, color: '#003B73' }}>
                        Nómina Guardia DxI · Sede 2 ({filteredRows.length} registros)
                    </div>
                    <div style={{ position: 'relative', width: '320px', maxWidth: '100%' }}>
                        <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#64748B' }} />
                        <input
                            type="text"
                            value={searchText}
                            onChange={(e) => setSearchText(e.target.value)}
                            placeholder="Buscar paciente, DNI, NHC, teléfono, estudio..."
                            style={{ width: '100%', padding: '6px 10px 6px 32px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.8rem' }}
                        />
                    </div>
                </div>

                <div style={{ overflowX: 'auto', maxHeight: '62vh' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.79rem' }}>
                        <thead style={{ position: 'sticky', top: 0, zIndex: 5, background: '#003B73', color: '#FFFFFF' }}>
                            <tr>
                                <th style={{ padding: '9px 10px', textAlign: 'left', whiteSpace: 'nowrap' }}>Fecha / Hora</th>
                                <th style={{ padding: '9px 10px', textAlign: 'center' }}>Mod.</th>
                                <th style={{ padding: '9px 10px', textAlign: 'left' }}>Paciente · DNI / NHC</th>
                                <th style={{ padding: '9px 10px', textAlign: 'left' }}>Teléfonos 1 y 2</th>
                                <th style={{ padding: '9px 10px', textAlign: 'left' }}>Obra Social / Coseguro</th>
                                <th style={{ padding: '9px 10px', textAlign: 'left' }}>Facturación SALUS</th>
                                <th style={{ padding: '9px 10px', textAlign: 'left' }}>Garantías</th>
                                <th style={{ padding: '9px 10px', textAlign: 'left' }}>Estudio</th>
                                <th style={{ padding: '9px 10px', textAlign: 'left' }}>Usuario Creación</th>
                                <th style={{ padding: '9px 10px', textAlign: 'left' }}>Gestión Cobro (Excel)</th>
                            </tr>
                        </thead>
                        <tbody>
                            {loading ? (
                                <tr><td colSpan={10} style={{ padding: '32px', textAlign: 'center', color: '#64748B' }}>Cargando estudios de Guardia DxI...</td></tr>
                            ) : filteredRows.length === 0 ? (
                                <tr><td colSpan={10} style={{ padding: '32px', textAlign: 'center', color: '#64748B' }}>No hay estudios para los filtros seleccionados.</td></tr>
                            ) : (
                                filteredRows.slice(0, 300).map((r) => {
                                    const mod = MODALIDAD_STYLES[r.modalidad] || { bg: '#F1F5F9', color: '#334155', label: r.modalidad };
                                    const gars = getGarantiasForRow(r);
                                    const draftNota = editingNotes[r.salus_visita_id] ?? r.nota_gestion ?? '';
                                    return (
                                        <tr
                                            key={r.salus_visita_id}
                                            style={{
                                                borderBottom: '1px solid #E2E8F0',
                                                background: r.es_osp_sin_coseguro ? '#FEF2F2' : '#FFFFFF',
                                            }}
                                        >
                                            <td style={{ padding: '8px 10px', whiteSpace: 'nowrap', cursor: 'pointer' }} onClick={() => setSelectedRow(r)}>
                                                <div style={{ fontWeight: 700, color: '#0F172A' }}>{r.fecha}</div>
                                                <div style={{ fontSize: '0.73rem', color: '#64748B', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                    {r.hora || '—'}
                                                    {r.es_horario_guardia && (
                                                        <span style={{ background: '#DBEAFE', color: '#1E40AF', padding: '1px 5px', borderRadius: '4px', fontSize: '0.65rem', fontWeight: 700 }}>
                                                            Guardia
                                                        </span>
                                                    )}
                                                </div>
                                            </td>
                                            <td style={{ padding: '8px 10px', textAlign: 'center' }}>
                                                <span style={{ background: mod.bg, color: mod.color, padding: '3px 8px', borderRadius: '6px', fontWeight: 800, fontSize: '0.71rem', whiteSpace: 'nowrap' }}>
                                                    {r.modalidad === 'TOMOGRAFIA' ? 'TC' : r.modalidad === 'RADIOLOGIA' ? 'RX' : 'ECO'}
                                                </span>
                                            </td>
                                            <td style={{ padding: '8px 10px', cursor: 'pointer' }} onClick={() => setSelectedRow(r)}>
                                                <div style={{ fontWeight: 700, color: '#0F172A' }}>{r.paciente}</div>
                                                <div style={{ fontSize: '0.72rem', color: '#64748B' }}>
                                                    DNI: {r.dni || '—'} · NHC: {r.nhc || '—'}
                                                </div>
                                            </td>
                                            <td style={{ padding: '8px 10px', fontSize: '0.74rem', color: '#334155' }}>
                                                <div><strong>T1:</strong> {r.telefono1 || <span style={{ color: '#94A3B8' }}>—</span>}</div>
                                                <div><strong>T2:</strong> {r.telefono2 || <span style={{ color: '#94A3B8' }}>—</span>}</div>
                                            </td>
                                            <td style={{ padding: '8px 10px' }}>
                                                <div style={{ fontWeight: 700, color: '#0F172A' }}>{r.obra_social}</div>
                                                {r.coseguro ? (
                                                    <div style={{ fontSize: '0.72rem', color: '#059669', fontWeight: 600 }}>Coseguro: {r.coseguro}</div>
                                                ) : r.es_osp_sin_coseguro ? (
                                                    <span style={{
                                                        display: 'inline-flex', alignItems: 'center', gap: '4px', marginTop: '3px',
                                                        background: '#DC2626', color: '#FFFFFF', padding: '2px 7px',
                                                        borderRadius: '6px', fontSize: '0.68rem', fontWeight: 800
                                                    }}>
                                                        <AlertTriangle size={11} /> COBRAR · SIN COSEGURO
                                                    </span>
                                                ) : (
                                                    <div style={{ fontSize: '0.71rem', color: '#94A3B8' }}>Sin coseguro</div>
                                                )}
                                            </td>
                                            <td style={{ padding: '8px 10px', cursor: 'pointer' }} onClick={() => setSelectedRow(r)}>
                                                {(() => {
                                                    const fm = getFacturaSalusMeta(r);
                                                    const firstFact = Array.isArray(r.facturas_json) && r.facturas_json[0];
                                                    return (
                                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', alignItems: 'flex-start' }}>
                                                            <span style={{
                                                                display: 'inline-flex', alignItems: 'center', gap: '4px',
                                                                background: fm.bg, color: fm.color, border: `1px solid ${fm.border}`,
                                                                padding: '2px 7px', borderRadius: '6px', fontSize: '0.71rem', fontWeight: 800,
                                                                whiteSpace: 'nowrap',
                                                            }}>
                                                                <Receipt size={11} /> {fm.label}
                                                            </span>
                                                            {fm.sub && (
                                                                <span style={{ fontSize: '0.67rem', color: '#475569', fontWeight: 600 }}>
                                                                    {fm.sub}{firstFact?.numero_factura ? ` · N° ${firstFact.numero_factura}` : ''}
                                                                </span>
                                                            )}
                                                        </div>
                                                    );
                                                })()}
                                            </td>
                                            <td style={{ padding: '8px 10px', fontSize: '0.73rem' }}>
                                                {gars.length > 0 ? (
                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', alignItems: 'flex-start' }}>
                                                        {gars.slice(0, 2).map((g) => {
                                                            const st = getGarantiaBadgeStyle(g.garantia_estado);
                                                            return (
                                                                <button
                                                                    key={g.id}
                                                                    type="button"
                                                                    onClick={(e) => openGarantiaModal(g, e)}
                                                                    title={`Admisión ${g.numero_admision || '—'} · ${g.garantia_ubicacion || 'Sin ubicación'} · Clic para gestionar en Garantías`}
                                                                    style={{
                                                                        display: 'inline-flex', alignItems: 'center', gap: '4px',
                                                                        background: st.bg, color: st.color, border: `1px solid ${st.border}`,
                                                                        padding: '2px 7px', borderRadius: '6px', fontWeight: 700,
                                                                        fontSize: '0.71rem', cursor: 'pointer', textAlign: 'left',
                                                                    }}
                                                                >
                                                                    <ShieldCheck size={11} />
                                                                    <span>{g.garantia_estado}{g.garantia_ubicacion ? ` · ${g.garantia_ubicacion}` : ''}</span>
                                                                </button>
                                                            );
                                                        })}
                                                        {gars.length > 2 && (
                                                            <span style={{ fontSize: '0.66rem', color: '#0369A1', fontWeight: 700 }}>
                                                                +{gars.length - 2} más en Garantías
                                                            </span>
                                                        )}
                                                    </div>
                                                ) : <span style={{ color: '#94A3B8' }}>Sin garantía</span>}
                                            </td>
                                            <td style={{ padding: '8px 10px', maxWidth: '220px' }}>
                                                <div style={{ fontWeight: 600, color: '#0F172A' }}>{r.estudio}</div>
                                                {r.codigo_estudio && <span style={{ fontSize: '0.7rem', color: '#0369A1', fontWeight: 700 }}>Cód: {r.codigo_estudio}</span>}
                                            </td>
                                            <td style={{ padding: '8px 10px', fontSize: '0.74rem', fontWeight: 600, color: '#334155' }}>
                                                {r.usuario_creacion || '—'}
                                            </td>
                                            <td style={{ padding: '8px 10px', minWidth: '210px' }}>
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                                    <select
                                                        value={r.estado_cobro}
                                                        onChange={(e) => handleInlineGestionChange(r, e.target.value, draftNota)}
                                                        disabled={savingId === r.salus_visita_id}
                                                        style={{
                                                            padding: '4px 6px', borderRadius: '6px', border: '1px solid #CBD5E1',
                                                            fontSize: '0.74rem', fontWeight: 700,
                                                            background: r.estado_cobro === 'Cobrado' ? '#ECFDF5' : r.es_osp_sin_coseguro ? '#FFF7ED' : '#FFFFFF',
                                                            color: r.estado_cobro === 'Cobrado' ? '#065F46' : '#0F172A'
                                                        }}
                                                    >
                                                        {ESTADOS_COBRO.map(ec => <option key={ec} value={ec}>{ec}</option>)}
                                                    </select>
                                                    <div style={{ display: 'flex', gap: '4px' }}>
                                                        <input
                                                            type="text"
                                                            value={draftNota}
                                                            onChange={(e) => setEditingNotes(prev => ({ ...prev, [r.salus_visita_id]: e.target.value }))}
                                                            onBlur={() => {
                                                                if ((editingNotes[r.salus_visita_id] ?? r.nota_gestion ?? '') !== (r.nota_gestion ?? '')) {
                                                                    handleInlineGestionChange(r, r.estado_cobro, draftNota);
                                                                }
                                                            }}
                                                            placeholder="Nota rápida..."
                                                            style={{ flex: 1, padding: '3px 6px', borderRadius: '6px', border: '1px solid #E2E8F0', fontSize: '0.72rem' }}
                                                        />
                                                    </div>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>
                {filteredRows.length > 300 && (
                    <div style={{ padding: '8px 16px', background: '#F8FAFC', borderTop: '1px solid #E2E8F0', fontSize: '0.75rem', color: '#64748B' }}>
                        Mostrando primeros 300 de {filteredRows.length} registros. Usá los filtros o <strong>Exportar Excel</strong> para descargar la nómina completa.
                    </div>
                )}
            </div>

            {/* Modal Detalle Paciente DxI */}
            {selectedRow && (
                <div onClick={() => setSelectedRow(null)} style={{
                    position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', zIndex: 1000,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px'
                }}>
                    <div onClick={e => e.stopPropagation()} style={{
                        background: '#FFFFFF', borderRadius: '12px', width: '100%', maxWidth: '640px', maxHeight: '90vh',
                        boxShadow: '0 20px 45px rgba(15,23,42,0.2)', overflow: 'hidden', display: 'flex', flexDirection: 'column'
                    }}>
                        <div style={{ background: '#003B73', color: '#FFFFFF', padding: '14px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
                            <div>
                                <div style={{ fontWeight: 800, fontSize: '1rem' }}>{selectedRow.paciente}</div>
                                <div style={{ fontSize: '0.76rem', opacity: 0.85 }}>DNI: {selectedRow.dni || '—'} · NHC: {selectedRow.nhc || '—'} · {selectedRow.fecha} {selectedRow.hora}</div>
                            </div>
                            <button type="button" onClick={() => setSelectedRow(null)} style={{ border: 'none', background: 'transparent', color: '#FFF', cursor: 'pointer' }}>
                                <X size={20} />
                            </button>
                        </div>
                        <div style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '0.84rem', overflowY: 'auto' }}>
                            {selectedRow.es_osp_sin_coseguro && (
                                (selectedRow.estado_factura_salus === 'COBRADO' || selectedRow.estado_factura_salus === 'SOLO_COBRO') ? (
                                    <div style={{ background: '#ECFDF5', border: '1px solid #A7F3D0', color: '#065F46', padding: '10px 12px', borderRadius: '8px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
                                        <CheckCircle2 size={18} />
                                        OSP sin Coseguro — COBRADO EN SALUS ({formatARS(selectedRow.total_cobrado)})
                                    </div>
                                ) : (
                                    <div style={{ background: '#FEF2F2', border: '1px solid #FCA5A5', color: '#991B1B', padding: '10px 12px', borderRadius: '8px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
                                        <AlertTriangle size={18} />
                                        Paciente con Obra Social Provincia SIN Coseguro/Mutua — Corresponde COBRAR.
                                    </div>
                                )
                            )}
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                                <div><strong>Teléfono 1:</strong> {selectedRow.telefono1 || 'No registrado'}</div>
                                <div><strong>Teléfono 2:</strong> {selectedRow.telefono2 || 'No registrado'}</div>
                                <div><strong>Obra Social:</strong> {selectedRow.obra_social}</div>
                                <div><strong>Coseguro:</strong> {selectedRow.coseguro || 'Sin coseguro'}</div>
                                <div><strong>Estudio:</strong> {selectedRow.estudio}</div>
                                <div><strong>Código:</strong> {selectedRow.codigo_estudio || '—'}</div>
                                <div><strong>Usuario Creación:</strong> {selectedRow.usuario_creacion || '—'}</div>
                                <div><strong>Solicitante:</strong> {selectedRow.solicitante || '—'}</div>
                            </div>

                            {/* Facturas y Cobros asociados en SALUS */}
                            <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '10px', padding: '12px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px', gap: '8px' }}>
                                    <strong style={{ color: '#003B73', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                        <Receipt size={15} /> Facturas y Cobros en SALUS (ventana del estudio)
                                    </strong>
                                    {(() => {
                                        const fm = getFacturaSalusMeta(selectedRow);
                                        return (
                                            <span style={{
                                                background: fm.bg, color: fm.color, border: `1px solid ${fm.border}`,
                                                padding: '2px 8px', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 800,
                                            }}>
                                                {fm.label}
                                            </span>
                                        );
                                    })()}
                                </div>

                                {Array.isArray(selectedRow.facturas_json) && selectedRow.facturas_json.length > 0 ? (
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                        {selectedRow.facturas_json.map((f, idx) => {
                                            const fKey = `${f.id_factura || f.numero_factura || idx}`;
                                            const isExp = expandedDxiFacturaKey === fKey;
                                            const conceptos = Array.isArray(f.conceptos) ? f.conceptos : [];
                                            return (
                                                <div key={fKey} style={{
                                                    background: '#FFFFFF', border: isExp ? '1.5px solid #93C5FD' : '1px solid #E2E8F0',
                                                    borderRadius: '8px', overflow: 'hidden',
                                                }}>
                                                    <div
                                                        onClick={() => setExpandedDxiFacturaKey(prev => prev === fKey ? null : fKey)}
                                                        title="Clic para ver todos los conceptos facturados"
                                                        style={{
                                                            padding: '8px 10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                                                            gap: '10px', flexWrap: 'wrap', cursor: 'pointer',
                                                            background: isExp ? '#EFF6FF' : '#FFFFFF',
                                                        }}
                                                    >
                                                        <div>
                                                            <div style={{ fontWeight: 800, color: '#003B73', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                                                                {isExp ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                                                <span>Factura N° {f.numero_factura || f.id_factura}</span>
                                                                <span style={{ fontWeight: 600, color: '#64748B', fontSize: '0.74rem' }}>({f.fecha})</span>
                                                                {conceptos.length > 0 && (
                                                                    <span style={{
                                                                        fontSize: '0.65rem', fontWeight: 700,
                                                                        background: '#DBEAFE', color: '#1D4ED8',
                                                                        padding: '1px 6px', borderRadius: '999px',
                                                                    }}>
                                                                        {conceptos.length} ítem{conceptos.length !== 1 ? 's' : ''}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div style={{ fontSize: '0.72rem', color: '#475569', marginTop: '2px', paddingLeft: '19px' }}>
                                                                {f.forma_pago ? `Pago: ${f.forma_pago}` : 'Sin forma de pago'}
                                                                {f.usuario ? ` · Cajero: ${f.usuario}` : ''}
                                                            </div>
                                                        </div>
                                                        <div style={{ textAlign: 'right' }}>
                                                            <div style={{ fontSize: '0.82rem', fontWeight: 800, color: Number(f.deuda) > 0 ? '#DC2626' : '#059669' }}>
                                                                Cobrado: {formatARS(f.cobrado)} / {formatARS(f.total)}
                                                            </div>
                                                            {Number(f.deuda) > 0 && (
                                                                <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#DC2626' }}>
                                                                    Deuda pendiente: {formatARS(f.deuda)}
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>

                                                    {isExp && (
                                                        <div style={{ padding: '8px 10px', background: '#F8FAFC', borderTop: '1px dashed #BFDBFE' }}>
                                                            {conceptos.length === 0 ? (
                                                                <div style={{ fontSize: '0.74rem', color: '#64748B' }}>
                                                                    Sin conceptos detallados para esta factura.
                                                                </div>
                                                            ) : (
                                                                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.73rem', background: '#FFFFFF', border: '1px solid #E2E8F0' }}>
                                                                    <thead style={{ background: '#EFF6FF', color: '#003B73' }}>
                                                                        <tr>
                                                                            <th style={{ padding: '5px 7px', textAlign: 'left' }}>Concepto / Práctica</th>
                                                                            <th style={{ padding: '5px 7px', textAlign: 'center' }}>Cant.</th>
                                                                            <th style={{ padding: '5px 7px', textAlign: 'right' }}>P. Unit.</th>
                                                                            <th style={{ padding: '5px 7px', textAlign: 'right' }}>Subtotal</th>
                                                                        </tr>
                                                                    </thead>
                                                                    <tbody>
                                                                        {conceptos.map((c, cIdx) => (
                                                                            <tr key={cIdx} style={{ borderTop: '1px solid #F1F5F9' }}>
                                                                                <td style={{ padding: '5px 7px', fontWeight: 600, color: '#0F172A' }}>
                                                                                    {c.codigo ? <span style={{ color: '#64748B', marginRight: '4px' }}>[{c.codigo}]</span> : null}
                                                                                    {c.descripcion}
                                                                                    {(c.familia || c.servicio) && (
                                                                                        <div style={{ fontSize: '0.67rem', color: '#64748B', fontWeight: 500 }}>
                                                                                            {[c.familia, c.servicio].filter(Boolean).join(' · ')}
                                                                                        </div>
                                                                                    )}
                                                                                </td>
                                                                                <td style={{ padding: '5px 7px', textAlign: 'center', fontWeight: 700 }}>{c.cantidad}</td>
                                                                                <td style={{ padding: '5px 7px', textAlign: 'right' }}>{formatARS(c.unitario)}</td>
                                                                                <td style={{ padding: '5px 7px', textAlign: 'right', fontWeight: 700 }}>{formatARS(c.total)}</td>
                                                                            </tr>
                                                                        ))}
                                                                    </tbody>
                                                                </table>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <div style={{ fontSize: '0.78rem', color: '#64748B' }}>
                                        Sin facturas emitidas a nombre de este DNI en la fecha del estudio.
                                    </div>
                                )}

                                {Array.isArray(selectedRow.cobros_json) && selectedRow.cobros_json.length > 0 && (
                                    <div style={{ marginTop: '10px', paddingTop: '8px', borderTop: '1px dashed #CBD5E1' }}>
                                        <div style={{ fontSize: '0.73rem', fontWeight: 700, color: '#0F766E', marginBottom: '5px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                                            <Wallet size={13} /> Movimientos en Caja SALUS ({selectedRow.cobros_json.length})
                                        </div>
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                            {selectedRow.cobros_json.map((c, idx) => (
                                                <div key={c.id_cobro || idx} style={{
                                                    display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px',
                                                    background: '#FFFFFF', border: '1px solid #CCFBF1', borderRadius: '6px', padding: '5px 8px', fontSize: '0.74rem',
                                                }}>
                                                    <span style={{ color: '#334155' }}>
                                                        <strong>{c.fecha}</strong> · {c.tipo_cobro || 'Cobro'} ({c.forma_pago || '—'})
                                                        {c.usuario ? ` · ${c.usuario}` : ''}
                                                    </span>
                                                    <strong style={{ color: '#0F766E', whiteSpace: 'nowrap' }}>{formatARS(c.importe)}</strong>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                            <div>
                                <strong>Garantías registradas (Módulo Garantías):</strong>
                                <div style={{ marginTop: '6px', display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                                    {getGarantiasForRow(selectedRow).length > 0 ? (
                                        getGarantiasForRow(selectedRow).map((g) => {
                                            const st = getGarantiaBadgeStyle(g.garantia_estado);
                                            return (
                                                <button
                                                    key={g.id}
                                                    type="button"
                                                    onClick={(e) => openGarantiaModal(g, e)}
                                                    style={{
                                                        background: st.bg, color: st.color, border: `1px solid ${st.border}`,
                                                        padding: '4px 9px', borderRadius: '6px', fontSize: '0.78rem', fontWeight: 700,
                                                        cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px',
                                                    }}
                                                >
                                                    <ShieldCheck size={13} />
                                                    {g.garantia_estado} {g.garantia_ubicacion ? `· ${g.garantia_ubicacion}` : ''} {g.numero_admision ? `(Adm ${g.numero_admision})` : `(${g.fecha_ingreso || '—'})`}
                                                </button>
                                            );
                                        })
                                    ) : (
                                        <span style={{ color: '#64748B' }}>Sin garantías vinculadas.</span>
                                    )}
                                </div>
                            </div>
                            {selectedRow.comentarios && (
                                <div style={{ background: '#F8FAFC', padding: '10px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                    <strong>Comentarios SALUS:</strong>
                                    <div style={{ marginTop: '4px', color: '#334155', whiteSpace: 'pre-wrap' }}>{selectedRow.comentarios}</div>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Modal Gestión de Garantía (conectado directamente a garantiasService / altas_administrativas) */}
            {selectedGarantia && (
                <div onClick={() => setSelectedGarantia(null)} style={{
                    position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.52)', zIndex: 1100,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px'
                }}>
                    <div onClick={e => e.stopPropagation()} style={{
                        background: '#FFFFFF', borderRadius: '12px', width: '100%', maxWidth: '560px',
                        boxShadow: '0 24px 50px rgba(15,23,42,0.28)', overflow: 'hidden'
                    }}>
                        <div style={{ background: '#003B73', color: '#FFFFFF', padding: '14px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div>
                                <div style={{ fontWeight: 800, fontSize: '0.98rem', display: 'flex', alignItems: 'center', gap: '7px' }}>
                                    <ShieldCheck size={18} /> Garantía Vinculada · {selectedGarantia.paciente}
                                </div>
                                <div style={{ fontSize: '0.75rem', opacity: 0.88 }}>
                                    Admisión: {selectedGarantia.numero_admision || '—'} · Ingreso: {selectedGarantia.fecha_ingreso || '—'} · Ubicación: {selectedGarantia.garantia_ubicacion || '—'}
                                </div>
                            </div>
                            <button type="button" onClick={() => setSelectedGarantia(null)} style={{ border: 'none', background: 'transparent', color: '#FFF', cursor: 'pointer' }}>
                                <X size={20} />
                            </button>
                        </div>
                        <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '14px', fontSize: '0.82rem' }}>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center', justifyContent: 'space-between', background: '#F8FAFC', padding: '12px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                <div>
                                    <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Estado en Módulo de Garantías</div>
                                    <select
                                        value={selectedGarantia.garantia_estado || 'Pendiente'}
                                        disabled={savingGarantia}
                                        onChange={(e) => handleChangeGarantiaEstado(selectedGarantia, e.target.value)}
                                        style={{ marginTop: '4px', padding: '6px 10px', borderRadius: '7px', border: '1.5px solid #0284C7', fontWeight: 700, fontSize: '0.8rem', background: '#FFFFFF', color: '#003B73' }}
                                    >
                                        {GARANTIA_ESTADOS.map(st => <option key={st} value={st}>{st}</option>)}
                                    </select>
                                </div>
                                <a
                                    href="/recepcion/garantias"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    style={{
                                        display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '7px 12px',
                                        borderRadius: '8px', border: '1px solid #003B73', background: '#EFF6FF',
                                        color: '#003B73', fontWeight: 700, fontSize: '0.76rem', textDecoration: 'none',
                                    }}
                                >
                                    <ExternalLink size={13} /> Abrir Módulo Garantías
                                </a>
                            </div>

                            <div>
                                <div style={{ fontWeight: 800, color: '#003B73', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                    <History size={15} /> Historial de Movimientos ({garantiaHistorial.length})
                                </div>
                                {loadingGarHist ? (
                                    <div style={{ color: '#64748B', fontSize: '0.78rem' }}>Cargando trazabilidad...</div>
                                ) : garantiaHistorial.length === 0 ? (
                                    <div style={{ color: '#64748B', fontSize: '0.78rem' }}>Sin movimientos registrados en el historial.</div>
                                ) : (
                                    <div style={{ maxHeight: '220px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                        {garantiaHistorial.map(h => (
                                            <div key={h.id} style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '7px', padding: '8px 10px', fontSize: '0.75rem' }}>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, color: '#0F172A' }}>
                                                    <span>{h.tipo_movimiento} ({h.estado_vigente})</span>
                                                    <span style={{ color: '#64748B', fontWeight: 600 }}>
                                                        {h.fecha_movimiento ? new Date(h.fecha_movimiento).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'}
                                                    </span>
                                                </div>
                                                <div style={{ color: '#475569', marginTop: '2px' }}>
                                                    {h.origen} → {h.destino} · Por: <strong>{h.usuario || 'Sistema'}</strong>
                                                    {h.observaciones ? ` · ${h.observaciones}` : ''}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
