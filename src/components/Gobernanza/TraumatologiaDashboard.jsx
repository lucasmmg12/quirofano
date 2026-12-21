import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
    Activity, AlertTriangle, BarChart3, Bone, Calendar, CheckCircle2,
    ChevronDown, ChevronRight, Download, Edit3, RefreshCw, Save, Search,
    Stethoscope, Target, TrendingUp, Users, X
} from 'lucide-react';
import {
    ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis,
    CartesianGrid, Tooltip, Legend, BarChart
} from 'recharts';
import {
    fetchServicioProduccionMensual,
    fetchServicioProcedimientosDetalle,
    isAsistenciaPresenteValida,
    fetchServicioFranjasConfig,
    upsertServicioFranjaConfig,
    fetchServicioSurgeries,
    isSurgerySuspended,
    isTraumaSurgery,
    matchProviderName,
    getMonthListBetween,
    exportServicioExcel,
} from '../../services/gobServiciosClinicosService';

const NAVY = '#003B73';
const TOOLTIP_STYLE = {
    backgroundColor: '#FFFFFF',
    border: '1px solid #CBD5E1',
    borderRadius: '10px',
    boxShadow: '0 8px 20px rgba(15, 23, 42, 0.08)',
    fontSize: '0.78rem',
};

const MONTHS_ES_SHORT = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const formatYmLabel = (ym) => {
    const [y, m] = String(ym || '').split('-');
    const idx = Number(m) - 1;
    if (!y || idx < 0 || idx > 11) return ym;
    return `${MONTHS_ES_SHORT[idx]} ${y.slice(2)}`;
};

const VALID_TABS = ['resumen', 'prestadores', 'indicadores'];

function KpiCard({ label, value, sub, badge, badgeBg = '#EFF6FF', badgeColor = NAVY, accent = NAVY, active = false, onClick }) {
    return (
        <button
            type="button"
            onClick={onClick}
            title={active ? 'Clic para quitar filtro' : `Clic para filtrar por ${label}`}
            style={{
                background: active ? '#F8FAFF' : '#FFFFFF',
                border: active ? `2px solid ${accent}` : '1px solid #E2E8F0',
                borderTop: `3px solid ${accent}`,
                borderRadius: '10px',
                padding: '14px 16px',
                boxShadow: active ? `0 6px 16px -4px ${accent}33` : '0 1px 3px rgba(15, 23, 42, 0.04)',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
                textAlign: 'left',
                cursor: onClick ? 'pointer' : 'default',
                transition: 'all 0.16s ease',
                transform: active ? 'translateY(-1px)' : 'none',
                width: '100%',
            }}
        >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', width: '100%' }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: active ? accent : '#64748B', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                    {label}
                </span>
                {active ? (
                    <span style={{
                        fontSize: '0.66rem', fontWeight: 800, padding: '2px 8px',
                        borderRadius: '999px', background: accent, color: '#FFFFFF', whiteSpace: 'nowrap'
                    }}>
                        ✓ Filtrado
                    </span>
                ) : badge && (
                    <span style={{
                        fontSize: '0.68rem', fontWeight: 700, padding: '2px 8px',
                        borderRadius: '999px', background: badgeBg, color: badgeColor, whiteSpace: 'nowrap'
                    }}>
                        {badge}
                    </span>
                )}
            </div>
            <div style={{ fontSize: '1.55rem', fontWeight: 800, color: '#0F172A', lineHeight: 1.15 }}>
                {value}
            </div>
            {sub && <div style={{ fontSize: '0.73rem', color: '#64748B' }}>{sub}</div>}
        </button>
    );
}

export default function TraumatologiaDashboard({
    fechaDesde,
    fechaHasta,
    currentTab,
    onTabChange,
    addToast,
}) {
    const [activeTab, setActiveTab] = useState(() =>
        VALID_TABS.includes(String(currentTab || '').toLowerCase()) ? String(currentTab).toLowerCase() : 'resumen'
    );
    const [loading, setLoading] = useState(true);
    const [prodRows, setProdRows] = useState([]);
    const [franjasRows, setFranjasRows] = useState([]);
    const [surgeriesRows, setSurgeriesRows] = useState([]);
    const [searchPrestador, setSearchPrestador] = useState('');
    const [expandedPrestador, setExpandedPrestador] = useState(null);
    const [editingFranja, setEditingFranja] = useState(null); // { prestador, val }
    const [savingFranja, setSavingFranja] = useState(false);
    const [selectedKpiFilter, setSelectedKpiFilter] = useState(null); // null | 'CONSULTAS' | 'CIRUGIAS' | 'CONVERSION' | 'FRANJAS' | 'AUSENTISMO'

    const toggleKpiFilter = (key) => setSelectedKpiFilter(prev => (prev === key ? null : key));

    useEffect(() => {
        if (currentTab && VALID_TABS.includes(String(currentTab).toLowerCase())) {
            setActiveTab(String(currentTab).toLowerCase());
        }
    }, [currentTab]);

    const handleSelectTab = (t) => {
        setActiveTab(t);
        if (onTabChange) onTabChange(t);
    };

    const effectiveDesde = fechaDesde || '2025-11-01';
    const effectiveHasta = fechaHasta || new Date().toISOString().slice(0, 10);

    const loadAll = useCallback(async () => {
        setLoading(true);
        try {
            const [prod, franjas, surgs] = await Promise.all([
                fetchServicioProduccionMensual('TRAUMATOLOGIA', effectiveDesde, effectiveHasta),
                fetchServicioFranjasConfig('TRAUMATOLOGIA'),
                fetchServicioSurgeries(effectiveDesde, effectiveHasta),
            ]);
            setProdRows(prod);
            setFranjasRows(franjas);
            setSurgeriesRows(surgs);
        } catch (err) {
            console.error('[TraumatologiaDashboard] Error cargando datos:', err);
            addToast?.('Error al cargar datos de Traumatología: ' + err.message, 'error');
        } finally {
            setLoading(false);
        }
    }, [effectiveDesde, effectiveHasta, addToast]);

    useEffect(() => {
        loadAll();
    }, [loadAll]);

    const monthsList = useMemo(() => getMonthListBetween(effectiveDesde, effectiveHasta), [effectiveDesde, effectiveHasta]);
    const monthsCount = Math.max(1, monthsList.length);

    // Compilación integral (Consultas, Cirugías, Conversión, Franjas, Derivaciones RX/TAC/Kinesio)
    const analytics = useMemo(() => {
        const franjasMap = new Map();
        for (const f of franjasRows) {
            franjasMap.set(String(f.prestador || '').trim().toUpperCase(), Number(f.franjas_semanales) || 0);
        }

        const providerMap = new Map();
        const monthlyMap = new Map();
        const monthsSet = new Set(monthsList);
        for (const ym of monthsList) {
            monthlyMap.set(ym, { ym, label: formatYmLabel(ym), consultas: 0, presente: 0, sobreturno: 0, ausentes: 0, cirugias: 0, suspendidas: 0, rx: 0, tac: 0, kinesio: 0 });
        }

        const ensureProvider = (name) => {
            const k = String(name || 'SIN PRESTADOR').trim().toUpperCase();
            if (!providerMap.has(k)) {
                providerMap.set(k, {
                    prestador: k,
                    consultas: 0,
                    presente: 0,
                    sobreturno: 0,
                    ausentes: 0,
                    cirugias: 0,
                    cirugiasSusp: 0,
                    rx: 0,
                    tac: 0,
                    kinesio: 0,
                    sedes: new Set(),
                    byMonth: new Map(),
                });
            }
            return providerMap.get(k);
        };

        for (const r of prodRows) {
            const ym = String(r.anio_mes || '').slice(0, 7);
            if (!monthsSet.has(ym)) continue;
            const p = ensureProvider(r.prestador);
            if (r.sede) p.sedes.add(r.sede);
            const mBucket = monthlyMap.get(ym);

            if (!p.byMonth.has(ym)) p.byMonth.set(ym, { ym, consultas: 0, cirugias: 0, rx: 0, tac: 0, kinesio: 0 });
            const pm = p.byMonth.get(ym);

            const asist = (Number(r.asistidos_presente) || 0) + (Number(r.asistidos_sobreturno) || 0);
            if (r.categoria === 'CONSULTA') {
                p.consultas += asist;
                p.presente += Number(r.asistidos_presente) || 0;
                p.sobreturno += Number(r.asistidos_sobreturno) || 0;
                p.ausentes += Number(r.ausentes) || 0;
                mBucket.consultas += asist;
                mBucket.presente += Number(r.asistidos_presente) || 0;
                mBucket.sobreturno += Number(r.asistidos_sobreturno) || 0;
                mBucket.ausentes += Number(r.ausentes) || 0;
                pm.consultas += asist;
            } else if (r.categoria === 'RX_DERIVADA') {
                p.rx += asist;
                mBucket.rx += asist;
                pm.rx += asist;
            } else if (r.categoria === 'TAC_DERIVADA') {
                p.tac += asist;
                mBucket.tac += asist;
                pm.tac += asist;
            } else if (r.categoria === 'KINESIO_DERIVADA') {
                p.kinesio += asist;
                mBucket.kinesio += asist;
                pm.kinesio += asist;
            }
        }

        // Cruzar cirugías traumatológicas desde `surgeries`
        const knownProviders = Array.from(providerMap.keys());
        let totalCxReal = 0;
        let totalCxSusp = 0;

        for (const s of surgeriesRows) {
            if (!isTraumaSurgery(s, knownProviders)) continue;
            const ym = String(s.fecha_cirugia || '').slice(0, 7);
            if (!monthsSet.has(ym)) continue;
            const susp = isSurgerySuspended(s);
            const matched = matchProviderName(s.medico, knownProviders);
            const targetKey = matched || String(s.medico || 'OTROS TRAUMATOLOGOS').trim().toUpperCase();
            const p = ensureProvider(targetKey);
            if (!p.byMonth.has(ym)) p.byMonth.set(ym, { ym, consultas: 0, cirugias: 0, rx: 0, tac: 0, kinesio: 0 });
            const pm = p.byMonth.get(ym);
            const mBucket = monthlyMap.get(ym);

            if (susp) {
                totalCxSusp++;
                p.cirugiasSusp++;
                if (mBucket) mBucket.suspendidas++;
            } else {
                totalCxReal++;
                p.cirugias++;
                pm.cirugias++;
                if (mBucket) mBucket.cirugias++;
            }
        }

        const totalConsultas = Array.from(providerMap.values()).reduce((acc, p) => acc + p.consultas, 0);
        const totalPresente = Array.from(providerMap.values()).reduce((acc, p) => acc + p.presente, 0);
        const totalSobreturno = Array.from(providerMap.values()).reduce((acc, p) => acc + p.sobreturno, 0);
        const totalAusentes = Array.from(providerMap.values()).reduce((acc, p) => acc + p.ausentes, 0);
        const totalRx = Array.from(providerMap.values()).reduce((acc, p) => acc + p.rx, 0);
        const totalTac = Array.from(providerMap.values()).reduce((acc, p) => acc + p.tac, 0);
        const totalKinesio = Array.from(providerMap.values()).reduce((acc, p) => acc + p.kinesio, 0);

        const convGeneral = totalConsultas > 0 ? (totalCxReal / totalConsultas) * 100 : 0;
        const tasaAusentismo = (totalConsultas + totalAusentes) > 0 ? (totalAusentes / (totalConsultas + totalAusentes)) * 100 : 0;
        const tasaSobreturno = totalConsultas > 0 ? (totalSobreturno / totalConsultas) * 100 : 0;
        const tasaSuspension = (totalCxReal + totalCxSusp) > 0 ? (totalCxSusp / (totalCxReal + totalCxSusp)) * 100 : 0;

        let totalFranjas = 0;
        const prestadores = Array.from(providerMap.values())
            .filter(p => p.consultas > 0 || p.cirugias > 0)
            .map(p => {
                // Buscar franja en config (exacto o por match)
                let franjas = franjasMap.get(p.prestador) || 0;
                if (!franjas) {
                    const matchedFranjaKey = matchProviderName(p.prestador, Array.from(franjasMap.keys()));
                    if (matchedFranjaKey) franjas = franjasMap.get(matchedFranjaKey) || 0;
                }
                totalFranjas += franjas;

                const pctConsultas = totalConsultas > 0 ? (p.consultas / totalConsultas) * 100 : 0;
                const pctCirugias = totalCxReal > 0 ? (p.cirugias / totalCxReal) * 100 : 0;
                const conversion = p.consultas > 0 ? (p.cirugias / p.consultas) * 100 : 0;
                const brecha = pctConsultas - pctCirugias;
                const consultasMes = p.consultas / monthsCount;
                const cirugiasMes = p.cirugias / monthsCount;
                const consultasFranjaMes = franjas > 0 ? consultasMes / franjas : null;
                const ausentismoPct = (p.consultas + p.ausentes) > 0 ? (p.ausentes / (p.consultas + p.ausentes)) * 100 : 0;
                const rxCada100 = p.consultas > 0 ? (p.rx / p.consultas) * 100 : 0;
                const tacCada100 = p.consultas > 0 ? (p.tac / p.consultas) * 100 : 0;
                const kineCada100 = p.consultas > 0 ? (p.kinesio / p.consultas) * 100 : 0;

                // Alertas automáticas (réplica exacta del Excel de Traumatología)
                let alerta = '';
                let alertaTipo = 'ok';
                if (p.consultas >= 30 && p.cirugias === 0) {
                    alerta = 'Sin cirugías registradas';
                    alertaTipo = 'danger';
                } else if (p.consultas >= 30 && conversion < convGeneral) {
                    alerta = 'Conversión bajo promedio';
                    alertaTipo = 'warning';
                } else if (ausentismoPct > 15 && p.consultas >= 30) {
                    alerta = 'Ausentismo > 15%';
                    alertaTipo = 'warning';
                }

                return {
                    ...p,
                    sedesLabel: Array.from(p.sedes).join(' · ') || '—',
                    franjas,
                    pctConsultas,
                    pctCirugias,
                    conversion,
                    brecha,
                    consultasMes,
                    cirugiasMes,
                    consultasFranjaMes,
                    ausentismoPct,
                    rxCada100,
                    tacCada100,
                    kineCada100,
                    alerta,
                    alertaTipo,
                    monthlySeries: Array.from(p.byMonth.values()).sort((a, b) => a.ym.localeCompare(b.ym)),
                };
            })
            .sort((a, b) => b.consultas - a.consultas);

        const monthlySeries = Array.from(monthlyMap.values()).sort((a, b) => a.ym.localeCompare(b.ym));
        const topConsultas = prestadores[0] || null;
        const topCirugias = [...prestadores].sort((a, b) => b.cirugias - a.cirugias)[0] || null;
        const sinCirugias = prestadores.filter(p => p.consultas >= 30 && p.cirugias === 0);

        const consultasMesProm = totalConsultas / monthsCount;
        const cirugiasMesProm = totalCxReal / monthsCount;
        const consultasPorFranjaMes = totalFranjas > 0 ? consultasMesProm / totalFranjas : null;

        return {
            totalConsultas,
            totalPresente,
            totalSobreturno,
            totalAusentes,
            totalCxReal,
            totalCxSusp,
            totalRx,
            totalTac,
            totalKinesio,
            totalFranjas,
            convGeneral,
            tasaAusentismo,
            tasaSobreturno,
            tasaSuspension,
            consultasMesProm,
            cirugiasMesProm,
            consultasPorFranjaMes,
            rxCada100: totalConsultas > 0 ? (totalRx / totalConsultas) * 100 : 0,
            tacCada100: totalConsultas > 0 ? (totalTac / totalConsultas) * 100 : 0,
            kineCada100: totalConsultas > 0 ? (totalKinesio / totalConsultas) * 100 : 0,
            prestadores,
            monthlySeries,
            topConsultas,
            topCirugias,
            sinCirugias,
        };
    }, [prodRows, franjasRows, surgeriesRows, monthsList, monthsCount]);

    const filteredPrestadores = useMemo(() => {
        if (!searchPrestador.trim()) return analytics.prestadores;
        const q = searchPrestador.trim().toUpperCase();
        return analytics.prestadores.filter(p => p.prestador.includes(q) || p.sedesLabel.includes(q));
    }, [analytics.prestadores, searchPrestador]);

    const handleSaveFranja = async (prestador, val) => {
        setSavingFranja(true);
        try {
            await upsertServicioFranjaConfig({
                servicio: 'TRAUMATOLOGIA',
                prestador,
                franjas_semanales: Number(val) || 0,
            });
            addToast?.(`Franjas actualizadas para ${prestador}`, 'success');
            setEditingFranja(null);
            await loadAll();
        } catch (err) {
            addToast?.('Error al guardar franja: ' + err.message, 'error');
        } finally {
            setSavingFranja(false);
        }
    };

    const indicadoresMatriz = useMemo(() => ([
        { cat: 'Producción ambulatoria', ind: 'Consultas totales del período', formula: 'Turnos Presente + Sobreturno', fuente: 'SALUS (VLISE_Visitas)', actual: analytics.totalConsultas.toLocaleString('es-AR'), objetivo: 'Tendencia creciente trimestral', ok: analytics.totalConsultas > 0 },
        { cat: 'Producción ambulatoria', ind: 'Promedio mensual de consultas', formula: 'Consultas totales / meses', fuente: 'SALUS', actual: `${analytics.consultasMesProm.toFixed(1)} / mes`, objetivo: 'Línea base 490+ / mes', ok: analytics.consultasMesProm >= 450 },
        { cat: 'Agenda', ind: 'Consultas por franja horaria', formula: 'Consultas mensuales / franjas semanales', fuente: 'SALUS + Config Franjas', actual: analytics.consultasPorFranjaMes != null ? `${analytics.consultasPorFranjaMes.toFixed(1)} / franja` : 'Configurar franjas', objetivo: '40 a 55 / franja / mes', ok: analytics.consultasPorFranjaMes != null && analytics.consultasPorFranjaMes >= 40 },
        { cat: 'Agenda', ind: 'Ausentismo de pacientes', formula: 'Ausentes / (Asistidos + Ausentes) × 100', fuente: 'SALUS (Asistencia)', actual: `${analytics.tasaAusentismo.toFixed(1)}%`, objetivo: '< 15% (ideal < 10%)', ok: analytics.tasaAusentismo < 15 },
        { cat: 'Agenda', ind: 'Tasa de Sobreturno', formula: 'Sobreturnos / Consultas asistidas × 100', fuente: 'SALUS (Asistencia)', actual: `${analytics.tasaSobreturno.toFixed(1)}%`, objetivo: 'Monitoreo de saturación', ok: analytics.tasaSobreturno < 25 },
        { cat: 'Quirúrgico', ind: 'Cirugías traumatológicas realizadas', formula: 'Cirugías realizadas (sin suspendidas)', fuente: 'Quirófano / SALUS', actual: `${analytics.totalCxReal} (${analytics.cirugiasMesProm.toFixed(1)}/mes)`, objetivo: 'Crecer según capacidad', ok: analytics.totalCxReal > 0 },
        { cat: 'Quirúrgico', ind: 'Conversión quirúrgica general', formula: 'Cirugías realizadas / Consultas × 100', fuente: 'Consultas + Quirófano', actual: `${analytics.convGeneral.toFixed(2)}%`, objetivo: '6% a 8% inicial', ok: analytics.convGeneral >= 6 },
        { cat: 'Quirúrgico', ind: 'Tasa de suspensión quirúrgica', formula: 'Suspendidas / Programadas × 100', fuente: 'Quirófano', actual: `${analytics.tasaSuspension.toFixed(1)}%`, objetivo: '< 10% (ideal < 5%)', ok: analytics.tasaSuspension < 10 },
        { cat: 'Radiología', ind: 'RX captadas cada 100 consultas', formula: 'RX realizadas (0–45d) / Consultas × 100', fuente: 'Cruce SALUS por Paciente', actual: `${analytics.rxCada100.toFixed(1)} c/100 (${analytics.totalRx})`, objetivo: '40 a 70 c/100 consultas', ok: analytics.rxCada100 >= 40 },
        { cat: 'Tomografía', ind: 'TAC captadas cada 100 consultas', formula: 'TAC realizadas (0–45d) / Consultas × 100', fuente: 'Cruce SALUS por Paciente', actual: `${analytics.tacCada100.toFixed(1)} c/100 (${analytics.totalTac})`, objetivo: '5 a 15 c/100 consultas', ok: analytics.tacCada100 >= 5 },
        { cat: 'Kinesiología', ind: 'Kinesiología captada cada 100 consultas', formula: 'Sesiones/turnos Kinesio (0–45d) / Consultas × 100', fuente: 'Cruce SALUS por Paciente', actual: `${analytics.kineCada100.toFixed(1)} c/100 (${analytics.totalKinesio})`, objetivo: '15 a 30 c/100 consultas', ok: analytics.kineCada100 >= 15 },
    ]), [analytics]);

    const KPI_EXPORT_LABELS = {
        CONSULTAS: 'Consultas',
        CIRUGIAS: 'Cirugías',
        CONVERSION: 'Conversión',
        FRANJAS: 'Franjas',
        AUSENTISMO: 'Ausentismo',
    };

    const mapTraumaSurgeriesToExcelRows = (rows, filterProviders = null) => (rows || [])
        .filter(s => isTraumaSurgery(s, filterProviders || analytics.prestadores.map(p => p.prestador)))
        .sort((a, b) => String(a.fecha_cirugia || '').localeCompare(String(b.fecha_cirugia || '')))
        .map(s => ({
            'Fecha': String(s.fecha_cirugia || '').slice(0, 10),
            'Hora': s.hora || s.hora_inicio || '',
            'Paciente': s.nombre || '',
            'DNI': s.dni || '',
            'Obra Social': s.obra_social || '',
            'Médico / Cirujano': s.medico || '',
            'Quirófano / Sala': s.quirofano || '',
            'Grupo Agenda': s.grupo_agendas || '',
            'Procedimiento': s.descripcion || '',
            'Módulo': s.modulo || '',
            'Estado': isSurgerySuspended(s) ? 'Suspendida' : 'Realizada',
            'Motivo / Obs': s.motivo || '',
        }));

    const handleExportExcel = async () => {
        const activeFilter = selectedKpiFilter;
        const addMonthlyCols = (p, getter) => {
            const cols = {};
            for (const ym of monthsList) {
                const pm = p.byMonth.get(ym);
                cols[ym] = pm ? getter(pm) : 0;
            }
            return cols;
        };

        if (activeFilter) {
            const filterConfigs = {
                CONSULTAS: {
                    slug: 'Consultas',
                    title: 'Consultas Asistidas (Presente + Sobreturno)',
                    bannerMetric: `CONSULTAS: ${analytics.totalConsultas.toLocaleString('es-AR')}  |  PROM: ${analytics.consultasMesProm.toFixed(1)}/MES`,
                    resumen: [
                        ['Consultas totales', analytics.totalConsultas, `Presente: ${analytics.totalPresente} | Sobreturno: ${analytics.totalSobreturno}`],
                        ['Promedio mensual', Number(analytics.consultasMesProm.toFixed(1)), `${monthsCount} meses analizados`],
                        ['Prestadores con consultas', analytics.prestadores.filter(p => p.consultas > 0).length, 'Traumatología/Ortopedia + Neurocirugía'],
                    ],
                    evolucion: [
                        ...analytics.monthlySeries.map(m => ({ 'Mes': m.ym, 'Consultas Presente': m.presente, 'Sobreturno': m.sobreturno, 'Total Consultas': m.consultas })),
                        { 'Mes': 'TOTAL', 'Consultas Presente': analytics.totalPresente, 'Sobreturno': analytics.totalSobreturno, 'Total Consultas': analytics.totalConsultas },
                    ],
                    prestadores: analytics.prestadores
                        .filter(p => p.consultas > 0)
                        .sort((a, b) => b.consultas - a.consultas)
                        .map((p, idx) => ({
                            '#': idx + 1,
                            'Prestador': p.prestador,
                            'Sede': p.sedesLabel,
                            'Consultas': p.consultas,
                            'Presente': p.presente,
                            'Sobreturno': p.sobreturno,
                            '% Consultas': `${p.pctConsultas.toFixed(1)}%`,
                            'Prom. Mensual': Number(p.consultasMes.toFixed(1)),
                            ...addMonthlyCols(p, pm => pm.consultas || 0),
                        })),
                },
                CIRUGIAS: {
                    slug: 'Cirugias',
                    title: 'Cirugías Realizadas (Traumatología + Neurocirugía)',
                    bannerMetric: `CIRUGÍAS REALIZADAS: ${analytics.totalCxReal}  |  SUSPENDIDAS: ${analytics.totalCxSusp}`,
                    resumen: [
                        ['Cirugías realizadas', analytics.totalCxReal, `Prom: ${analytics.cirugiasMesProm.toFixed(1)}/mes`],
                        ['Cirugías suspendidas', analytics.totalCxSusp, `Tasa suspensión: ${analytics.tasaSuspension.toFixed(1)}%`],
                        ['Conversión quirúrgica general', `${analytics.convGeneral.toFixed(2)}%`, 'Objetivo inicial: 6% a 8%'],
                    ],
                    evolucion: [
                        ...analytics.monthlySeries.map(m => ({ 'Mes': m.ym, 'Cirugías Realizadas': m.cirugias, 'Cirugías Suspendidas': m.suspendidas })),
                        { 'Mes': 'TOTAL', 'Cirugías Realizadas': analytics.totalCxReal, 'Cirugías Suspendidas': analytics.totalCxSusp },
                    ],
                    prestadores: analytics.prestadores
                        .filter(p => p.cirugias > 0)
                        .sort((a, b) => b.cirugias - a.cirugias)
                        .map((p, idx) => ({
                            '#': idx + 1,
                            'Prestador': p.prestador,
                            'Sede': p.sedesLabel,
                            'Cirugías Realizadas': p.cirugias,
                            '% Cirugías': `${p.pctCirugias.toFixed(1)}%`,
                            'Consultas': p.consultas,
                            'Conversión %': `${p.conversion.toFixed(2)}%`,
                            ...addMonthlyCols(p, pm => pm.cirugias || 0),
                        })),
                    detalle: mapTraumaSurgeriesToExcelRows(surgeriesRows),
                    detalleSheetName: 'Detalle Cirugias',
                    detalleSubtitle: 'Detalle Nominal de Cirugías Traumatológicas y Neurocirugía',
                },
                CONVERSION: {
                    slug: 'Conversion_Quirurgica',
                    title: 'Conversión Quirúrgica (Cirugías / Consultas)',
                    bannerMetric: `CONVERSIÓN GENERAL: ${analytics.convGeneral.toFixed(2)}%  |  CIRUGÍAS: ${analytics.totalCxReal} / CONSULTAS: ${analytics.totalConsultas}`,
                    resumen: [
                        ['Tasa general cirugías / consultas', `${analytics.convGeneral.toFixed(2)}%`, 'Objetivo inicial: 6% a 8%'],
                        ['Consultas asistidas', analytics.totalConsultas, `Cirugías realizadas: ${analytics.totalCxReal}`],
                    ],
                    evolucion: [
                        ...analytics.monthlySeries.map(m => ({
                            'Mes': m.ym,
                            'Consultas': m.consultas,
                            'Cirugías': m.cirugias,
                            'Conversión %': m.consultas > 0 ? `${((m.cirugias / m.consultas) * 100).toFixed(2)}%` : '0.00%',
                        })),
                        {
                            'Mes': 'TOTAL',
                            'Consultas': analytics.totalConsultas,
                            'Cirugías': analytics.totalCxReal,
                            'Conversión %': `${analytics.convGeneral.toFixed(2)}%`,
                        },
                    ],
                    prestadores: analytics.prestadores
                        .filter(p => p.consultas > 0)
                        .sort((a, b) => b.conversion - a.conversion)
                        .map((p, idx) => ({
                            '#': idx + 1,
                            'Prestador': p.prestador,
                            'Consultas': p.consultas,
                            'Cirugías': p.cirugias,
                            'Conversión %': `${p.conversion.toFixed(2)}%`,
                            'Brecha %': `${p.brecha.toFixed(1)}%`,
                        })),
                },
                FRANJAS: {
                    slug: 'Franjas_Horarias',
                    title: 'Productividad por Franja Horaria',
                    bannerMetric: `FRANJAS: ${analytics.totalFranjas}  |  CONS./FRANJA/MES: ${analytics.consultasPorFranjaMes != null ? analytics.consultasPorFranjaMes.toFixed(1) : 'N/D'}`,
                    resumen: [
                        ['Franjas horarias configuradas', analytics.totalFranjas, 'Editables desde Gobernanza'],
                        ['Consultas mensuales por franja', analytics.consultasPorFranjaMes != null ? Number(analytics.consultasPorFranjaMes.toFixed(1)) : 'N/D', 'Objetivo: 40 a 55 / franja / mes'],
                    ],
                    evolucion: [
                        ...analytics.monthlySeries.map(m => ({ 'Mes': m.ym, 'Consultas Presente': m.presente, 'Sobreturno': m.sobreturno, 'Total Consultas': m.consultas })),
                        { 'Mes': 'TOTAL', 'Consultas Presente': analytics.totalPresente, 'Sobreturno': analytics.totalSobreturno, 'Total Consultas': analytics.totalConsultas },
                    ],
                    prestadores: analytics.prestadores
                        .filter(p => p.franjas > 0)
                        .sort((a, b) => (b.consultasFranjaMes || 0) - (a.consultasFranjaMes || 0))
                        .map((p, idx) => ({
                            '#': idx + 1,
                            'Prestador': p.prestador,
                            'Franjas': p.franjas,
                            'Consultas': p.consultas,
                            'Consultas / Mes': Number(p.consultasMes.toFixed(1)),
                            'Consultas / Franja / Mes': p.consultasFranjaMes != null ? Number(p.consultasFranjaMes.toFixed(1)) : '',
                        })),
                },
                AUSENTISMO: {
                    slug: 'Ausentismo',
                    title: 'Ausentismo de Pacientes',
                    bannerMetric: `AUSENTES: ${analytics.totalAusentes}  |  TASA AUSENTISMO: ${analytics.tasaAusentismo.toFixed(1)}%`,
                    resumen: [
                        ['Tasa de ausentismo', `${analytics.tasaAusentismo.toFixed(1)}%`, 'Objetivo: < 15% (ideal < 10%)'],
                        ['Total turnos ausentes', analytics.totalAusentes, `Sobre ${analytics.totalConsultas + analytics.totalAusentes} turnos agendados`],
                    ],
                    evolucion: [
                        ...analytics.monthlySeries.map(m => ({ 'Mes': m.ym, 'Turnos Ausentes': m.ausentes, 'Asistidos': m.consultas })),
                        { 'Mes': 'TOTAL', 'Turnos Ausentes': analytics.totalAusentes, 'Asistidos': analytics.totalConsultas },
                    ],
                    prestadores: analytics.prestadores
                        .filter(p => p.ausentes > 0)
                        .sort((a, b) => b.ausentes - a.ausentes)
                        .map((p, idx) => ({
                            '#': idx + 1,
                            'Prestador': p.prestador,
                            'Sede': p.sedesLabel,
                            'Ausentes': p.ausentes,
                            'Consultas Asistidas': p.consultas,
                            'Ausentismo %': `${p.ausentismoPct.toFixed(1)}%`,
                        })),
                },
            };

            const cfg = filterConfigs[activeFilter];
            if (cfg) {
                try {
                    await exportServicioExcel({
                        filename: `Traumatologia_${cfg.slug}_${effectiveDesde}_${effectiveHasta}.xlsx`,
                        tituloServicio: `Traumatología — ${cfg.title}`,
                        periodoBanner: `PERÍODO: ${effectiveDesde} AL ${effectiveHasta} (${monthsCount} MESES)  |  FILTRO ACTIVO: ${cfg.title.toUpperCase()}  |  ${cfg.bannerMetric}`,
                        resumenRows: cfg.resumen,
                        evolucionRows: cfg.evolucion,
                        evolucionSubtitle: `Evolución Mensual — ${cfg.title}`,
                        prestadoresRows: cfg.prestadores,
                        prestadoresSubtitle: `Ranking y Detalle — ${cfg.title}`,
                        detalleRows: cfg.detalle || [],
                        detalleSheetName: cfg.detalleSheetName || 'Detalle Cirugias',
                        detalleSubtitle: cfg.detalleSubtitle || `Detalle Nominal — ${cfg.title}`,
                        indicadoresRows: [],
                        metodologiaRows: [
                            ['Tema', 'Definición', 'Uso práctico', 'Alerta'],
                            ['Criterio Traumatología', 'Prestadores con especialidad Traumatología/Ortopedia y Neurocirugía (columna) desde SALUS + surgeries', 'Auditoría específica del indicador seleccionado', 'Excluye plásticos/maxilofaciales'],
                        ],
                    });
                    addToast?.(`Excel filtrado de ${cfg.title} generado`, 'success');
                } catch (err) {
                    addToast?.('Error al exportar Excel: ' + err.message, 'error');
                }
                return;
            }
        }

        const resumenRows = [
            ['Consultas totales', analytics.totalConsultas, `Presente: ${analytics.totalPresente} | Sobreturno: ${analytics.totalSobreturno}`],
            ['Cirugías realizadas', analytics.totalCxReal, `Suspendidas: ${analytics.totalCxSusp} (${analytics.tasaSuspension.toFixed(1)}%)`],
            ['Franjas horarias configuradas', analytics.totalFranjas, 'Editables desde Gobernanza'],
            ['Promedio mensual de consultas', Number(analytics.consultasMesProm.toFixed(1)), 'Consultas / meses'],
            ['Promedio mensual de cirugías', Number(analytics.cirugiasMesProm.toFixed(1)), 'Cirugías / meses'],
            ['Consultas mensuales por franja', analytics.consultasPorFranjaMes != null ? Number(analytics.consultasPorFranjaMes.toFixed(1)) : 'N/D', 'Objetivo: 40 a 55 / franja / mes'],
            ['Tasa general cirugías / consultas', `${analytics.convGeneral.toFixed(2)}%`, 'Objetivo inicial: 6% a 8%'],
            ['Ausentismo de pacientes', `${analytics.tasaAusentismo.toFixed(1)}%`, 'Objetivo: < 15% (ideal < 10%)'],
            ['RX captadas (ventana 0–45 días)', analytics.totalRx, `${analytics.rxCada100.toFixed(1)} cada 100 consultas`],
            ['TAC captadas (ventana 0–45 días)', analytics.totalTac, `${analytics.tacCada100.toFixed(1)} cada 100 consultas`],
            ['Kinesiología captada (ventana 0–45 días)', analytics.totalKinesio, `${analytics.kineCada100.toFixed(1)} cada 100 consultas`],
        ];

        const evolucionRows = [
            ...analytics.monthlySeries.map(m => ({
                'Mes': m.ym,
                'Consultas Presente': m.presente,
                'Sobreturno': m.sobreturno,
                'Total Consultas': m.consultas,
                'Cirugías Realizadas': m.cirugias,
                'Cirugías Suspendidas': m.suspendidas,
                'Ausentes': m.ausentes,
            })),
            {
                'Mes': 'TOTAL',
                'Consultas Presente': analytics.totalPresente,
                'Sobreturno': analytics.totalSobreturno,
                'Total Consultas': analytics.totalConsultas,
                'Cirugías Realizadas': analytics.totalCxReal,
                'Cirugías Suspendidas': analytics.totalCxSusp,
                'Ausentes': analytics.totalAusentes,
            },
        ];

        const prestadoresRows = analytics.prestadores.map(p => ({
            'Prestador': p.prestador,
            'Sede': p.sedesLabel,
            'Consultas': p.consultas,
            'Presente': p.presente,
            'Sobreturno': p.sobreturno,
            'Ausentes': p.ausentes,
            'Ausentismo %': `${p.ausentismoPct.toFixed(1)}%`,
            'Cirugías': p.cirugias,
            'Franjas': p.franjas,
            '% Consultas': `${p.pctConsultas.toFixed(1)}%`,
            '% Cirugías': `${p.pctCirugias.toFixed(1)}%`,
            'Cirugías / Consultas': `${p.conversion.toFixed(2)}%`,
            'Brecha %': `${p.brecha.toFixed(1)}%`,
            'Consultas / Mes': Number(p.consultasMes.toFixed(1)),
            'Cirugías / Mes': Number(p.cirugiasMes.toFixed(1)),
            'Consultas / Franja / Mes': p.consultasFranjaMes != null ? Number(p.consultasFranjaMes.toFixed(1)) : '',
            'RX Captadas': p.rx,
            'TAC Captadas': p.tac,
            'Kinesio Captada': p.kinesio,
            'Alerta': p.alerta || 'OK',
        }));

        const indicadoresRows = indicadoresMatriz.map(m => ({
            'Categoría': m.cat,
            'Indicador': m.ind,
            'Fórmula': m.formula,
            'Fuente': m.fuente,
            'Actual': m.actual,
            'Objetivo Inicial': m.objetivo,
            'Estado': m.ok ? 'En meta / OK' : 'A mejorar',
        }));

        const metodologiaRows = [
            ['Tema', 'Definición', 'Uso práctico', 'Alerta'],
            ['Línea base', 'Medición automatizada desde SALUS (VLISE_Visitas) + Quirófano (surgeries)', 'Comparar evolución mes a mes y trimestre a trimestre', 'Validar mix de subespecialidad antes de comparar prestadores'],
            ['Conversión quirúrgica', 'Cirugías traumatológicas realizadas / Consultas asistidas (Presente + Sobreturno)', 'Detectar brechas de conversión por prestador', 'No todos los prestadores tienen perfil quirúrgico equivalente'],
            ['Cadena de valor (RX / TAC / Kinesio)', 'Estudios realizados en Sanatorio por el mismo paciente dentro de los 45 días posteriores a su consulta', 'Medir producción derivada real captada internamente', 'No incluye indicaciones realizadas en centros externos'],
        ];

        try {
            await exportServicioExcel({
                filename: `Informe_Indicadores_Traumatologia_${effectiveDesde}_${effectiveHasta}.xlsx`,
                tituloServicio: 'Servicio de Traumatología y Ortopedia',
                periodoBanner: `PERÍODO ANALIZADO: ${effectiveDesde} AL ${effectiveHasta} (${monthsCount} MESES)  |  CONSULTAS: ${analytics.totalConsultas.toLocaleString('es-AR')}  |  CIRUGÍAS: ${analytics.totalCxReal}  |  CONVERSIÓN: ${analytics.convGeneral.toFixed(2)}%`,
                resumenRows,
                evolucionRows,
                evolucionSubtitle: 'Evolución Mensual Integral',
                prestadoresRows,
                detalleRows: mapTraumaSurgeriesToExcelRows(surgeriesRows),
                detalleSheetName: 'Detalle Cirugias',
                detalleSubtitle: 'Detalle Nominal de Cirugías Traumatológicas y Neurocirugía',
                indicadoresRows,
                metodologiaRows,
            });
            addToast?.('Excel institucional de Traumatología generado (5 hojas)', 'success');
        } catch (err) {
            addToast?.('Error al exportar Excel: ' + err.message, 'error');
        }
    };

    const handleExportPrestadorExcel = async (p) => {
        if (!p) return;
        const provKey = String(p.prestador || '').trim().toUpperCase();
        const provProdRows = prodRows
            .filter(r => String(r.prestador || 'SIN PRESTADOR').trim().toUpperCase() === provKey)
            .sort((a, b) => String(a.anio_mes || '').localeCompare(String(b.anio_mes || '')) || String(a.categoria || '').localeCompare(String(b.categoria || '')));

        const provSurgeries = surgeriesRows
            .filter(s => isTraumaSurgery(s, [provKey]))
            .sort((a, b) => String(a.fecha_cirugia || '').localeCompare(String(b.fecha_cirugia || '')));

        const resumenRows = [
            ['Prestador', p.prestador, `Sede(s): ${p.sedesLabel}`],
            ['Consultas Asistidas', p.consultas, `Presente: ${p.presente} · Sobreturno: ${p.sobreturno} · Prom: ${p.consultasMes.toFixed(1)}/mes`],
            ['Cirugías Realizadas', p.cirugias, `Suspendidas: ${p.cirugiasSusp} · Prom: ${p.cirugiasMes.toFixed(1)}/mes`],
            ['Conversión Quirúrgica', `${p.conversion.toFixed(2)}%`, `Brecha vs media: ${p.brecha.toFixed(1)}%`],
            ['Franjas Semanales', p.franjas || 'Sin definir', p.consultasFranjaMes != null ? `${p.consultasFranjaMes.toFixed(1)} cons./franja/mes` : '—'],
            ['Ausentes / Ausentismo', `${p.ausentes} (${p.ausentismoPct.toFixed(1)}%)`, 'Meta < 15%'],
            ['Derivaciones Captadas (0–45d)', `RX: ${p.rx} · TAC: ${p.tac} · Kinesio: ${p.kinesio}`, 'Estudios realizados en Sanatorio por el mismo paciente'],
        ];

        const evolucionRows = [
            ...p.monthlySeries.map(ms => ({
                'Mes': ms.ym,
                'Consultas': ms.consultas,
                'Cirugías': ms.cirugias,
                'RX Captadas': ms.rx,
                'TAC Captadas': ms.tac,
                'Kinesiología': ms.kinesio,
            })),
            {
                'Mes': 'TOTAL',
                'Consultas': p.consultas,
                'Cirugías': p.cirugias,
                'RX Captadas': p.rx,
                'TAC Captadas': p.tac,
                'Kinesiología': p.kinesio,
            },
        ];

        const detalleRows = provProdRows.map(r => {
            const pres = Number(r.asistidos_presente) || 0;
            const sob = Number(r.asistidos_sobreturno) || 0;
            return {
                'Mes': r.anio_mes || '',
                'Sede': r.sede || '—',
                'Categoría / Prestación': r.categoria || '',
                'Asist. Presente': pres,
                'Sobreturno': sob,
                'Total Asistido': pres + sob,
                'Ausentes': Number(r.ausentes) || 0,
                'Pacientes Únicos': Number(r.pacientes_unicos) || 0,
            };
        });

        const cxRows = provSurgeries.map(s => ({
            'Fecha': String(s.fecha_cirugia || '').slice(0, 10),
            'Paciente': s.nombre || '—',
            'Procedimiento / Módulo': s.descripcion || s.modulo || '—',
            'Estado': isSurgerySuspended(s) ? 'Suspendida' : 'Realizada',
            'Motivo / Obs': s.motivo || '',
        }));

        const provAllDet = await fetchServicioProcedimientosDetalle('TRAUMATOLOGIA', null, effectiveDesde, effectiveHasta, provKey);
        const nominalRows = provAllDet
            .filter(r => isAsistenciaPresenteValida(r.asistencia))
            .map(r => ({
            'Fecha': r.fecha || '',
            'Hora Inicio': r.hora_inicio || '',
            'N° Admisión': r.numero_admision || '',
            'ID Visita': r.id_visita || '',
            'NHC': r.nhc || '',
            'DNI': r.dni || '',
            'Paciente': r.paciente || '',
            'Edad': r.edad ?? '',
            'Obra Social': r.obra_social || '',
            'Prestador': r.prestador || '',
            'Categoría': r.categoria || '',
            'Prestación / Tipo Visita': r.procedimiento || '',
            'Sede': r.sede || '',
            'Asistencia': r.asistencia || '',
            'Comentarios': r.comentarios || '',
        }));

        const safeFileSlug = provKey.replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
        try {
            await exportServicioExcel({
                filename: `Atenciones_${safeFileSlug}_${effectiveDesde}_${effectiveHasta}.xlsx`,
                tituloServicio: `Traumatología — ${p.prestador}`,
                periodoBanner: `PRESTADOR: ${p.prestador}  |  PERÍODO: ${effectiveDesde} AL ${effectiveHasta} (${monthsCount} MESES)  |  CONSULTAS: ${p.consultas}  |  CIRUGÍAS: ${p.cirugias}`,
                resumenRows,
                evolucionRows,
                evolucionSubtitle: `Evolución Mensual — ${p.prestador}`,
                prestadoresRows: detalleRows.length > 0 ? detalleRows : [{ 'Mes': '—', 'Detalle': 'Sin registros en gob_servicio_produccion_mensual' }],
                prestadoresSubtitle: `Subtotales por Mes, Sede y Categoría — ${p.prestador}`,
                detalleRows: nominalRows,
                detalleSheetName: 'Detalle Atenciones',
                detalleSubtitle: `Detalle Nominal de Atenciones — ${p.prestador}`,
                indicadoresRows: cxRows,
                metodologiaRows: [
                    ['Tema', 'Definición', 'Uso práctico', 'Alerta'],
                    ['Detalle del Prestador', 'Consultas y derivaciones desde SALUS (VLISE_Visitas) + detalle nominal de cirugías desde surgeries', 'Auditoría individual de producción por profesional', 'Los totales coinciden exactamente con el tablero de Traumatología'],
                ],
            });
            addToast?.(`Excel de atenciones de ${p.prestador} descargado`, 'success');
        } catch (err) {
            addToast?.('Error al exportar Excel del prestador: ' + err.message, 'error');
        }
    };

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Header + Tabs */}
            <div style={{
                background: '#FFFFFF',
                border: '1px solid #E2E8F0',
                borderRadius: '12px',
                padding: '14px 18px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '12px',
                boxShadow: '0 1px 3px rgba(15,23,42,0.04)',
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div style={{
                        width: '36px', height: '36px', borderRadius: '10px',
                        background: '#EFF6FF', color: NAVY,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                    }}>
                        <Bone size={20} />
                    </div>
                    <div>
                        <div style={{ fontSize: '1.02rem', fontWeight: 800, color: '#0F172A' }}>
                            Servicio de Traumatología, Ortopedia y Neurocirugía
                        </div>
                        <div style={{ fontSize: '0.75rem', color: '#64748B' }}>
                            Producción ambulatoria y quirúrgica (Traumatología + Neurocirugía de columna) · Derivaciones captadas reales en SALUS
                        </div>
                    </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'inline-flex', background: '#F1F5F9', padding: '3px', borderRadius: '9px', border: '1px solid #E2E8F0', gap: '2px' }}>
                        {[
                            { id: 'resumen', label: '1. Resumen y Evolución', icon: BarChart3 },
                            { id: 'prestadores', label: '2. Base Prestadores', icon: Users },
                            { id: 'indicadores', label: '3. Indicadores y Derivaciones', icon: Target },
                        ].map(t => {
                            const Icon = t.icon;
                            const active = activeTab === t.id;
                            return (
                                <button
                                    key={t.id}
                                    type="button"
                                    onClick={() => handleSelectTab(t.id)}
                                    style={{
                                        display: 'inline-flex', alignItems: 'center', gap: '6px',
                                        padding: '7px 12px', borderRadius: '7px', border: 'none', cursor: 'pointer',
                                        fontSize: '0.77rem', fontWeight: 700,
                                        background: active ? NAVY : 'transparent',
                                        color: active ? '#FFFFFF' : '#475569',
                                    }}
                                >
                                    <Icon size={14} /> {t.label}
                                </button>
                            );
                        })}
                    </div>

                    <button
                        type="button"
                        onClick={handleExportExcel}
                        disabled={loading || analytics.prestadores.length === 0}
                        title={selectedKpiFilter ? `Exportar Excel filtrado de ${KPI_EXPORT_LABELS[selectedKpiFilter] || selectedKpiFilter}` : 'Exportar Excel general de Traumatología'}
                        style={{
                            display: 'inline-flex', alignItems: 'center', gap: '6px',
                            padding: '8px 13px', borderRadius: '8px',
                            border: '1px solid #059669', background: '#ECFDF5', color: '#065F46',
                            fontSize: '0.77rem', fontWeight: 700, cursor: 'pointer',
                        }}
                    >
                        <Download size={14} /> {selectedKpiFilter ? `Exportar Excel (${KPI_EXPORT_LABELS[selectedKpiFilter] || selectedKpiFilter})` : 'Exportar Excel'}
                    </button>

                    <button
                        type="button"
                        onClick={loadAll}
                        title="Recargar datos"
                        style={{
                            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                            width: '34px', height: '34px', borderRadius: '8px',
                            border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#334155', cursor: 'pointer',
                        }}
                    >
                        <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
                    </button>
                </div>
            </div>

            {loading ? (
                <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '48px', textAlign: 'center', color: '#64748B' }}>
                    <RefreshCw size={22} className="animate-spin" style={{ color: NAVY, marginBottom: '8px' }} />
                    <div style={{ fontSize: '0.88rem', fontWeight: 600 }}>Compilando indicadores de Traumatología ({effectiveDesde} al {effectiveHasta})...</div>
                </div>
            ) : (
                <>
                    {/* ═══ TAB 1: RESUMEN Y EVOLUCIÓN ═══ */}
                    {activeTab === 'resumen' && (() => {
                        const KPI_META = {
                            CONSULTAS: { title: 'Consultas Ambulatorias por Prestador', color: NAVY, getVal: p => p.consultas, fmt: v => v.toLocaleString('es-AR'), total: analytics.totalConsultas },
                            CIRUGIAS: { title: 'Cirugías Realizadas por Prestador', color: '#0284C7', getVal: p => p.cirugias, fmt: v => `${v} cx`, total: analytics.totalCxReal },
                            CONVERSION: { title: 'Conversión Quirúrgica (%) por Prestador', color: '#10B981', getVal: p => (p.consultas >= 10 ? p.conversion : 0), fmt: v => `${v.toFixed(2)}%`, total: null },
                            FRANJAS: { title: 'Consultas / Franja / Mes', color: '#6366F1', getVal: p => p.consultasFranjaMes || 0, fmt: v => `${v.toFixed(1)}/fr.`, total: null },
                            AUSENTISMO: { title: 'Ausentismo (%) por Prestador', color: '#F59E0B', getVal: p => (p.consultas >= 10 ? p.ausentismoPct : 0), fmt: v => `${v.toFixed(1)}%`, total: null },
                        };
                        const activeMeta = selectedKpiFilter ? KPI_META[selectedKpiFilter] : null;
                        const kpiRanking = activeMeta
                            ? analytics.prestadores
                                .map(p => ({ ...p, kpiVal: activeMeta.getVal(p) }))
                                .filter(p => p.kpiVal > 0)
                                .sort((a, b) => b.kpiVal - a.kpiVal)
                            : [];
                        const maxRankVal = kpiRanking[0]?.kpiVal || 1;

                        return (
                        <>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
                                <KpiCard
                                    label="Consultas Totales"
                                    value={analytics.totalConsultas.toLocaleString('es-AR')}
                                    sub={`Prom: ${analytics.consultasMesProm.toFixed(1)}/mes · Sobreturno: ${analytics.tasaSobreturno.toFixed(1)}%`}
                                    badge={`${monthsCount} mes${monthsCount > 1 ? 'es' : ''}`}
                                    accent={NAVY}
                                    active={selectedKpiFilter === 'CONSULTAS'}
                                    onClick={() => toggleKpiFilter('CONSULTAS')}
                                />
                                <KpiCard
                                    label="Cirugías Realizadas"
                                    value={analytics.totalCxReal.toLocaleString('es-AR')}
                                    sub={`Prom: ${analytics.cirugiasMesProm.toFixed(1)}/mes · Susp: ${analytics.tasaSuspension.toFixed(1)}%`}
                                    badge={`${analytics.totalCxSusp} susp.`}
                                    badgeBg={analytics.tasaSuspension > 10 ? '#FEF2F2' : '#ECFDF5'}
                                    badgeColor={analytics.tasaSuspension > 10 ? '#B91C1C' : '#047857'}
                                    accent="#0284C7"
                                    active={selectedKpiFilter === 'CIRUGIAS'}
                                    onClick={() => toggleKpiFilter('CIRUGIAS')}
                                />
                                <KpiCard
                                    label="Conversión Quirúrgica"
                                    value={`${analytics.convGeneral.toFixed(2)}%`}
                                    sub="Objetivo inicial: 6,0% a 8,0%"
                                    badge={analytics.convGeneral >= 6 ? 'En meta' : 'Bajo meta'}
                                    badgeBg={analytics.convGeneral >= 6 ? '#ECFDF5' : '#FFFBEB'}
                                    badgeColor={analytics.convGeneral >= 6 ? '#047857' : '#B45309'}
                                    accent="#10B981"
                                    active={selectedKpiFilter === 'CONVERSION'}
                                    onClick={() => toggleKpiFilter('CONVERSION')}
                                />
                                <KpiCard
                                    label="Consultas / Franja / Mes"
                                    value={analytics.consultasPorFranjaMes != null ? analytics.consultasPorFranjaMes.toFixed(1) : '—'}
                                    sub={`${analytics.totalFranjas} franjas configuradas · Meta: 40–55`}
                                    badge="Agenda"
                                    accent="#6366F1"
                                    active={selectedKpiFilter === 'FRANJAS'}
                                    onClick={() => toggleKpiFilter('FRANJAS')}
                                />
                                <KpiCard
                                    label="Ausentismo Pacientes"
                                    value={`${analytics.tasaAusentismo.toFixed(1)}%`}
                                    sub={`${analytics.totalAusentes.toLocaleString('es-AR')} ausentes · Meta < 15%`}
                                    badge={analytics.tasaAusentismo < 15 ? 'OK' : 'Alerta'}
                                    badgeBg={analytics.tasaAusentismo < 15 ? '#ECFDF5' : '#FEF2F2'}
                                    badgeColor={analytics.tasaAusentismo < 15 ? '#047857' : '#B91C1C'}
                                    accent="#F59E0B"
                                    active={selectedKpiFilter === 'AUSENTISMO'}
                                    onClick={() => toggleKpiFilter('AUSENTISMO')}
                                />
                            </div>

                            {activeMeta && (
                                <div style={{
                                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px',
                                    padding: '9px 14px', borderRadius: '10px',
                                    background: '#EFF6FF', border: `1px solid ${activeMeta.color}55`,
                                    fontSize: '0.78rem', color: '#0F172A',
                                }}>
                                    <div>
                                        <strong>Filtro activo:</strong> <span style={{ color: activeMeta.color, fontWeight: 800 }}>{activeMeta.title}</span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setSelectedKpiFilter(null)}
                                        style={{
                                            display: 'inline-flex', alignItems: 'center', gap: '4px',
                                            padding: '4px 10px', borderRadius: '6px',
                                            border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#334155',
                                            fontSize: '0.73rem', fontWeight: 700, cursor: 'pointer',
                                        }}
                                    >
                                        <X size={13} /> Ver vista general
                                    </button>
                                </div>
                            )}

                            {/* Alertas Iniciales o Ranking Filtrado + Gráfico Evolutivo */}
                            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 1fr) minmax(420px, 2fr)', gap: '16px', alignItems: 'start' }}>
                                <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '16px' }}>
                                    {activeMeta ? (
                                        <>
                                            <div style={{ fontSize: '0.86rem', fontWeight: 800, color: activeMeta.color, marginBottom: '10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                                <span>{activeMeta.title}</span>
                                                <span style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 700 }}>{kpiRanking.length}</span>
                                            </div>
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '300px', overflowY: 'auto', paddingRight: '4px' }}>
                                                {kpiRanking.map((p, idx) => {
                                                    const barPct = activeMeta.total ? (p.kpiVal / activeMeta.total) * 100 : (p.kpiVal / maxRankVal) * 100;
                                                    return (
                                                        <div key={p.prestador} style={{
                                                            padding: '8px 10px', borderRadius: '8px',
                                                            background: idx % 2 === 0 ? '#F8FAFC' : '#FFFFFF',
                                                            border: '1px solid #E2E8F0',
                                                        }}>
                                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', fontSize: '0.75rem' }}>
                                                                <span style={{ fontWeight: 700, color: '#0F172A' }}>{idx + 1}. {p.prestador}</span>
                                                                <span style={{ fontWeight: 800, color: activeMeta.color, whiteSpace: 'nowrap' }}>
                                                                    {activeMeta.fmt(p.kpiVal)}
                                                                </span>
                                                            </div>
                                                            <div style={{ height: '4px', borderRadius: '999px', background: '#E2E8F0', marginTop: '5px', overflow: 'hidden' }}>
                                                                <div style={{ width: `${Math.min(100, barPct)}%`, height: '100%', background: activeMeta.color }} />
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </>
                                    ) : (
                                        <>
                                            <div style={{ fontSize: '0.86rem', fontWeight: 800, color: NAVY, marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                <AlertTriangle size={16} /> Alertas Clave del Período
                                            </div>
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '0.78rem' }}>
                                                {analytics.topConsultas && (
                                                    <div style={{ padding: '10px', borderRadius: '8px', background: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                                                        <div style={{ fontWeight: 700, color: '#0F172A' }}>Mayor volumen de consultas</div>
                                                        <div style={{ color: NAVY, fontWeight: 800, marginTop: '2px' }}>
                                                            {analytics.topConsultas.prestador} ({analytics.topConsultas.consultas})
                                                        </div>
                                                        <div style={{ color: '#64748B', fontSize: '0.72rem' }}>
                                                            Concentra {analytics.topConsultas.pctConsultas.toFixed(1)}% de las consultas · Tocá cualquier KPI arriba para filtrar
                                                        </div>
                                                    </div>
                                                )}
                                                {analytics.topCirugias && analytics.topCirugias.cirugias > 0 && (
                                                    <div style={{ padding: '10px', borderRadius: '8px', background: '#F0FDF4', border: '1px solid #BBF7D0' }}>
                                                        <div style={{ fontWeight: 700, color: '#065F46' }}>Mayor volumen quirúrgico</div>
                                                        <div style={{ color: '#047857', fontWeight: 800, marginTop: '2px' }}>
                                                            {analytics.topCirugias.prestador} ({analytics.topCirugias.cirugias} cx)
                                                        </div>
                                                        <div style={{ color: '#065F46', fontSize: '0.72rem' }}>
                                                            Concentra {analytics.topCirugias.pctCirugias.toFixed(1)}% de cirugías (Conv: {analytics.topCirugias.conversion.toFixed(1)}%)
                                                        </div>
                                                    </div>
                                                )}
                                                {analytics.sinCirugias.length > 0 && (
                                                    <div style={{ padding: '10px', borderRadius: '8px', background: '#FEF2F2', border: '1px solid #FECACA' }}>
                                                        <div style={{ fontWeight: 700, color: '#991B1B' }}>Prestadores sin cirugías ({analytics.sinCirugias.length})</div>
                                                        <div style={{ color: '#B91C1C', fontWeight: 700, marginTop: '2px', fontSize: '0.74rem' }}>
                                                            {analytics.sinCirugias.map(s => s.prestador).slice(0, 4).join(', ')}
                                                        </div>
                                                        <div style={{ color: '#7F1D1D', fontSize: '0.72rem' }}>
                                                            Revisar causa clínica / derivación antes de concluir
                                                        </div>
                                                    </div>
                                                )}
                                                <div style={{ padding: '10px', borderRadius: '8px', background: '#EFF6FF', border: '1px solid #BFDBFE' }}>
                                                    <div style={{ fontWeight: 700, color: NAVY }}>Producción derivada captada (0–45d)</div>
                                                    <div style={{ display: 'flex', gap: '10px', marginTop: '4px', fontSize: '0.75rem', fontWeight: 700, color: '#1E3A8A' }}>
                                                        <span>RX: {analytics.rxCada100.toFixed(1)} c/100</span>
                                                        <span>TAC: {analytics.tacCada100.toFixed(1)} c/100</span>
                                                        <span>Kine: {analytics.kineCada100.toFixed(1)} c/100</span>
                                                    </div>
                                                </div>
                                            </div>
                                        </>
                                    )}
                                </div>

                                <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '16px' }}>
                                    <div style={{ fontSize: '0.86rem', fontWeight: 800, color: activeMeta ? activeMeta.color : NAVY, marginBottom: '12px' }}>
                                        {activeMeta ? `Evolución Mensual — ${activeMeta.title}` : 'Evolución Mensual: Consultas Ambulatorias vs Cirugías Realizadas'}
                                    </div>
                                    <div style={{ width: '100%', height: '300px' }}>
                                        <ResponsiveContainer width="100%" height="100%">
                                            <ComposedChart data={analytics.monthlySeries} margin={{ top: 10, right: 16, left: 0, bottom: 0 }} barGap={4}>
                                                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                                                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#475569' }} interval={analytics.monthlySeries.length <= 15 ? 0 : 'preserveStartEnd'} />
                                                <YAxis yAxisId="left" tick={{ fontSize: 11, fill: '#475569' }} />
                                                {(!selectedKpiFilter || selectedKpiFilter === 'CONVERSION') && (
                                                    <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11, fill: '#10B981' }} />
                                                )}
                                                <Tooltip contentStyle={TOOLTIP_STYLE} />
                                                <Legend wrapperStyle={{ fontSize: '0.75rem' }} />
                                                {(!selectedKpiFilter || selectedKpiFilter === 'CONVERSION') && (
                                                    <>
                                                        <Bar yAxisId="left" dataKey="presente" name="Consultas Presente" stackId="c" fill={NAVY} maxBarSize={36} />
                                                        <Bar yAxisId="left" dataKey="sobreturno" name="Sobreturno" stackId="c" fill="#38BDF8" radius={[4, 4, 0, 0]} maxBarSize={36} />
                                                        <Line yAxisId="right" type="monotone" dataKey="cirugias" name="Cirugías Realizadas" stroke="#10B981" strokeWidth={2.5} dot={{ r: 4 }} />
                                                    </>
                                                )}
                                                {(selectedKpiFilter === 'CONSULTAS' || selectedKpiFilter === 'FRANJAS') && (
                                                    <>
                                                        <Bar yAxisId="left" dataKey="presente" name="Consultas Presente" stackId="c" fill={NAVY} maxBarSize={36} />
                                                        <Bar yAxisId="left" dataKey="sobreturno" name="Sobreturno" stackId="c" fill="#38BDF8" radius={[4, 4, 0, 0]} maxBarSize={36} />
                                                    </>
                                                )}
                                                {selectedKpiFilter === 'CIRUGIAS' && (
                                                    <>
                                                        <Bar yAxisId="left" dataKey="cirugias" name="Cirugías Realizadas" fill="#0284C7" radius={[4, 4, 0, 0]} maxBarSize={28} />
                                                        <Bar yAxisId="left" dataKey="suspendidas" name="Cirugías Suspendidas" fill="#F87171" radius={[4, 4, 0, 0]} maxBarSize={28} />
                                                    </>
                                                )}
                                                {selectedKpiFilter === 'AUSENTISMO' && (
                                                    <Bar yAxisId="left" dataKey="ausentes" name="Turnos Ausentes" fill="#F59E0B" radius={[4, 4, 0, 0]} maxBarSize={36} />
                                                )}
                                            </ComposedChart>
                                        </ResponsiveContainer>
                                    </div>
                                </div>
                            </div>
                        </>
                        );
                    })()}

                    {/* ═══ TAB 2: BASE PRESTADORES ═══ */}
                    {activeTab === 'prestadores' && (
                        <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '16px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
                                <div>
                                    <div style={{ fontSize: '0.9rem', fontWeight: 800, color: NAVY }}>
                                        Base de Prestadores — Traumatología ({filteredPrestadores.length})
                                    </div>
                                    <div style={{ fontSize: '0.73rem', color: '#64748B' }}>
                                        Clic en un prestador para desplegar su evolución mensual · Clic en el lápiz de Franjas para editar su asignación semanal
                                    </div>
                                </div>
                                <div style={{ position: 'relative', minWidth: '240px' }}>
                                    <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#64748B' }} />
                                    <input
                                        type="text"
                                        value={searchPrestador}
                                        onChange={e => setSearchPrestador(e.target.value)}
                                        placeholder="Buscar prestador o sede..."
                                        style={{
                                            width: '100%', padding: '7px 10px 7px 30px', borderRadius: '8px',
                                            border: '1px solid #CBD5E1', fontSize: '0.78rem', outline: 'none',
                                        }}
                                    />
                                </div>
                            </div>

                            <div style={{ overflowX: 'auto' }}>
                                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.76rem' }}>
                                    <thead>
                                        <tr style={{ background: '#F8FAFC', borderBottom: '2px solid #E2E8F0', color: '#475569', textAlign: 'right' }}>
                                            <th style={{ textAlign: 'left', padding: '9px 8px' }}>Prestador</th>
                                            <th style={{ padding: '9px 8px' }}>Consultas</th>
                                            <th style={{ padding: '9px 8px' }}>% Cons.</th>
                                            <th style={{ padding: '9px 8px' }}>Cirugías</th>
                                            <th style={{ padding: '9px 8px' }}>% Cx</th>
                                            <th style={{ padding: '9px 8px' }}>Conv. %</th>
                                            <th style={{ padding: '9px 8px' }}>Brecha</th>
                                            <th style={{ padding: '9px 8px' }}>Franjas</th>
                                            <th style={{ padding: '9px 8px' }}>Cons./Franja</th>
                                            <th style={{ padding: '9px 8px' }}>Ausent.</th>
                                            <th style={{ padding: '9px 8px' }}>RX / TAC / Kine</th>
                                            <th style={{ textAlign: 'left', padding: '9px 8px' }}>Alerta</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filteredPrestadores.map(p => {
                                            const isExp = expandedPrestador === p.prestador;
                                            const isEditing = editingFranja?.prestador === p.prestador;
                                            return (
                                                <React.Fragment key={p.prestador}>
                                                    <tr
                                                        onClick={() => setExpandedPrestador(isExp ? null : p.prestador)}
                                                        style={{ borderBottom: '1px solid #F1F5F9', cursor: 'pointer', background: isExp ? '#F8FAFC' : '#FFFFFF' }}
                                                    >
                                                        <td style={{ padding: '9px 8px', textAlign: 'left' }}>
                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                                {isExp ? <ChevronDown size={14} color={NAVY} /> : <ChevronRight size={14} color="#94A3B8" />}
                                                                <div>
                                                                    <div style={{ fontWeight: 700, color: '#0F172A' }}>{p.prestador}</div>
                                                                    <div style={{ fontSize: '0.68rem', color: '#64748B' }}>{p.sedesLabel}</div>
                                                                </div>
                                                            </div>
                                                        </td>
                                                        <td style={{ padding: '9px 8px', textAlign: 'right', fontWeight: 700, color: NAVY }}>
                                                            {p.consultas.toLocaleString('es-AR')}
                                                        </td>
                                                        <td style={{ padding: '9px 8px', textAlign: 'right', color: '#475569' }}>{p.pctConsultas.toFixed(1)}%</td>
                                                        <td style={{ padding: '9px 8px', textAlign: 'right', fontWeight: 700, color: '#047857' }}>{p.cirugias}</td>
                                                        <td style={{ padding: '9px 8px', textAlign: 'right', color: '#475569' }}>{p.pctCirugias.toFixed(1)}%</td>
                                                        <td style={{ padding: '9px 8px', textAlign: 'right', fontWeight: 700, color: p.conversion >= 6 ? '#047857' : '#B45309' }}>
                                                            {p.conversion.toFixed(2)}%
                                                        </td>
                                                        <td style={{ padding: '9px 8px', textAlign: 'right', color: p.brecha > 0 ? '#B45309' : '#047857' }}>
                                                            {p.brecha > 0 ? `+${p.brecha.toFixed(1)}%` : `${p.brecha.toFixed(1)}%`}
                                                        </td>
                                                        <td style={{ padding: '9px 8px', textAlign: 'right' }} onClick={e => e.stopPropagation()}>
                                                            {isEditing ? (
                                                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                                                    <input
                                                                        type="number"
                                                                        min="0"
                                                                        step="0.5"
                                                                        value={editingFranja.val}
                                                                        onChange={e => setEditingFranja({ ...editingFranja, val: e.target.value })}
                                                                        style={{ width: '48px', padding: '2px 4px', border: '1px solid #0284C7', borderRadius: '4px', fontSize: '0.74rem' }}
                                                                    />
                                                                    <button
                                                                        type="button"
                                                                        disabled={savingFranja}
                                                                        onClick={() => handleSaveFranja(p.prestador, editingFranja.val)}
                                                                        style={{ border: 'none', background: '#059669', color: '#fff', borderRadius: '4px', padding: '3px 5px', cursor: 'pointer' }}
                                                                    >
                                                                        <Save size={12} />
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setEditingFranja(null)}
                                                                        style={{ border: 'none', background: '#E2E8F0', color: '#334155', borderRadius: '4px', padding: '3px 5px', cursor: 'pointer' }}
                                                                    >
                                                                        <X size={12} />
                                                                    </button>
                                                                </div>
                                                            ) : (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setEditingFranja({ prestador: p.prestador, val: p.franjas || 1 })}
                                                                    title="Editar franjas semanales"
                                                                    style={{
                                                                        display: 'inline-flex', alignItems: 'center', gap: '4px',
                                                                        border: '1px solid #E2E8F0', background: '#F8FAFC', borderRadius: '6px',
                                                                        padding: '2px 7px', fontSize: '0.74rem', fontWeight: 700, color: '#334155', cursor: 'pointer',
                                                                    }}
                                                                >
                                                                    {p.franjas || '—'} <Edit3 size={11} color="#64748B" />
                                                                </button>
                                                            )}
                                                        </td>
                                                        <td style={{ padding: '9px 8px', textAlign: 'right', fontWeight: 600, color: '#334155' }}>
                                                            {p.consultasFranjaMes != null ? p.consultasFranjaMes.toFixed(1) : '—'}
                                                        </td>
                                                        <td style={{ padding: '9px 8px', textAlign: 'right', color: p.ausentismoPct > 15 ? '#DC2626' : '#475569' }}>
                                                            {p.ausentismoPct.toFixed(1)}%
                                                        </td>
                                                        <td style={{ padding: '9px 8px', textAlign: 'right', color: '#475569', whiteSpace: 'nowrap' }}>
                                                            {p.rx} / {p.tac} / {p.kinesio}
                                                        </td>
                                                        <td style={{ padding: '9px 8px', textAlign: 'left' }}>
                                                            {p.alerta ? (
                                                                <span style={{
                                                                    fontSize: '0.68rem', fontWeight: 700, padding: '2px 8px', borderRadius: '999px',
                                                                    background: p.alertaTipo === 'danger' ? '#FEF2F2' : '#FFFBEB',
                                                                    color: p.alertaTipo === 'danger' ? '#B91C1C' : '#B45309',
                                                                    border: `1px solid ${p.alertaTipo === 'danger' ? '#FECACA' : '#FDE68A'}`,
                                                                    whiteSpace: 'nowrap',
                                                                }}>
                                                                    {p.alerta}
                                                                </span>
                                                            ) : (
                                                                <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#059669' }}>✓ OK</span>
                                                            )}
                                                        </td>
                                                    </tr>
                                                    {isExp && (
                                                        <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0' }}>
                                                            <td colSpan={12} style={{ padding: '12px 16px' }}>
                                                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
                                                                    <div style={{ fontSize: '0.75rem', fontWeight: 700, color: NAVY }}>
                                                                        Desglose mensual — {p.prestador} (Presente: {p.presente} · Sobreturno: {p.sobreturno} · Ausentes: {p.ausentes} · Cx Susp: {p.cirugiasSusp})
                                                                    </div>
                                                                    <button
                                                                        type="button"
                                                                        onClick={(e) => { e.stopPropagation(); handleExportPrestadorExcel(p); }}
                                                                        style={{
                                                                            display: 'inline-flex', alignItems: 'center', gap: '6px',
                                                                            padding: '5px 11px', borderRadius: '7px',
                                                                            border: '1px solid #059669', background: '#ECFDF5', color: '#065F46',
                                                                            fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer',
                                                                        }}
                                                                    >
                                                                        <Download size={13} /> Descargar Excel del prestador
                                                                    </button>
                                                                </div>
                                                                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                                                    {p.monthlySeries.map(ms => (
                                                                        <div key={ms.ym} style={{
                                                                            background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '8px',
                                                                            padding: '7px 10px', minWidth: '125px', fontSize: '0.72rem',
                                                                        }}>
                                                                            <div style={{ fontWeight: 800, color: NAVY }}>{ms.ym}</div>
                                                                            <div>Cons: <strong>{ms.consultas}</strong> · Cx: <strong style={{ color: '#047857' }}>{ms.cirugias}</strong></div>
                                                                            <div style={{ color: '#64748B', fontSize: '0.68rem' }}>RX:{ms.rx} · TAC:{ms.tac} · Kine:{ms.kinesio}</div>
                                                                        </div>
                                                                    ))}
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    )}
                                                </React.Fragment>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}

                    {/* ═══ TAB 3: INDICADORES Y DERIVACIONES ═══ */}
                    {activeTab === 'indicadores' && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                            <div style={{
                                padding: '10px 14px', borderRadius: '10px',
                                background: '#ECFDF5', border: '1px solid #A7F3D0',
                                fontSize: '0.76rem', color: '#065F46', lineHeight: 1.45,
                            }}>
                                <strong>✅ Criterio de Derivaciones Captadas Reales:</strong> RX, TAC y Kinesiología contabilizan exclusivamente estudios{' '}
                                <strong>efectivamente realizados en el Sanatorio</strong> (visitas con asistencia <em>Presente / Sobreturno</em> en SALUS dentro de los 0 a 45 días posteriores a la consulta).{' '}
                                <strong>No</strong> se computan pedidos escritos en texto libre de comentarios evolutivos.
                            </div>
                            <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '16px' }}>
                                <div style={{ fontSize: '0.88rem', fontWeight: 800, color: NAVY, marginBottom: '12px' }}>
                                    Cadena de Valor Derivada Mensual (RX · TAC · Kinesiología captadas reales en Sanatorio)
                                </div>
                                <div style={{ width: '100%', height: '240px' }}>
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart data={analytics.monthlySeries}>
                                            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                                            <XAxis dataKey="ym" tick={{ fontSize: 11, fill: '#475569' }} />
                                            <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                                            <Tooltip contentStyle={TOOLTIP_STYLE} />
                                            <Legend wrapperStyle={{ fontSize: '0.75rem' }} />
                                            <Bar dataKey="rx" name="RX Captadas" fill="#0284C7" radius={[4, 4, 0, 0]} />
                                            <Bar dataKey="tac" name="TAC Captadas" fill="#6366F1" radius={[4, 4, 0, 0]} />
                                            <Bar dataKey="kinesio" name="Kinesiología Captada" fill="#10B981" radius={[4, 4, 0, 0]} />
                                        </BarChart>
                                    </ResponsiveContainer>
                                </div>
                            </div>

                            <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '16px' }}>
                                <div style={{ fontSize: '0.88rem', fontWeight: 800, color: NAVY, marginBottom: '12px' }}>
                                    Matriz de Indicadores del Servicio (Actual vs Objetivo Inicial)
                                </div>
                                <div style={{ overflowX: 'auto' }}>
                                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.77rem' }}>
                                        <thead>
                                            <tr style={{ background: '#F8FAFC', borderBottom: '2px solid #E2E8F0', color: '#475569', textAlign: 'left' }}>
                                                <th style={{ padding: '9px 10px' }}>Categoría</th>
                                                <th style={{ padding: '9px 10px' }}>Indicador</th>
                                                <th style={{ padding: '9px 10px' }}>Fórmula</th>
                                                <th style={{ padding: '9px 10px' }}>Actual</th>
                                                <th style={{ padding: '9px 10px' }}>Objetivo Inicial</th>
                                                <th style={{ padding: '9px 10px' }}>Semáforo</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {indicadoresMatriz.map((m, idx) => (
                                                <tr key={idx} style={{ borderBottom: '1px solid #F1F5F9' }}>
                                                    <td style={{ padding: '8px 10px', fontWeight: 700, color: NAVY }}>{m.cat}</td>
                                                    <td style={{ padding: '8px 10px', fontWeight: 600, color: '#0F172A' }}>{m.ind}</td>
                                                    <td style={{ padding: '8px 10px', color: '#64748B', fontSize: '0.73rem' }}>{m.formula}</td>
                                                    <td style={{ padding: '8px 10px', fontWeight: 800, color: '#0F172A' }}>{m.actual}</td>
                                                    <td style={{ padding: '8px 10px', color: '#475569' }}>{m.objetivo}</td>
                                                    <td style={{ padding: '8px 10px' }}>
                                                        <span style={{
                                                            fontSize: '0.68rem', fontWeight: 700, padding: '2px 8px', borderRadius: '999px',
                                                            background: m.ok ? '#ECFDF5' : '#FFFBEB',
                                                            color: m.ok ? '#047857' : '#B45309',
                                                            border: `1px solid ${m.ok ? '#A7F3D0' : '#FDE68A'}`,
                                                        }}>
                                                            {m.ok ? 'En meta' : 'Seguimiento'}
                                                        </span>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
