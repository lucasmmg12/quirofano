import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
    Activity, AlertTriangle, BarChart3, ChevronDown, ChevronRight,
    Download, Edit3, HeartPulse, RefreshCw, Save, Search, Target, Users, X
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
    isCirugiaCardiovascular,
    matchProviderName,
    getMonthListBetween,
    exportServicioExcel,
} from '../../services/gobServiciosClinicosService';

const NAVY = '#003B73';
const CARDIO_ACCENT = '#E11D48';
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

export default function CardiologiaDashboard({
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
    const [hemoDetalleRows, setHemoDetalleRows] = useState([]);
    const [franjasRows, setFranjasRows] = useState([]);
    const [surgeriesRows, setSurgeriesRows] = useState([]);
    const [includeChequeoEcg, setIncludeChequeoEcg] = useState(false);
    const [searchPrestador, setSearchPrestador] = useState('');
    const [expandedPrestador, setExpandedPrestador] = useState(null);
    const [editingFranja, setEditingFranja] = useState(null);
    const [savingFranja, setSavingFranja] = useState(false);
    const [selectedKpiFilter, setSelectedKpiFilter] = useState(null); // null | 'CONSULTORIO' | 'GUARDIA' | 'ECG' | 'ECODOPPLER' | 'FUNCIONALES' | 'HEMODINAMIA' | 'CX_CV'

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

    const effectiveDesde = fechaDesde || '2026-01-01';
    const effectiveHasta = fechaHasta || new Date().toISOString().slice(0, 10);

    const loadAll = useCallback(async () => {
        setLoading(true);
        try {
            const [prod, hemoDet, franjas, surgs] = await Promise.all([
                fetchServicioProduccionMensual('CARDIOLOGIA', effectiveDesde, effectiveHasta),
                fetchServicioProcedimientosDetalle('CARDIOLOGIA', 'HEMODINAMIA', effectiveDesde, effectiveHasta),
                fetchServicioFranjasConfig('CARDIOLOGIA'),
                fetchServicioSurgeries(effectiveDesde, effectiveHasta),
            ]);
            setProdRows(prod);
            setHemoDetalleRows(hemoDet);
            setFranjasRows(franjas);
            setSurgeriesRows(surgs);
        } catch (err) {
            console.error('[CardiologiaDashboard] Error cargando datos:', err);
            addToast?.('Error al cargar datos de Cardiología: ' + err.message, 'error');
        } finally {
            setLoading(false);
        }
    }, [effectiveDesde, effectiveHasta, addToast]);

    useEffect(() => {
        loadAll();
    }, [loadAll]);

    const monthsList = useMemo(() => getMonthListBetween(effectiveDesde, effectiveHasta), [effectiveDesde, effectiveHasta]);
    const monthsCount = Math.max(1, monthsList.length);

    const analytics = useMemo(() => {
        const franjasMap = new Map();
        for (const f of franjasRows) {
            franjasMap.set(String(f.prestador || '').trim().toUpperCase(), Number(f.franjas_semanales) || 0);
        }

        const providerMap = new Map();
        const monthlyMap = new Map();
        const monthsSet = new Set(monthsList);
        for (const ym of monthsList) {
            monthlyMap.set(ym, {
                ym, label: formatYmLabel(ym), consultas: 0, consultasConsultorio: 0, consultasGuardia: 0,
                ecg: 0, ecgConsultorio: 0, ecgConConsulta: 0, ecgGuardia: 0, ecgInternado: 0, ecgChequeo: 0,
                ecodoppler: 0, ergometria: 0, holterMapa: 0, interconsultas: 0,
                hemodinamia: 0, hemoPacientes: 0, cirugiaCv: 0, ausentes: 0,
            });
        }

        const isGuardiaAgenda = (name) => String(name || '').toUpperCase().includes('GUARDIA');

        const ensureProvider = (name) => {
            const k = String(name || 'EQUIPO CARDIOLOGIA').trim().toUpperCase();
            if (!providerMap.has(k)) {
                providerMap.set(k, {
                    prestador: k,
                    isGuardia: isGuardiaAgenda(k),
                    consultas: 0,
                    consultasConsultorio: 0,
                    consultasGuardia: 0,
                    presente: 0,
                    sobreturno: 0,
                    ausentes: 0,
                    ecg: 0,
                    ecgConConsulta: 0,
                    ecgGuardia: 0,
                    ecgInternado: 0,
                    ecgChequeo: 0,
                    ecodoppler: 0,
                    ergometria: 0,
                    holterMapa: 0,
                    interconsultas: 0,
                    hemodinamia: 0,
                    hemoPacientes: 0,
                    cirugiaCv: 0,
                    cirugiaCvSusp: 0,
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

            if (!p.byMonth.has(ym)) {
                p.byMonth.set(ym, { ym, consultas: 0, ecg: 0, ecodoppler: 0, ergometria: 0, holterMapa: 0, interconsultas: 0, hemodinamia: 0, cirugiaCv: 0 });
            }
            const pm = p.byMonth.get(ym);

            const pres = Number(r.asistidos_presente) || 0;
            const sob = Number(r.asistidos_sobreturno) || 0;
            const aus = Number(r.ausentes) || 0;
            const sinReg = Number(r.sin_registrar) || 0;
            const pacUnic = Number(r.pacientes_unicos) || 0;
            const asist = pres + sob;
            // En interconsultas de UCI muchas veces SALUS no marca Asistencia='Presente', se contabiliza el total registrado
            const valInter = asist > 0 ? asist : (asist + sinReg);

            if (r.categoria === 'CONSULTA') {
                p.consultas += asist;
                if (p.isGuardia || r.sede === 'GUARDIA') {
                    p.consultasGuardia += asist;
                    mBucket.consultasGuardia += asist;
                } else {
                    p.consultasConsultorio += asist;
                    mBucket.consultasConsultorio += asist;
                }
                p.presente += pres;
                p.sobreturno += sob;
                p.ausentes += aus;
                mBucket.consultas += asist;
                mBucket.ausentes += aus;
                pm.consultas += asist;
            } else if (r.categoria === 'ECG') {
                p.ecg += asist;
                p.ausentes += aus;
                mBucket.ecg += asist;
                mBucket.ecgConsultorio += asist;
                pm.ecg += asist;
            } else if (r.categoria === 'ECG_CON_CONSULTA') {
                // Descontado del total de ECG consultorio (se guarda para aviso transparente)
                p.ecgConConsulta += asist;
                mBucket.ecgConConsulta += asist;
            } else if (r.categoria === 'ECG_GUARDIA') {
                p.ecgGuardia += asist;
                mBucket.ecgGuardia += asist;
            } else if (r.categoria === 'ECG_INTERNADO') {
                p.ecgInternado += asist;
                mBucket.ecgInternado += asist;
            } else if (r.categoria === 'ECG_CHEQUEO') {
                p.ecgChequeo += asist;
                mBucket.ecgChequeo += asist;
            } else if (r.categoria === 'ECODOPPLER_CARDIO') {
                p.ecodoppler += asist;
                p.ausentes += aus;
                mBucket.ecodoppler += asist;
                pm.ecodoppler += asist;
            } else if (r.categoria === 'ERGOMETRIA') {
                p.ergometria += asist;
                p.ausentes += aus;
                mBucket.ergometria += asist;
                pm.ergometria += asist;
            } else if (r.categoria === 'HOLTER_MAPA') {
                p.holterMapa += asist;
                mBucket.holterMapa += asist;
                pm.holterMapa += asist;
            } else if (r.categoria === 'INTERCONSULTA') {
                p.interconsultas += valInter;
                mBucket.interconsultas += valInter;
                pm.interconsultas += valInter;
            } else if (r.categoria === 'HEMODINAMIA') {
                // Hemodinamia real desde VLISE_Visitas (Grupo Agenda HEMODINAMIA)
                const valHemo = asist > 0 ? asist : (asist + sinReg);
                p.hemodinamia += valHemo;
                p.hemoPacientes += pacUnic;
                mBucket.hemodinamia += valHemo;
                mBucket.hemoPacientes += pacUnic;
                pm.hemodinamia += valHemo;
            }
        }

        // Cruzar Cirugía Cardiovascular (Quirófano) desde `surgeries` — SEPARADA de Hemodinamia
        const knownProviders = Array.from(providerMap.keys());
        let totalCirugiaCv = 0;
        let totalCirugiaCvSusp = 0;

        for (const s of surgeriesRows) {
            if (!isCirugiaCardiovascular(s)) continue;
            const ym = String(s.fecha_cirugia || '').slice(0, 7);
            if (!monthsSet.has(ym)) continue;
            const susp = isSurgerySuspended(s);
            const matched = matchProviderName(s.medico, knownProviders);
            const targetKey = matched || String(s.medico || 'CIRUGIA CARDIOVASCULAR').trim().toUpperCase();
            const p = ensureProvider(targetKey);
            if (!p.byMonth.has(ym)) {
                p.byMonth.set(ym, { ym, consultas: 0, ecg: 0, ecodoppler: 0, ergometria: 0, holterMapa: 0, interconsultas: 0, hemodinamia: 0, cirugiaCv: 0 });
            }
            const pm = p.byMonth.get(ym);
            const mBucket = monthlyMap.get(ym);

            if (susp) {
                totalCirugiaCvSusp++;
                p.cirugiaCvSusp++;
            } else {
                totalCirugiaCv++;
                p.cirugiaCv++;
                pm.cirugiaCv++;
                if (mBucket) mBucket.cirugiaCv++;
            }
        }

        const allArr = Array.from(providerMap.values());
        const totalConsultas = allArr.reduce((acc, p) => acc + p.consultas, 0);
        const totalConsultasConsultorio = allArr.reduce((acc, p) => acc + p.consultasConsultorio, 0);
        const totalConsultasGuardia = allArr.reduce((acc, p) => acc + p.consultasGuardia, 0);
        const totalAusentes = allArr.reduce((acc, p) => acc + p.ausentes, 0);
        const totalEcgSoloConsultorio = allArr.reduce((acc, p) => acc + p.ecg, 0);
        const totalEcgConConsulta = allArr.reduce((acc, p) => acc + p.ecgConConsulta, 0);
        const totalEcgGuardia = allArr.reduce((acc, p) => acc + p.ecgGuardia, 0);
        const totalEcgInternado = allArr.reduce((acc, p) => acc + p.ecgInternado, 0);
        const totalEcgChequeo = allArr.reduce((acc, p) => acc + p.ecgChequeo, 0);
        const totalEcgConsultorio = totalEcgSoloConsultorio;
        const totalEcgEfectivo = totalEcgSoloConsultorio + (includeChequeoEcg ? totalEcgChequeo : 0);
        const totalEcodoppler = allArr.reduce((acc, p) => acc + p.ecodoppler, 0);
        const totalErgometria = allArr.reduce((acc, p) => acc + p.ergometria, 0);
        const totalHolterMapa = allArr.reduce((acc, p) => acc + p.holterMapa, 0);
        const totalInterconsultas = allArr.reduce((acc, p) => acc + p.interconsultas, 0);
        const totalHemoReal = allArr.reduce((acc, p) => acc + p.hemodinamia, 0);
        const totalHemoPacientes = allArr.reduce((acc, p) => acc + p.hemoPacientes, 0);
        const totalHemoSusp = totalCirugiaCvSusp;

        const totalEstudiosComp = totalEcgEfectivo + totalEcodoppler + totalErgometria + totalHolterMapa;
        const totalProduccionIntegral = totalConsultas + totalEstudiosComp + totalInterconsultas + totalHemoReal + totalCirugiaCv;
        const tasaAusentismo = (totalConsultas + totalEstudiosComp + totalAusentes) > 0
            ? (totalAusentes / (totalConsultas + totalEstudiosComp + totalAusentes)) * 100
            : 0;
        const ratioEstudiosPorConsulta = totalConsultas > 0 ? totalEstudiosComp / totalConsultas : 0;
        const convHemoPct = totalConsultas > 0 ? (totalHemoReal / totalConsultas) * 100 : 0;

        let totalFranjas = 0;
        const prestadores = allArr
            .map(p => {
                const ecgEff = p.ecg + (includeChequeoEcg ? p.ecgChequeo : 0);
                const totalEstudios = ecgEff + p.ecodoppler + p.ergometria + p.holterMapa;
                const totalIntegral = p.consultas + totalEstudios + p.interconsultas + p.hemodinamia;
                if (totalIntegral === 0) return null;

                let franjas = franjasMap.get(p.prestador) || 0;
                if (!franjas) {
                    const mk = matchProviderName(p.prestador, Array.from(franjasMap.keys()));
                    if (mk) franjas = franjasMap.get(mk) || 0;
                }
                totalFranjas += franjas;

                const pctIntegral = totalProduccionIntegral > 0 ? (totalIntegral / totalProduccionIntegral) * 100 : 0;
                const estudiosPorConsulta = p.consultas > 0 ? totalEstudios / p.consultas : null;
                const consultasMes = p.consultas / monthsCount;
                const consultasFranjaMes = franjas > 0 ? consultasMes / franjas : null;
                const ausentismoPct = (p.consultas + totalEstudios + p.ausentes) > 0
                    ? (p.ausentes / (p.consultas + totalEstudios + p.ausentes)) * 100
                    : 0;

                let alerta = '';
                let alertaTipo = 'ok';
                if (ausentismoPct > 15 && totalIntegral >= 40) {
                    alerta = 'Ausentismo > 15%';
                    alertaTipo = 'warning';
                } else if (p.consultas >= 50 && p.ecodoppler === 0 && p.ergometria === 0) {
                    alerta = 'Solo consulta / ECG';
                    alertaTipo = 'info';
                }

                return {
                    ...p,
                    ecgEff,
                    totalEstudios,
                    totalIntegral,
                    pctIntegral,
                    estudiosPorConsulta,
                    consultasMes,
                    franjas,
                    consultasFranjaMes,
                    ausentismoPct,
                    sedesLabel: Array.from(p.sedes).join(' · ') || '—',
                    alerta,
                    alertaTipo,
                    monthlySeries: Array.from(p.byMonth.values()).sort((a, b) => a.ym.localeCompare(b.ym)),
                };
            })
            .filter(Boolean)
            .sort((a, b) => b.totalIntegral - a.totalIntegral);

        const monthlySeries = Array.from(monthlyMap.values()).sort((a, b) => a.ym.localeCompare(b.ym));

        return {
            totalConsultas,
            totalConsultasConsultorio,
            totalConsultasGuardia,
            totalEcgConsultorio,
            totalEcgSoloConsultorio,
            totalEcgConConsulta,
            totalEcgGuardia,
            totalEcgInternado,
            totalEcgChequeo,
            totalEcgEfectivo,
            totalEcodoppler,
            totalErgometria,
            totalHolterMapa,
            totalInterconsultas,
            totalHemoReal,
            totalHemoPacientes,
            totalCirugiaCv,
            totalCirugiaCvSusp,
            totalHemoSusp,
            totalEstudiosComp,
            totalProduccionIntegral,
            totalAusentes,
            totalFranjas,
            tasaAusentismo,
            ratioEstudiosPorConsulta,
            convHemoPct,
            prestadores,
            monthlySeries,
            topIntegral: prestadores.find(p => !p.isGuardia) || prestadores[0] || null,
            topEcodoppler: [...prestadores].filter(p => !p.isGuardia).sort((a, b) => b.ecodoppler - a.ecodoppler)[0] || null,
        };
    }, [prodRows, franjasRows, surgeriesRows, monthsList, monthsCount, includeChequeoEcg]);

    const filteredPrestadores = useMemo(() => {
        if (!searchPrestador.trim()) return analytics.prestadores;
        const q = searchPrestador.trim().toUpperCase();
        return analytics.prestadores.filter(p => p.prestador.includes(q) || p.sedesLabel.includes(q));
    }, [analytics.prestadores, searchPrestador]);

    const handleSaveFranja = async (prestador, val) => {
        setSavingFranja(true);
        try {
            await upsertServicioFranjaConfig({
                servicio: 'CARDIOLOGIA',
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
        { cat: 'Producción ambulatoria', ind: 'Consultas Externas (Consultorio)', formula: 'Turnos Presente + Sobreturno (sin Guardia)', fuente: 'SALUS (VLISE_Visitas)', actual: `${analytics.totalConsultasConsultorio.toLocaleString('es-AR')} (${(analytics.totalConsultasConsultorio / monthsCount).toFixed(1)}/mes)`, objetivo: 'Tendencia creciente trimestral', ok: analytics.totalConsultasConsultorio > 0 },
        { cat: 'Guardia Cardiológica', ind: 'Consultas de Guardia Cardiológica', formula: 'Agenda Guardia Cardiológica asistidas', fuente: 'SALUS (Guardia Cardio)', actual: `${analytics.totalConsultasGuardia.toLocaleString('es-AR')} (${(analytics.totalConsultasGuardia / monthsCount).toFixed(1)}/mes)`, objetivo: 'Monitoreo demanda espontánea', ok: true },
        { cat: 'Electrocardiografía', ind: 'ECG Consultorio vs Guardia', formula: 'ECG Consultorio / ECG Guardia (sin Chequeo)', fuente: 'SALUS', actual: `${analytics.totalEcgSoloConsultorio.toLocaleString('es-AR')} Cons. · ${analytics.totalEcgGuardia.toLocaleString('es-AR')} Guardia`, objetivo: 'Cobertura integral consultorio/guardia', ok: analytics.totalEcgConsultorio > 0 },
        { cat: 'Electrocardiografía', ind: 'ECG de Chequeo Preventivo', formula: '(CHQ) Electrocardiograma Chequeo', fuente: 'SALUS (Chequeo)', actual: `${analytics.totalEcgChequeo.toLocaleString('es-AR')} (${(analytics.totalEcgChequeo / monthsCount).toFixed(1)}/mes)`, objetivo: 'Línea separada de control', ok: true },
        { cat: 'Ecodoppler', ind: 'Ecodoppler Cardiológico y Vascular', formula: 'Ecocardiogramas + Doppler Cardiopatías / Vascular', fuente: 'SALUS (filtrando no cardio)', actual: `${analytics.totalEcodoppler.toLocaleString('es-AR')} (${(analytics.totalEcodoppler / monthsCount).toFixed(1)}/mes)`, objetivo: 'Crecer captación interna >80%', ok: analytics.totalEcodoppler > 0 },
        { cat: 'Pruebas Funcionales', ind: 'Ergometrías realizadas', formula: '(CARD) Ergometría asistidas', fuente: 'SALUS', actual: `${analytics.totalErgometria.toLocaleString('es-AR')} (${(analytics.totalErgometria / monthsCount).toFixed(1)}/mes)`, objetivo: 'Optimizar ocupación de sala', ok: analytics.totalErgometria > 0 },
        { cat: 'Monitoreo Ambulatorio', ind: 'Holter / MAPA / Presurometría', formula: 'Estudios de monitoreo 24hs', fuente: 'SALUS', actual: `${analytics.totalHolterMapa.toLocaleString('es-AR')}`, objetivo: 'Ampliar disponibilidad de equipos', ok: analytics.totalHolterMapa > 0 },
        { cat: 'Internación / UCI', ind: 'Interconsultas Cardiológicas', formula: '(UCI) Interconsulta Cardiología + Piso', fuente: 'SALUS', actual: `${analytics.totalInterconsultas.toLocaleString('es-AR')}`, objetivo: 'Respuesta < 24hs en internación', ok: true },
        { cat: 'Hemodinamia / Cx', ind: 'Procedimientos Hemodinamia y Cardiovascular', formula: 'Procedimientos realizados (sin suspendidos)', fuente: 'Quirófano / Hemodinamia', actual: `${analytics.totalHemoReal} (${analytics.convHemoPct.toFixed(2)}% s/cons.)`, objetivo: 'Monitoreo de conversión', ok: true },
        { cat: 'Eficiencia Agenda', ind: 'Ausentismo Cardiología', formula: 'Ausentes / Total turnos × 100', fuente: 'SALUS (Asistencia)', actual: `${analytics.tasaAusentismo.toFixed(1)}%`, objetivo: '< 15% (ideal < 10%)', ok: analytics.tasaAusentismo < 15 },
        { cat: 'Producción Integral', ind: 'Estudios complementarios por consulta', formula: '(ECG + Ecodoppler + Ergometría + Holter) / Consultas', fuente: 'Tablero Integrado', actual: `${analytics.ratioEstudiosPorConsulta.toFixed(2)} est./cons.`, objetivo: 'Construir línea base 2026', ok: analytics.ratioEstudiosPorConsulta >= 1 },
    ]), [analytics, monthsCount]);

    const KPI_EXPORT_LABELS = {
        CONSULTORIO: 'Consultorio',
        GUARDIA: 'Guardia',
        ECG: 'ECG',
        ECODOPPLER: 'Ecodoppler',
        FUNCIONALES: 'Funcionales',
        HEMODINAMIA: 'Hemodinamia',
        CX_CV: 'Cx_CV_y_UCI',
    };

    const mapHemoDetalleToExcelRows = (rows) => (rows || [])
        .filter(r => isAsistenciaPresenteValida(r.asistencia))
        .map(r => ({
            'Fecha': r.fecha || '',
            'Hora Inicio': r.hora_inicio || '',
            'Hora Fin': r.hora_fin || '',
            'N° Admisión': r.numero_admision || '',
            'ID Visita': r.id_visita || '',
            'NHC': r.nhc || '',
            'DNI': r.dni || '',
            'Paciente': r.paciente || '',
            'Edad': r.edad ?? '',
            'Sexo': r.sexo || '',
            'Obra Social': r.obra_social || '',
            'N° Afiliado': r.numero_asegurado || '',
            'Prestador': r.prestador || '',
            'Categoría': r.categoria || '',
            'Procedimiento / Prestación': r.procedimiento || '',
            'Agenda': r.agenda || '',
            'Sede': r.sede || '',
            'Asistencia': r.asistencia || '',
            'Tipo Ingreso': r.tipo_ingreso || '',
            'Fecha Ingreso': r.fecha_ingreso ? String(r.fecha_ingreso).slice(0, 16).replace('T', ' ') : '',
            'Fecha Alta': r.fecha_alta ? String(r.fecha_alta).slice(0, 16).replace('T', ' ') : '',
            'Días Int.': r.dias_internacion ?? '',
            'Habitación': r.habitacion || '',
            'Servicio Admisión': r.servicio_admision || '',
            'N° Autorización': r.num_autorizacion || '',
            'Cirujano': r.cirujano || '',
            'Ayudante 1': r.ayudante1 || '',
            'Anestesista': r.anestesista || '',
            'Instrumentadora': r.instrumentadora || '',
            'Técnicos': r.tecnicos || '',
            'Duración (min)': r.duracion_min ?? '',
            'Estado Cirugía': r.estado_cirugia || '',
            'Comentarios': r.comentarios || '',
        }));

    const mapCxCvToExcelRows = (rows) => (rows || [])
        .filter(s => isCirugiaCardiovascular(s))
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

        // ─── EXPORTACIÓN CONTEXTUAL SEGÚN FILTRO KPI ACTIVO EN EL GRÁFICO ───
        if (activeFilter) {
            const filterConfigs = {
                HEMODINAMIA: {
                    slug: 'Hemodinamia',
                    title: 'Hemodinamia (Procedimientos en Sala)',
                    bannerMetric: `PROCEDIMIENTOS: ${analytics.totalHemoReal.toLocaleString('es-AR')}  |  PACIENTES ÚNICOS: ${analytics.totalHemoPacientes.toLocaleString('es-AR')}`,
                    resumen: [
                        ['Procedimientos de Hemodinamia (Sala)', analytics.totalHemoReal, `Prom: ${(analytics.totalHemoReal / monthsCount).toFixed(1)}/mes · Fuente: SALUS VLISE_Visitas`],
                        ['Pacientes únicos atendidos', analytics.totalHemoPacientes, `Promedio: ${analytics.totalHemoPacientes > 0 ? (analytics.totalHemoReal / analytics.totalHemoPacientes).toFixed(2) : '0.00'} proc./paciente`],
                        ['Prestadores activos en Hemodinamia', analytics.prestadores.filter(p => p.hemodinamia > 0).length, 'Con al menos 1 procedimiento en el período'],
                        ['Conversión sobre consultas cardiológicas', `${analytics.convHemoPct.toFixed(2)}%`, `${analytics.totalHemoReal} proc. sobre ${analytics.totalConsultas.toLocaleString('es-AR')} consultas`],
                    ],
                    evolucion: [
                        ...analytics.monthlySeries.map(m => ({
                            'Mes': m.ym,
                            'Procedimientos Hemodinamia': m.hemodinamia,
                            'Pacientes Únicos': m.hemoPacientes,
                            'Proc. / Paciente': m.hemoPacientes > 0 ? Number((m.hemodinamia / m.hemoPacientes).toFixed(2)) : 0,
                        })),
                        {
                            'Mes': 'TOTAL',
                            'Procedimientos Hemodinamia': analytics.totalHemoReal,
                            'Pacientes Únicos': analytics.totalHemoPacientes,
                            'Proc. / Paciente': analytics.totalHemoPacientes > 0 ? Number((analytics.totalHemoReal / analytics.totalHemoPacientes).toFixed(2)) : 0,
                        },
                    ],
                    prestadores: analytics.prestadores
                        .filter(p => p.hemodinamia > 0)
                        .sort((a, b) => b.hemodinamia - a.hemodinamia)
                        .map((p, idx) => ({
                            '#': idx + 1,
                            'Prestador': p.prestador,
                            'Sede': p.sedesLabel,
                            'Procedimientos Hemodinamia': p.hemodinamia,
                            '% Hemodinamia': analytics.totalHemoReal > 0 ? `${((p.hemodinamia / analytics.totalHemoReal) * 100).toFixed(1)}%` : '0.0%',
                            'Pacientes Únicos': p.hemoPacientes,
                            'Prom. Mensual': Number((p.hemodinamia / monthsCount).toFixed(1)),
                            ...addMonthlyCols(p, pm => pm.hemodinamia || 0),
                        })),
                    detalle: mapHemoDetalleToExcelRows(hemoDetalleRows),
                    detalleSheetName: 'Detalle Hemodinamia',
                    detalleSubtitle: 'Detalle Nominal de Procedimientos de Hemodinamia (Admisión, Paciente, Prestador y Cirugía)',
                    metodologia: [
                        ['Tema', 'Definición', 'Uso práctico', 'Alerta'],
                        ['Hemodinamia (Sala)', 'Procedimientos del grupo de agenda HEMODINAMIA en SALUS (VLISE_Visitas), separado de Cirugía Cardiovascular en Quirófano', 'Conciliado con facturación y control mensual de sala', 'Un mismo paciente puede tener más de 1 procedimiento en el mismo mes'],
                    ],
                },
                CONSULTORIO: {
                    slug: 'Consultas_Consultorio',
                    title: 'Consultas Externas (Consultorio)',
                    bannerMetric: `CONSULTAS CONSULTORIO: ${analytics.totalConsultasConsultorio.toLocaleString('es-AR')}  |  PROM: ${(analytics.totalConsultasConsultorio / monthsCount).toFixed(1)}/MES`,
                    resumen: [
                        ['Consultas Externas (Consultorio)', analytics.totalConsultasConsultorio, `Prom: ${(analytics.totalConsultasConsultorio / monthsCount).toFixed(1)}/mes (excluye Guardia)`],
                        ['Prestadores activos en Consultorio', analytics.prestadores.filter(p => p.consultasConsultorio > 0).length, 'Especialidad Cardiología (+ Gerbec)'],
                        ['Ausentismo general', `${analytics.tasaAusentismo.toFixed(1)}%`, 'Meta < 15%'],
                    ],
                    evolucion: [
                        ...analytics.monthlySeries.map(m => ({ 'Mes': m.ym, 'Consultas Consultorio': m.consultasConsultorio })),
                        { 'Mes': 'TOTAL', 'Consultas Consultorio': analytics.totalConsultasConsultorio },
                    ],
                    prestadores: analytics.prestadores
                        .filter(p => p.consultasConsultorio > 0)
                        .sort((a, b) => b.consultasConsultorio - a.consultasConsultorio)
                        .map((p, idx) => ({
                            '#': idx + 1,
                            'Prestador': p.prestador,
                            'Sede': p.sedesLabel,
                            'Consultas Consultorio': p.consultasConsultorio,
                            '% del Total': analytics.totalConsultasConsultorio > 0 ? `${((p.consultasConsultorio / analytics.totalConsultasConsultorio) * 100).toFixed(1)}%` : '0.0%',
                            'Prom. Mensual': Number((p.consultasConsultorio / monthsCount).toFixed(1)),
                            'Franjas': p.franjas,
                            ...addMonthlyCols(p, pm => pm.consultas || 0),
                        })),
                    metodologia: [
                        ['Tema', 'Definición', 'Uso práctico', 'Alerta'],
                        ['Consultas Consultorio', 'Turnos Presente + Sobreturno de agendas de consultorio cardiológico (excluye Guardia)', 'Mide demanda ambulatoria programada', 'Solo prestadores de especialidad Cardiología (+ Gerbec)'],
                    ],
                },
                GUARDIA: {
                    slug: 'Guardia_Cardiologica',
                    title: 'Guardia Cardiológica (Consultas + ECG)',
                    bannerMetric: `CONSULTAS GUARDIA: ${analytics.totalConsultasGuardia.toLocaleString('es-AR')}  |  ECG GUARDIA: ${analytics.totalEcgGuardia.toLocaleString('es-AR')}`,
                    resumen: [
                        ['Consultas Guardia Cardiológica', analytics.totalConsultasGuardia, `Prom: ${(analytics.totalConsultasGuardia / monthsCount).toFixed(1)}/mes`],
                        ['ECG Guardia Cardiológica', analytics.totalEcgGuardia, `Prom: ${(analytics.totalEcgGuardia / monthsCount).toFixed(1)}/mes`],
                        ['Total prestaciones Guardia', analytics.totalConsultasGuardia + analytics.totalEcgGuardia, 'Separado de consultorio programado'],
                    ],
                    evolucion: [
                        ...analytics.monthlySeries.map(m => ({ 'Mes': m.ym, 'Consultas Guardia': m.consultasGuardia, 'ECG Guardia': m.ecgGuardia, 'Total Guardia': m.consultasGuardia + m.ecgGuardia })),
                        { 'Mes': 'TOTAL', 'Consultas Guardia': analytics.totalConsultasGuardia, 'ECG Guardia': analytics.totalEcgGuardia, 'Total Guardia': analytics.totalConsultasGuardia + analytics.totalEcgGuardia },
                    ],
                    prestadores: analytics.prestadores
                        .filter(p => (p.consultasGuardia + p.ecgGuardia) > 0)
                        .sort((a, b) => (b.consultasGuardia + b.ecgGuardia) - (a.consultasGuardia + a.ecgGuardia))
                        .map((p, idx) => ({
                            '#': idx + 1,
                            'Prestador / Agenda': p.prestador,
                            'Sede': p.sedesLabel,
                            'Consultas Guardia': p.consultasGuardia,
                            'ECG Guardia': p.ecgGuardia,
                            'Total Guardia': p.consultasGuardia + p.ecgGuardia,
                        })),
                    metodologia: [
                        ['Tema', 'Definición', 'Uso práctico', 'Alerta'],
                        ['Guardia Cardiológica', 'Consultas y ECG realizados en agenda de Guardia Cardiológica', 'Monitoreo de demanda espontánea', 'Separado de consultorio ambulatorio'],
                    ],
                },
                ECG: {
                    slug: 'ECG_Consultorio',
                    title: includeChequeoEcg ? 'ECG Consultorio + Chequeo' : 'ECG Consultorio (Depurado)',
                    bannerMetric: `ECG CONSULTORIO: ${analytics.totalEcgSoloConsultorio.toLocaleString('es-AR')}  |  DESCONTADOS C/CONSULTA: ${analytics.totalEcgConConsulta}`,
                    resumen: [
                        ['ECG Consultorio (Depurado)', analytics.totalEcgSoloConsultorio, `Prom: ${(analytics.totalEcgSoloConsultorio / monthsCount).toFixed(1)}/mes`],
                        ['ECG descontados (mismo día que Consulta)', analytics.totalEcgConConsulta, 'Doble carga OS (Provincia/OSDE) depurada'],
                        ['ECG Guardia Cardiológica (separado)', analytics.totalEcgGuardia, 'No suma en consultorio'],
                        ['ECG Internación / UCI (separado)', analytics.totalEcgInternado, 'No suma en consultorio'],
                        ['ECG Chequeo Preventivo', analytics.totalEcgChequeo, includeChequeoEcg ? 'Incluido por toggle' : 'Separado (toggle desactivado)'],
                    ],
                    evolucion: [
                        ...analytics.monthlySeries.map(m => ({
                            'Mes': m.ym,
                            'ECG Consultorio': m.ecgConsultorio,
                            'ECG Descontados c/Consulta': m.ecgConConsulta,
                            ...(includeChequeoEcg ? { 'ECG Chequeo': m.ecgChequeo } : {}),
                        })),
                        {
                            'Mes': 'TOTAL',
                            'ECG Consultorio': analytics.totalEcgSoloConsultorio,
                            'ECG Descontados c/Consulta': analytics.totalEcgConConsulta,
                            ...(includeChequeoEcg ? { 'ECG Chequeo': analytics.totalEcgChequeo } : {}),
                        },
                    ],
                    prestadores: analytics.prestadores
                        .map(p => ({ p, val: (p.isGuardia ? 0 : p.ecg) + (includeChequeoEcg ? p.ecgChequeo : 0) }))
                        .filter(x => x.val > 0)
                        .sort((a, b) => b.val - a.val)
                        .map(({ p, val }, idx) => ({
                            '#': idx + 1,
                            'Prestador': p.prestador,
                            'Sede': p.sedesLabel,
                            'ECG Consultorio': p.isGuardia ? 0 : p.ecg,
                            ...(includeChequeoEcg ? { 'ECG Chequeo': p.ecgChequeo } : {}),
                            'Descontados c/Consulta': p.ecgConConsulta,
                            'Total ECG': val,
                            ...addMonthlyCols(p, pm => pm.ecg || 0),
                        })),
                    metodologia: [
                        ['Tema', 'Definición', 'Uso práctico', 'Alerta'],
                        ['ECG Depurado', 'Excluye ECG realizados el mismo día que una Consulta Cardiológica para el mismo paciente', 'Evita inflar producción por doble facturación OS', 'ECG de Guardia, Internado y Chequeo se informan por separado'],
                    ],
                },
                ECODOPPLER: {
                    slug: 'Ecodoppler_Cardiologico',
                    title: 'Ecodoppler Cardiológico y Vascular',
                    bannerMetric: `ECODOPPLER CARDIO: ${analytics.totalEcodoppler.toLocaleString('es-AR')}  |  PROM: ${(analytics.totalEcodoppler / monthsCount).toFixed(1)}/MES`,
                    resumen: [
                        ['Ecodoppler Cardiológico y Vascular', analytics.totalEcodoppler, `Prom: ${(analytics.totalEcodoppler / monthsCount).toFixed(1)}/mes`],
                        ['Prestadores activos Ecodoppler', analytics.prestadores.filter(p => p.ecodoppler > 0).length, 'Solo Cardiología (+ Gerbec)'],
                    ],
                    evolucion: [
                        ...analytics.monthlySeries.map(m => ({ 'Mes': m.ym, 'Ecodoppler Cardiológico': m.ecodoppler })),
                        { 'Mes': 'TOTAL', 'Ecodoppler Cardiológico': analytics.totalEcodoppler },
                    ],
                    prestadores: analytics.prestadores
                        .filter(p => p.ecodoppler > 0)
                        .sort((a, b) => b.ecodoppler - a.ecodoppler)
                        .map((p, idx) => ({
                            '#': idx + 1,
                            'Prestador': p.prestador,
                            'Sede': p.sedesLabel,
                            'Ecodoppler Cardio': p.ecodoppler,
                            '% Ecodoppler': analytics.totalEcodoppler > 0 ? `${((p.ecodoppler / analytics.totalEcodoppler) * 100).toFixed(1)}%` : '0.0%',
                            'Prom. Mensual': Number((p.ecodoppler / monthsCount).toFixed(1)),
                            ...addMonthlyCols(p, pm => pm.ecodoppler || 0),
                        })),
                    metodologia: [
                        ['Tema', 'Definición', 'Uso práctico', 'Alerta'],
                        ['Ecodoppler Cardiológico', 'Ecocardiogramas y Doppler vasculares realizados por especialistas de Cardiología (+ Gerbec)', 'Excluye ecografistas generales (Lara, Espíndola, De Giovanetti, etc.)', 'Mide producción real del servicio de Cardiología'],
                    ],
                },
                FUNCIONALES: {
                    slug: 'Ergometrias_y_Holter',
                    title: 'Ergometrías + Holter / MAPA',
                    bannerMetric: `ERGOMETRÍAS: ${analytics.totalErgometria}  |  HOLTER / MAPA: ${analytics.totalHolterMapa}`,
                    resumen: [
                        ['Ergometrías', analytics.totalErgometria, `Prom: ${(analytics.totalErgometria / monthsCount).toFixed(1)}/mes`],
                        ['Holter / MAPA / Presurometría', analytics.totalHolterMapa, `Prom: ${(analytics.totalHolterMapa / monthsCount).toFixed(1)}/mes`],
                        ['Total Estudios Funcionales', analytics.totalErgometria + analytics.totalHolterMapa, 'Ergometrías + Holter/MAPA'],
                    ],
                    evolucion: [
                        ...analytics.monthlySeries.map(m => ({ 'Mes': m.ym, 'Ergometrías': m.ergometria, 'Holter / MAPA': m.holterMapa, 'Total Funcionales': m.ergometria + m.holterMapa })),
                        { 'Mes': 'TOTAL', 'Ergometrías': analytics.totalErgometria, 'Holter / MAPA': analytics.totalHolterMapa, 'Total Funcionales': analytics.totalErgometria + analytics.totalHolterMapa },
                    ],
                    prestadores: analytics.prestadores
                        .filter(p => (p.ergometria + p.holterMapa) > 0)
                        .sort((a, b) => (b.ergometria + b.holterMapa) - (a.ergometria + a.holterMapa))
                        .map((p, idx) => ({
                            '#': idx + 1,
                            'Prestador': p.prestador,
                            'Sede': p.sedesLabel,
                            'Ergometrías': p.ergometria,
                            'Holter / MAPA': p.holterMapa,
                            'Total Funcionales': p.ergometria + p.holterMapa,
                            ...addMonthlyCols(p, pm => (pm.ergometria || 0) + (pm.holterMapa || 0)),
                        })),
                    metodologia: [
                        ['Tema', 'Definición', 'Uso práctico', 'Alerta'],
                        ['Estudios Funcionales', 'Ergometrías y monitoreos ambulatorios Holter / MAPA asistidos', 'Control de ocupación de equipos funcionales', 'Fuente SALUS VLISE_Visitas'],
                    ],
                },
                CX_CV: {
                    slug: 'Cirugia_CV_e_Interconsultas',
                    title: 'Cirugía Cardiovascular (Quirófano) + Interconsultas UCI',
                    bannerMetric: `CIRUGÍA CV: ${analytics.totalCirugiaCv}  |  INTERCONSULTAS UCI/PISO: ${analytics.totalInterconsultas}`,
                    resumen: [
                        ['Cirugía Cardiovascular (Quirófano)', analytics.totalCirugiaCv, `Suspendidas: ${analytics.totalCirugiaCvSusp}`],
                        ['Interconsultas UCI / Piso', analytics.totalInterconsultas, `Prom: ${(analytics.totalInterconsultas / monthsCount).toFixed(1)}/mes`],
                        ['Total Cx CV + Interconsultas', analytics.totalCirugiaCv + analytics.totalInterconsultas, 'Separado de Hemodinamia (Sala)'],
                    ],
                    evolucion: [
                        ...analytics.monthlySeries.map(m => ({ 'Mes': m.ym, 'Cirugía CV (Quirófano)': m.cirugiaCv, 'Interconsultas UCI/Piso': m.interconsultas })),
                        { 'Mes': 'TOTAL', 'Cirugía CV (Quirófano)': analytics.totalCirugiaCv, 'Interconsultas UCI/Piso': analytics.totalInterconsultas },
                    ],
                    prestadores: analytics.prestadores
                        .filter(p => (p.cirugiaCv + p.interconsultas) > 0)
                        .sort((a, b) => (b.cirugiaCv + b.interconsultas) - (a.cirugiaCv + a.interconsultas))
                        .map((p, idx) => ({
                            '#': idx + 1,
                            'Prestador': p.prestador,
                            'Sede': p.sedesLabel,
                            'Cirugía CV (Quirófano)': p.cirugiaCv,
                            'Interconsultas UCI/Piso': p.interconsultas,
                            'Total': p.cirugiaCv + p.interconsultas,
                            ...addMonthlyCols(p, pm => (pm.cirugiaCv || 0) + (pm.interconsultas || 0)),
                        })),
                    detalle: mapCxCvToExcelRows(surgeriesRows),
                    detalleSheetName: 'Detalle Cirugias CV',
                    detalleSubtitle: 'Detalle Nominal de Cirugías Cardiovasculares (Quirófano)',
                    metodologia: [
                        ['Tema', 'Definición', 'Uso práctico', 'Alerta'],
                        ['Cx CV e Interconsultas', 'Cirugía Cardiovascular desde tabla surgeries (Quirófano) + Interconsultas cardiológicas de UCI/Piso', 'Separado explícitamente de Hemodinamia en sala', 'Excluye cirugías suspendidas'],
                    ],
                },
            };

            const cfg = filterConfigs[activeFilter];
            if (cfg) {
                try {
                    let detalleForExport = cfg.detalle || [];
                    if (detalleForExport.length === 0) {
                        const catMap = {
                            CONSULTORIO: ['CONSULTA'],
                            GUARDIA: ['CONSULTA', 'ECG_GUARDIA'],
                            ECG: includeChequeoEcg ? ['ECG', 'ECG_CHEQUEO'] : ['ECG'],
                            ECODOPPLER: ['ECODOPPLER_CARDIO'],
                            FUNCIONALES: ['ERGOMETRIA', 'HOLTER_MAPA'],
                        };
                        const cats = catMap[activeFilter];
                        if (cats) {
                            const rawDet = await fetchServicioProcedimientosDetalle('CARDIOLOGIA', cats, effectiveDesde, effectiveHasta);
                            const filteredDet = activeFilter === 'GUARDIA'
                                ? rawDet.filter(r => String(r.sede || '').toUpperCase().includes('GUARDIA') || String(r.prestador || '').toUpperCase().includes('GUARDIA') || r.categoria === 'ECG_GUARDIA')
                                : (activeFilter === 'CONSULTORIO'
                                    ? rawDet.filter(r => !String(r.sede || '').toUpperCase().includes('GUARDIA') && !String(r.prestador || '').toUpperCase().includes('GUARDIA'))
                                    : rawDet);
                            detalleForExport = mapHemoDetalleToExcelRows(filteredDet);
                        }
                    }
                    await exportServicioExcel({
                        filename: `Cardiologia_${cfg.slug}_${effectiveDesde}_${effectiveHasta}.xlsx`,
                        tituloServicio: `Cardiología — ${cfg.title}`,
                        periodoBanner: `PERÍODO: ${effectiveDesde} AL ${effectiveHasta} (${monthsCount} MESES)  |  FILTRO ACTIVO: ${cfg.title.toUpperCase()}  |  ${cfg.bannerMetric}`,
                        resumenRows: cfg.resumen,
                        evolucionRows: cfg.evolucion,
                        evolucionSubtitle: `Evolución Mensual — ${cfg.title}`,
                        prestadoresRows: cfg.prestadores,
                        prestadoresSubtitle: `Ranking y Detalle Mensual — ${cfg.title}`,
                        detalleRows: detalleForExport,
                        detalleSheetName: cfg.detalleSheetName || 'Detalle Atenciones',
                        detalleSubtitle: cfg.detalleSubtitle || `Detalle Nominal de Atenciones — ${cfg.title}`,
                        indicadoresRows: [],
                        metodologiaRows: cfg.metodologia,
                    });
                    addToast?.(`Excel filtrado de ${cfg.title} generado`, 'success');
                } catch (err) {
                    addToast?.('Error al exportar Excel: ' + err.message, 'error');
                }
                return;
            }
        }

        // ─── EXPORTACIÓN GENERAL (SIN FILTRO KPI ACTIVO) ───
        const resumenRows = [
            ['Producción Integral Cardiológica', analytics.totalProduccionIntegral, 'Consultas + Estudios + Interconsultas + Hemodinamia + Cx CV'],
            ['Consultas Externas (Consultorio)', analytics.totalConsultasConsultorio, `Prom: ${(analytics.totalConsultasConsultorio / monthsCount).toFixed(1)}/mes (excluye Guardia)`],
            ['Consultas de Guardia Cardiológica', analytics.totalConsultasGuardia, `Prom: ${(analytics.totalConsultasGuardia / monthsCount).toFixed(1)}/mes (demanda en Guardia)`],
            ['Consultas Totales (Consultorio + Guardia)', analytics.totalConsultas, `Prom: ${(analytics.totalConsultas / monthsCount).toFixed(1)}/mes`],
            ['ECG Consultorio (Depurado)', analytics.totalEcgSoloConsultorio, `Descontados c/Consulta: ${analytics.totalEcgConConsulta}`],
            ['ECG Guardia Cardiológica', analytics.totalEcgGuardia, `Prom: ${(analytics.totalEcgGuardia / monthsCount).toFixed(1)}/mes`],
            ['ECG Chequeo Preventivo', analytics.totalEcgChequeo, includeChequeoEcg ? 'Incluido en totales' : 'Separado (toggle desactivado)'],
            ['Ecodoppler Cardiológico y Vascular', analytics.totalEcodoppler, `Prom: ${(analytics.totalEcodoppler / monthsCount).toFixed(1)}/mes`],
            ['Ergometrías', analytics.totalErgometria, `Prom: ${(analytics.totalErgometria / monthsCount).toFixed(1)}/mes`],
            ['Holter / MAPA / Presurometría', analytics.totalHolterMapa, 'Monitoreo ambulatorio'],
            ['Hemodinamia (Sala · VLISE_Visitas)', analytics.totalHemoReal, `Pacientes únicos: ${analytics.totalHemoPacientes}`],
            ['Cirugía Cardiovascular (Quirófano)', analytics.totalCirugiaCv, `Suspendidas: ${analytics.totalCirugiaCvSusp}`],
            ['Interconsultas UCI / Piso', analytics.totalInterconsultas, 'Cobertura en internación'],
            ['Ausentismo general', `${analytics.tasaAusentismo.toFixed(1)}%`, 'Meta < 15%'],
        ];

        const evolucionRows = [
            ...analytics.monthlySeries.map(m => ({
                'Mes': m.ym,
                'Consultas Consultorio': m.consultasConsultorio,
                'Consultas Guardia': m.consultasGuardia,
                'ECG Consultorio': m.ecgConsultorio,
                'Ecodoppler Cardio': m.ecodoppler,
                'Ergometrías': m.ergometria,
                'Holter / MAPA': m.holterMapa,
                'Hemodinamia (Sala)': m.hemodinamia,
                'Cx Cardiovascular': m.cirugiaCv,
                'Interconsultas UCI': m.interconsultas,
            })),
            {
                'Mes': 'TOTAL',
                'Consultas Consultorio': analytics.totalConsultasConsultorio,
                'Consultas Guardia': analytics.totalConsultasGuardia,
                'ECG Consultorio': analytics.totalEcgSoloConsultorio,
                'Ecodoppler Cardio': analytics.totalEcodoppler,
                'Ergometrías': analytics.totalErgometria,
                'Holter / MAPA': analytics.totalHolterMapa,
                'Hemodinamia (Sala)': analytics.totalHemoReal,
                'Cx Cardiovascular': analytics.totalCirugiaCv,
                'Interconsultas UCI': analytics.totalInterconsultas,
            },
        ];

        const prestadoresRows = analytics.prestadores.map(p => ({
            'Prestador / Agenda': p.prestador,
            'Sede': p.sedesLabel,
            'Producción Total': p.totalIntegral,
            '% Total': `${p.pctIntegral.toFixed(1)}%`,
            'Ámbito': p.isGuardia ? 'GUARDIA' : 'CONSULTORIO',
            'Cons. Consultorio': p.consultasConsultorio,
            'Cons. Guardia': p.consultasGuardia,
            'ECG Consultorio': p.isGuardia ? 0 : p.ecg,
            'ECG Guardia': p.ecgGuardia,
            'ECG Chequeo': p.ecgChequeo,
            'Ecodoppler Cardio': p.ecodoppler,
            'Ergometrías': p.ergometria,
            'Holter / MAPA': p.holterMapa,
            'Hemodinamia (Sala)': p.hemodinamia,
            'Cx Cardiovascular': p.cirugiaCv,
            'Interconsultas': p.interconsultas,
            'Estudios / Consulta': p.estudiosPorConsulta != null ? Number(p.estudiosPorConsulta.toFixed(2)) : '',
            'Franjas': p.franjas,
            'Ausentismo %': `${p.ausentismoPct.toFixed(1)}%`,
            'Alerta': p.alerta || 'OK',
        }));

        const indicadoresRows = indicadoresMatriz.map(m => ({
            'Categoría': m.cat,
            'Indicador': m.ind,
            'Fórmula': m.formula,
            'Fuente': m.fuente,
            'Actual': m.actual,
            'Objetivo Inicial': m.objetivo,
            'Estado': m.ok ? 'En meta / OK' : 'Seguimiento',
        }));

        const metodologiaRows = [
            ['Tema', 'Definición', 'Uso práctico', 'Alerta'],
            ['Ecodoppler Cardiológico/Vascular', 'Incluye Ecocardiogramas, Doppler Cardiopatías, Cardio Fetal y Doppler Vascular periférico/cuello', 'Mide capacidad diagnóstica cardiológica real', 'Excluye dopplers obstétricos/ginecológicos/testiculares de ecografía general'],
            ['ECG Consultorio vs Chequeo', 'Separación explícita entre (CARD) ECG en consultorio y (CHQ) ECG Chequeo, descontando ECG realizados el mismo día que una Consulta', 'Evita distorsionar los ratios de demanda clínica de consultorio', 'Toggle superior permite unificar o separar ambos volúmenes'],
            ['Hemodinamia vs Cx Cardiovascular', 'Hemodinamia desde SALUS VLISE_Visitas (Grupo Agenda HEMODINAMIA); Cirugía Cardiovascular desde surgeries (Quirófano)', 'Separación exacta entre sala de Hemodinamia y Quirófano', 'Conciliado con facturación'],
        ];

        try {
            await exportServicioExcel({
                filename: `Informe_Indicadores_Cardiologia_${effectiveDesde}_${effectiveHasta}.xlsx`,
                tituloServicio: 'Servicio de Cardiología, Ecodoppler y Estudios',
                periodoBanner: `PERÍODO ANALIZADO: ${effectiveDesde} AL ${effectiveHasta} (${monthsCount} MESES)  |  PRODUCCIÓN TOTAL: ${analytics.totalProduccionIntegral.toLocaleString('es-AR')}  |  CONSULTAS: ${analytics.totalConsultas.toLocaleString('es-AR')}  |  HEMODINAMIA: ${analytics.totalHemoReal}`,
                resumenRows,
                evolucionRows,
                evolucionSubtitle: 'Evolución Mensual Integral',
                prestadoresRows,
                detalleRows: mapHemoDetalleToExcelRows(hemoDetalleRows),
                detalleSheetName: 'Detalle Hemodinamia',
                detalleSubtitle: 'Detalle Nominal de Procedimientos de Hemodinamia (Admisión y Cirugía)',
                indicadoresRows,
                metodologiaRows,
            });
            addToast?.('Excel institucional de Cardiología generado (5 hojas)', 'success');
        } catch (err) {
            addToast?.('Error al exportar Excel: ' + err.message, 'error');
        }
    };

    const handleExportPrestadorExcel = async (p) => {
        if (!p) return;
        const provKey = String(p.prestador || '').trim().toUpperCase();
        const provProdRows = prodRows
            .filter(r => String(r.prestador || 'EQUIPO CARDIOLOGIA').trim().toUpperCase() === provKey)
            .sort((a, b) => String(a.anio_mes || '').localeCompare(String(b.anio_mes || '')) || String(a.categoria || '').localeCompare(String(b.categoria || '')));

        const provSurgeries = surgeriesRows
            .filter(s => isCirugiaCardiovascular(s) && (matchProviderName(s.medico, [provKey]) || String(s.medico || '').trim().toUpperCase() === provKey))
            .sort((a, b) => String(a.fecha_cirugia || '').localeCompare(String(b.fecha_cirugia || '')));

        const resumenRows = [
            ['Prestador / Agenda', p.prestador, `Sede(s): ${p.sedesLabel} · Ámbito: ${p.isGuardia ? 'GUARDIA' : 'CONSULTORIO'}`],
            ['Producción Integral Total', p.totalIntegral, `${p.pctIntegral.toFixed(1)}% del servicio de Cardiología`],
            ['Consultas Externas (Consultorio)', p.consultasConsultorio, `Presente: ${p.presente} · Sobreturno: ${p.sobreturno}`],
            ['Consultas Guardia Cardiológica', p.consultasGuardia, `ECG Guardia: ${p.ecgGuardia}`],
            ['ECG Consultorio (Depurado)', p.ecg, `Descontados c/Consulta: ${p.ecgConConsulta} · Chequeo: ${p.ecgChequeo}`],
            ['Ecodoppler Cardiológico y Vascular', p.ecodoppler, `Prom: ${(p.ecodoppler / monthsCount).toFixed(1)}/mes`],
            ['Ergometrías', p.ergometria, `Prom: ${(p.ergometria / monthsCount).toFixed(1)}/mes`],
            ['Holter / MAPA', p.holterMapa, 'Monitoreo ambulatorio'],
            ['Hemodinamia (Sala · VLISE_Visitas)', p.hemodinamia, `Pacientes únicos: ${p.hemoPacientes}`],
            ['Cirugía Cardiovascular (Quirófano)', p.cirugiaCv, `Suspendidas: ${p.cirugiaCvSusp}`],
            ['Interconsultas UCI / Piso', p.interconsultas, 'Cobertura en internación'],
            ['Ausentes / Tasa de Ausentismo', `${p.ausentes} (${p.ausentismoPct.toFixed(1)}%)`, `Franjas configuradas: ${p.franjas || 'Sin definir'}`],
        ];

        const evolucionRows = [
            ...p.monthlySeries.map(ms => ({
                'Mes': ms.ym,
                'Consultas': ms.consultas,
                'ECG': ms.ecg,
                'Ecodoppler': ms.ecodoppler,
                'Ergometrías': ms.ergometria,
                'Holter / MAPA': ms.holterMapa,
                'Interconsultas UCI': ms.interconsultas,
                'Hemodinamia (Sala)': ms.hemodinamia,
                'Cirugía CV': ms.cirugiaCv,
                'Total Mes': ms.consultas + ms.ecg + ms.ecodoppler + ms.ergometria + ms.holterMapa + ms.interconsultas + ms.hemodinamia + ms.cirugiaCv,
            })),
            {
                'Mes': 'TOTAL',
                'Consultas': p.consultas,
                'ECG': p.ecg,
                'Ecodoppler': p.ecodoppler,
                'Ergometrías': p.ergometria,
                'Holter / MAPA': p.holterMapa,
                'Interconsultas UCI': p.interconsultas,
                'Hemodinamia (Sala)': p.hemodinamia,
                'Cirugía CV': p.cirugiaCv,
                'Total Mes': p.totalIntegral + p.cirugiaCv,
            },
        ];

        const detalleRows = provProdRows.map(r => {
            const pres = Number(r.asistidos_presente) || 0;
            const sob = Number(r.asistidos_sobreturno) || 0;
            const aus = Number(r.ausentes) || 0;
            const sinReg = Number(r.sin_registrar) || 0;
            return {
                'Mes': r.anio_mes || '',
                'Sede': r.sede || '—',
                'Categoría / Prestación': r.categoria || '',
                'Asist. Presente': pres,
                'Sobreturno': sob,
                'Total Asistido': pres + sob,
                'Ausentes': aus,
                'Sin Registrar': sinReg,
                'Pacientes Únicos': Number(r.pacientes_unicos) || 0,
            };
        });

        const cxRows = provSurgeries.map(s => ({
            'Fecha': String(s.fecha_cirugia || '').slice(0, 10),
            'Paciente': s.nombre || '—',
            'Procedimiento / Módulo': s.descripcion || s.modulo || '—',
            'Grupo Agenda': s.grupo_agendas || '—',
            'Estado': isSurgerySuspended(s) ? 'Suspendida' : 'Realizada',
            'Motivo / Obs': s.motivo || '',
        }));

        const provAllDet = await fetchServicioProcedimientosDetalle('CARDIOLOGIA', null, effectiveDesde, effectiveHasta, provKey);
        const provDetFallback = provAllDet.length > 0
            ? provAllDet
            : hemoDetalleRows.filter(r =>
                String(r.prestador || '').trim().toUpperCase() === provKey ||
                matchProviderName(r.prestador, [provKey])
            );

        const safeFileSlug = provKey.replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
        try {
            await exportServicioExcel({
                filename: `Atenciones_${safeFileSlug}_${effectiveDesde}_${effectiveHasta}.xlsx`,
                tituloServicio: `Cardiología — ${p.prestador}`,
                periodoBanner: `PRESTADOR: ${p.prestador}  |  PERÍODO: ${effectiveDesde} AL ${effectiveHasta} (${monthsCount} MESES)  |  TOTAL: ${p.totalIntegral.toLocaleString('es-AR')} PRESTACIONES`,
                resumenRows,
                evolucionRows,
                evolucionSubtitle: `Evolución Mensual — ${p.prestador}`,
                prestadoresRows: detalleRows.length > 0 ? detalleRows : [{ 'Mes': '—', 'Detalle': 'Sin registros en gob_servicio_produccion_mensual' }],
                prestadoresSubtitle: `Subtotales por Mes, Sede y Categoría — ${p.prestador}`,
                detalleRows: mapHemoDetalleToExcelRows(provDetFallback),
                detalleSheetName: 'Detalle Atenciones',
                detalleSubtitle: `Detalle Nominal de Todas las Atenciones (Admisión, Paciente y Procedimiento) — ${p.prestador}`,
                indicadoresRows: cxRows,
                metodologiaRows: [
                    ['Tema', 'Definición', 'Uso práctico', 'Alerta'],
                    ['Detalle del Prestador', 'Producción consolidada desde SALUS (VLISE_Visitas) por mes, sede y tipo de prestación + cirugías cardiovasculares si aplica', 'Auditoría individual de producción por profesional', 'Los totales coinciden exactamente con el tablero de Cardiología'],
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
                        background: '#FFF1F2', color: CARDIO_ACCENT,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                    }}>
                        <HeartPulse size={20} />
                    </div>
                    <div>
                        <div style={{ fontSize: '1.02rem', fontWeight: 800, color: '#0F172A' }}>
                            Servicio de Cardiología, Ecodoppler y Estudios
                        </div>
                        <div style={{ fontSize: '0.75rem', color: '#64748B' }}>
                            Consultas · ECG · Ecodoppler Cardiológico/Vascular · Ergometría · Holter/MAPA · Interconsultas · Hemodinamia
                        </div>
                    </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    {/* Toggle ECG Chequeo */}
                    <label style={{
                        display: 'inline-flex', alignItems: 'center', gap: '6px',
                        padding: '6px 10px', borderRadius: '8px',
                        background: includeChequeoEcg ? '#EFF6FF' : '#F8FAFC',
                        border: `1px solid ${includeChequeoEcg ? '#93C5FD' : '#CBD5E1'}`,
                        fontSize: '0.73rem', fontWeight: 700, color: includeChequeoEcg ? NAVY : '#475569',
                        cursor: 'pointer',
                    }}>
                        <input
                            type="checkbox"
                            checked={includeChequeoEcg}
                            onChange={e => setIncludeChequeoEcg(e.target.checked)}
                            style={{ accentColor: NAVY }}
                        />
                        Incluir ECG Chequeo ({analytics.totalEcgChequeo.toLocaleString('es-AR')})
                    </label>

                    <div style={{ display: 'inline-flex', background: '#F1F5F9', padding: '3px', borderRadius: '9px', border: '1px solid #E2E8F0', gap: '2px' }}>
                        {[
                            { id: 'resumen', label: '1. Resumen y Evolución', icon: BarChart3 },
                            { id: 'prestadores', label: '2. Base Prestadores', icon: Users },
                            { id: 'indicadores', label: '3. Estudios e Indicadores', icon: Target },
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
                        title={selectedKpiFilter ? `Exportar Excel filtrado de ${KPI_EXPORT_LABELS[selectedKpiFilter] || selectedKpiFilter}` : 'Exportar Excel general de Cardiología'}
                        style={{
                            display: 'inline-flex', alignItems: 'center', gap: '6px',
                            padding: '8px 13px', borderRadius: '8px',
                            border: '1px solid #059669', background: '#ECFDF5', color: '#065F46',
                            fontSize: '0.77rem', fontWeight: 700, cursor: 'pointer',
                        }}
                    >
                        <Download size={14} /> {selectedKpiFilter ? `Exportar Excel (${KPI_EXPORT_LABELS[selectedKpiFilter]?.replace(/_/g, ' ') || selectedKpiFilter})` : 'Exportar Excel'}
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
                    <RefreshCw size={22} className="animate-spin" style={{ color: CARDIO_ACCENT, marginBottom: '8px' }} />
                    <div style={{ fontSize: '0.88rem', fontWeight: 600 }}>Compilando producción de Cardiología y Ecodoppler ({effectiveDesde} al {effectiveHasta})...</div>
                </div>
            ) : (
                <>
                    {/* ═══ TAB 1: RESUMEN Y EVOLUCIÓN ═══ */}
                    {activeTab === 'resumen' && (() => {
                        const KPI_META = {
                            CONSULTORIO: {
                                title: 'Consultas Externas (Consultorio)',
                                color: NAVY,
                                getVal: p => p.consultasConsultorio,
                                total: analytics.totalConsultasConsultorio,
                            },
                            GUARDIA: {
                                title: 'Guardia Cardiológica (Consultas + ECG)',
                                color: '#D97706',
                                getVal: p => p.consultasGuardia + p.ecgGuardia,
                                total: analytics.totalConsultasGuardia + analytics.totalEcgGuardia,
                            },
                            ECG: {
                                title: includeChequeoEcg ? 'ECG Consultorio + Chequeo' : 'ECG Consultorio',
                                color: CARDIO_ACCENT,
                                getVal: p => (p.isGuardia ? 0 : p.ecg) + (includeChequeoEcg ? p.ecgChequeo : 0),
                                total: analytics.totalEcgSoloConsultorio + (includeChequeoEcg ? analytics.totalEcgChequeo : 0),
                            },
                            ECODOPPLER: {
                                title: 'Ecodoppler Cardiológico y Vascular',
                                color: '#0284C7',
                                getVal: p => p.ecodoppler,
                                total: analytics.totalEcodoppler,
                            },
                            FUNCIONALES: {
                                title: 'Ergometrías + Holter / MAPA',
                                color: '#7C3AED',
                                getVal: p => p.ergometria + p.holterMapa,
                                total: analytics.totalErgometria + analytics.totalHolterMapa,
                            },
                            HEMODINAMIA: {
                                title: 'Hemodinamia (Procedimientos en Sala · VLISE_Visitas)',
                                color: '#10B981',
                                getVal: p => p.hemodinamia,
                                total: analytics.totalHemoReal,
                            },
                            CX_CV: {
                                title: 'Cirugía Cardiovascular (Quirófano) + Interconsultas UCI',
                                color: '#0F766E',
                                getVal: p => p.cirugiaCv + p.interconsultas,
                                total: analytics.totalCirugiaCv + analytics.totalInterconsultas,
                            },
                        };
                        const activeMeta = selectedKpiFilter ? KPI_META[selectedKpiFilter] : null;
                        const kpiRanking = activeMeta
                            ? analytics.prestadores
                                .map(p => ({ ...p, kpiVal: activeMeta.getVal(p) }))
                                .filter(p => p.kpiVal > 0)
                                .sort((a, b) => b.kpiVal - a.kpiVal)
                            : [];

                        return (
                        <>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '12px' }}>
                                <KpiCard
                                    label="Consultas Consultorio"
                                    value={analytics.totalConsultasConsultorio.toLocaleString('es-AR')}
                                    sub={`Prom: ${(analytics.totalConsultasConsultorio / monthsCount).toFixed(1)}/mes · Total c/Guardia: ${analytics.totalConsultas.toLocaleString('es-AR')}`}
                                    badge={`${monthsCount} mes${monthsCount > 1 ? 'es' : ''}`}
                                    accent={NAVY}
                                    active={selectedKpiFilter === 'CONSULTORIO'}
                                    onClick={() => toggleKpiFilter('CONSULTORIO')}
                                />
                                <KpiCard
                                    label="Consultas Guardia"
                                    value={analytics.totalConsultasGuardia.toLocaleString('es-AR')}
                                    sub={`Prom: ${(analytics.totalConsultasGuardia / monthsCount).toFixed(1)}/mes · ECG Guardia: ${analytics.totalEcgGuardia.toLocaleString('es-AR')}`}
                                    badge="Guardia"
                                    badgeBg="#FFFBEB"
                                    badgeColor="#B45309"
                                    accent="#D97706"
                                    active={selectedKpiFilter === 'GUARDIA'}
                                    onClick={() => toggleKpiFilter('GUARDIA')}
                                />
                                <KpiCard
                                    label="ECG Consultorio"
                                    value={(analytics.totalEcgSoloConsultorio + (includeChequeoEcg ? analytics.totalEcgChequeo : 0)).toLocaleString('es-AR')}
                                    sub={`Descontados c/Consulta: ${analytics.totalEcgConConsulta.toLocaleString('es-AR')} · Internado: ${analytics.totalEcgInternado.toLocaleString('es-AR')} · Chequeo: ${analytics.totalEcgChequeo.toLocaleString('es-AR')}`}
                                    badge="Depurado"
                                    badgeBg="#FFF1F2"
                                    badgeColor={CARDIO_ACCENT}
                                    accent={CARDIO_ACCENT}
                                    active={selectedKpiFilter === 'ECG'}
                                    onClick={() => toggleKpiFilter('ECG')}
                                />
                                <KpiCard
                                    label="Ecodoppler Cardio"
                                    value={analytics.totalEcodoppler.toLocaleString('es-AR')}
                                    sub={`Prom: ${(analytics.totalEcodoppler / monthsCount).toFixed(1)}/mes · Solo Cardiología (+ Gerbec)`}
                                    badge="Doppler"
                                    badgeBg="#EFF6FF"
                                    badgeColor="#0369A1"
                                    accent="#0284C7"
                                    active={selectedKpiFilter === 'ECODOPPLER'}
                                    onClick={() => toggleKpiFilter('ECODOPPLER')}
                                />
                                <KpiCard
                                    label="Ergometrías + Holter"
                                    value={(analytics.totalErgometria + analytics.totalHolterMapa).toLocaleString('es-AR')}
                                    sub={`Ergom: ${analytics.totalErgometria} · Holter/MAPA: ${analytics.totalHolterMapa}`}
                                    badge="Funcionales"
                                    badgeBg="#F5F3FF"
                                    badgeColor="#6D28D9"
                                    accent="#7C3AED"
                                    active={selectedKpiFilter === 'FUNCIONALES'}
                                    onClick={() => toggleKpiFilter('FUNCIONALES')}
                                />
                                <KpiCard
                                    label="Hemodinamia (Sala)"
                                    value={analytics.totalHemoReal.toLocaleString('es-AR')}
                                    sub={`Pacientes únicos: ${analytics.totalHemoPacientes.toLocaleString('es-AR')} · Fuente: VLISE_Visitas`}
                                    badge="Hemodinamia"
                                    badgeBg="#ECFDF5"
                                    badgeColor="#047857"
                                    accent="#10B981"
                                    active={selectedKpiFilter === 'HEMODINAMIA'}
                                    onClick={() => toggleKpiFilter('HEMODINAMIA')}
                                />
                                <KpiCard
                                    label="Cx CV + Interconsultas"
                                    value={(analytics.totalCirugiaCv + analytics.totalInterconsultas).toLocaleString('es-AR')}
                                    sub={`Cirugía CV (Quirófano): ${analytics.totalCirugiaCv} · IC UCI/Piso: ${analytics.totalInterconsultas}`}
                                    badge="Quirófano / UCI"
                                    badgeBg="#F0FDFA"
                                    badgeColor="#0F766E"
                                    accent="#0F766E"
                                    active={selectedKpiFilter === 'CX_CV'}
                                    onClick={() => toggleKpiFilter('CX_CV')}
                                />
                            </div>

                            {/* Aviso transparente de depuración de ECG y separación Hemodinamia */}
                            {(analytics.totalEcgConConsulta > 0 || analytics.totalEcgInternado > 0) && (
                                <div style={{
                                    padding: '9px 14px', borderRadius: '10px',
                                    background: '#FFFBEB', border: '1px solid #FDE68A',
                                    fontSize: '0.75rem', color: '#92400E', lineHeight: 1.45,
                                }}>
                                    <strong>ℹ️ Criterio de depuración ECG activo:</strong> se descontaron{' '}
                                    <strong>{analytics.totalEcgConConsulta.toLocaleString('es-AR')} ECG</strong> realizados el mismo día que una Consulta Cardiológica (doble carga por OS como Provincia/OSDE) para no inflar producción.
                                    {analytics.totalEcgInternado > 0 && ` Además, se separaron ${analytics.totalEcgInternado.toLocaleString('es-AR')} ECG de Internación/UCI y ${analytics.totalEcgGuardia.toLocaleString('es-AR')} de Guardia.`}
                                </div>
                            )}

                            {activeMeta && (
                                <div style={{
                                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px',
                                    padding: '9px 14px', borderRadius: '10px',
                                    background: '#EFF6FF', border: `1px solid ${activeMeta.color}55`,
                                    fontSize: '0.78rem', color: '#0F172A',
                                }}>
                                    <div>
                                        <strong>Filtro activo:</strong> <span style={{ color: activeMeta.color, fontWeight: 800 }}>{activeMeta.title}</span>
                                        <span style={{ color: '#64748B', marginLeft: '8px' }}>
                                            ({kpiRanking.length} prestador{kpiRanking.length === 1 ? '' : 'es'} · {activeMeta.total.toLocaleString('es-AR')} prestaciones en el período)
                                        </span>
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

                            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 1fr) minmax(420px, 2fr)', gap: '16px', alignItems: 'start' }}>
                                <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '16px' }}>
                                    {activeMeta ? (
                                        <>
                                            <div style={{ fontSize: '0.86rem', fontWeight: 800, color: activeMeta.color, marginBottom: '10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                                <span>Ranking: {activeMeta.title}</span>
                                                <span style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 700 }}>{kpiRanking.length}</span>
                                            </div>
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '300px', overflowY: 'auto', paddingRight: '4px' }}>
                                                {kpiRanking.map((p, idx) => {
                                                    const pct = activeMeta.total > 0 ? (p.kpiVal / activeMeta.total) * 100 : 0;
                                                    return (
                                                        <div key={p.prestador} style={{
                                                            padding: '8px 10px', borderRadius: '8px',
                                                            background: idx % 2 === 0 ? '#F8FAFC' : '#FFFFFF',
                                                            border: '1px solid #E2E8F0',
                                                        }}>
                                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', fontSize: '0.75rem' }}>
                                                                <span style={{ fontWeight: 700, color: '#0F172A' }}>{idx + 1}. {p.prestador}</span>
                                                                <span style={{ fontWeight: 800, color: activeMeta.color, whiteSpace: 'nowrap' }}>
                                                                    {p.kpiVal.toLocaleString('es-AR')} <span style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 600 }}>({pct.toFixed(1)}%)</span>
                                                                </span>
                                                            </div>
                                                            <div style={{ height: '4px', borderRadius: '999px', background: '#E2E8F0', marginTop: '5px', overflow: 'hidden' }}>
                                                                <div style={{ width: `${Math.min(100, pct)}%`, height: '100%', background: activeMeta.color }} />
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                                {kpiRanking.length === 0 && (
                                                    <div style={{ color: '#64748B', fontSize: '0.78rem', padding: '16px 0', textAlign: 'center' }}>
                                                        Sin registros en esta categoría para el período.
                                                    </div>
                                                )}
                                            </div>
                                        </>
                                    ) : (
                                        <>
                                            <div style={{ fontSize: '0.86rem', fontWeight: 800, color: NAVY, marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                <Activity size={16} color={CARDIO_ACCENT} /> Síntesis del Servicio
                                            </div>
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '0.78rem' }}>
                                                <div style={{ padding: '10px', borderRadius: '8px', background: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                                                    <div style={{ fontWeight: 700, color: '#0F172A' }}>Producción Integral Total</div>
                                                    <div style={{ fontSize: '1.15rem', fontWeight: 800, color: NAVY, marginTop: '2px' }}>
                                                        {analytics.totalProduccionIntegral.toLocaleString('es-AR')} prestaciones
                                                    </div>
                                                    <div style={{ color: '#64748B', fontSize: '0.72rem' }}>
                                                        Ratio estudios/consulta: <strong>{analytics.ratioEstudiosPorConsulta.toFixed(2)}x</strong> · Tocá cualquier KPI arriba para filtrar
                                                    </div>
                                                </div>
                                                <div style={{ padding: '10px', borderRadius: '8px', background: '#FFFBEB', border: '1px solid #FDE68A' }}>
                                                    <div style={{ fontWeight: 700, color: '#92400E' }}>Guardia Cardiológica (separado)</div>
                                                    <div style={{ fontWeight: 800, color: '#B45309', marginTop: '2px' }}>
                                                        {analytics.totalConsultasGuardia.toLocaleString('es-AR')} consultas · {analytics.totalEcgGuardia.toLocaleString('es-AR')} ECG
                                                    </div>
                                                    <div style={{ color: '#92400E', fontSize: '0.72rem' }}>
                                                        Representa {analytics.totalConsultas > 0 ? ((analytics.totalConsultasGuardia / analytics.totalConsultas) * 100).toFixed(1) : '0.0'}% de las consultas cardiológicas
                                                    </div>
                                                </div>
                                                {analytics.topIntegral && (
                                                    <div style={{ padding: '10px', borderRadius: '8px', background: '#EFF6FF', border: '1px solid #BFDBFE' }}>
                                                        <div style={{ fontWeight: 700, color: NAVY }}>Mayor producción (profesional)</div>
                                                        <div style={{ fontWeight: 800, color: '#1E3A8A', marginTop: '2px' }}>
                                                            {analytics.topIntegral.prestador} ({analytics.topIntegral.totalIntegral.toLocaleString('es-AR')})
                                                        </div>
                                                        <div style={{ color: '#1E40AF', fontSize: '0.72rem' }}>
                                                            {analytics.topIntegral.pctIntegral.toFixed(1)}% del volumen cardiológico
                                                        </div>
                                                    </div>
                                                )}
                                                {analytics.topEcodoppler && analytics.topEcodoppler.ecodoppler > 0 && (
                                                    <div style={{ padding: '10px', borderRadius: '8px', background: '#F0FDF4', border: '1px solid #BBF7D0' }}>
                                                        <div style={{ fontWeight: 700, color: '#065F46' }}>Referente Ecodoppler Cardiológico</div>
                                                        <div style={{ fontWeight: 800, color: '#047857', marginTop: '2px' }}>
                                                            {analytics.topEcodoppler.prestador} ({analytics.topEcodoppler.ecodoppler})
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        </>
                                    )}
                                </div>

                                <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '16px' }}>
                                    <div style={{ fontSize: '0.86rem', fontWeight: 800, color: activeMeta ? activeMeta.color : NAVY, marginBottom: '12px' }}>
                                        {activeMeta ? `Evolución Mensual — ${activeMeta.title}` : 'Evolución Mensual: Consultas, ECG, Ecodoppler y Ergometrías'}
                                    </div>
                                    <div style={{ width: '100%', height: '300px' }}>
                                        <ResponsiveContainer width="100%" height="100%">
                                            <ComposedChart data={analytics.monthlySeries} margin={{ top: 10, right: 16, left: 0, bottom: 0 }} barGap={4}>
                                                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                                                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#475569' }} interval={analytics.monthlySeries.length <= 15 ? 0 : 'preserveStartEnd'} />
                                                <YAxis yAxisId="left" tick={{ fontSize: 11, fill: '#475569' }} />
                                                {!selectedKpiFilter && <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11, fill: '#0284C7' }} />}
                                                <Tooltip contentStyle={TOOLTIP_STYLE} />
                                                <Legend wrapperStyle={{ fontSize: '0.75rem' }} />
                                                {!selectedKpiFilter && (
                                                    <>
                                                        <Bar yAxisId="left" dataKey="consultasConsultorio" name="Consultas Consultorio" stackId="cons" fill={NAVY} />
                                                        <Bar yAxisId="left" dataKey="consultasGuardia" name="Consultas Guardia" stackId="cons" fill="#F59E0B" radius={[4, 4, 0, 0]} />
                                                        <Bar yAxisId="left" dataKey="ecg" name="ECG Total" fill="#FB7185" radius={[4, 4, 0, 0]} />
                                                        <Line yAxisId="right" type="monotone" dataKey="ecodoppler" name="Ecodoppler Cardio" stroke="#0284C7" strokeWidth={2.5} dot={{ r: 3.5 }} />
                                                        <Line yAxisId="right" type="monotone" dataKey="ergometria" name="Ergometrías" stroke="#7C3AED" strokeWidth={2} dot={{ r: 3 }} />
                                                    </>
                                                )}
                                                {selectedKpiFilter === 'CONSULTORIO' && (
                                                    <Bar yAxisId="left" dataKey="consultasConsultorio" name="Consultas Consultorio" fill={NAVY} radius={[4, 4, 0, 0]} />
                                                )}
                                                {selectedKpiFilter === 'GUARDIA' && (
                                                    <>
                                                        <Bar yAxisId="left" dataKey="consultasGuardia" name="Consultas Guardia" fill="#D97706" radius={[4, 4, 0, 0]} />
                                                        <Bar yAxisId="left" dataKey="ecgGuardia" name="ECG Guardia" fill="#F59E0B" radius={[4, 4, 0, 0]} />
                                                    </>
                                                )}
                                                {selectedKpiFilter === 'ECG' && (
                                                    <>
                                                        <Bar yAxisId="left" dataKey="ecgConsultorio" name="ECG Consultorio" fill={CARDIO_ACCENT} radius={[4, 4, 0, 0]} />
                                                        {includeChequeoEcg && <Bar yAxisId="left" dataKey="ecgChequeo" name="ECG Chequeo" fill="#FDA4AF" radius={[4, 4, 0, 0]} />}
                                                    </>
                                                )}
                                                {selectedKpiFilter === 'ECODOPPLER' && (
                                                    <Bar yAxisId="left" dataKey="ecodoppler" name="Ecodoppler Cardiológico y Vascular" fill="#0284C7" radius={[4, 4, 0, 0]} />
                                                )}
                                                {selectedKpiFilter === 'FUNCIONALES' && (
                                                    <>
                                                        <Bar yAxisId="left" dataKey="ergometria" name="Ergometrías" fill="#7C3AED" radius={[4, 4, 0, 0]} />
                                                        <Bar yAxisId="left" dataKey="holterMapa" name="Holter / MAPA" fill="#A78BFA" radius={[4, 4, 0, 0]} />
                                                    </>
                                                )}
                                                {selectedKpiFilter === 'HEMODINAMIA' && (
                                                    <>
                                                        <Bar yAxisId="left" dataKey="hemodinamia" name="Procedimientos Hemodinamia" fill="#10B981" radius={[4, 4, 0, 0]} />
                                                        <Line yAxisId="left" type="monotone" dataKey="hemoPacientes" name="Pacientes únicos" stroke="#065F46" strokeWidth={2.5} dot={{ r: 3.5 }} />
                                                    </>
                                                )}
                                                {selectedKpiFilter === 'CX_CV' && (
                                                    <>
                                                        <Bar yAxisId="left" dataKey="interconsultas" name="Interconsultas UCI / Piso" fill="#0F766E" radius={[4, 4, 0, 0]} />
                                                        <Bar yAxisId="left" dataKey="cirugiaCv" name="Cirugía Cardiovascular (Quirófano)" fill="#0284C7" radius={[4, 4, 0, 0]} />
                                                    </>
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
                                        Base de Prestadores y Agendas — Cardiología ({filteredPrestadores.length})
                                    </div>
                                    <div style={{ fontSize: '0.73rem', color: '#64748B' }}>
                                        Clic en un profesional para ver su desglose mensual y descargar su Excel individual
                                    </div>
                                </div>
                                <div style={{ position: 'relative', minWidth: '240px' }}>
                                    <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#64748B' }} />
                                    <input
                                        type="text"
                                        value={searchPrestador}
                                        onChange={e => setSearchPrestador(e.target.value)}
                                        placeholder="Buscar cardiólogo o agenda..."
                                        style={{
                                            width: '100%', padding: '7px 10px 7px 30px', borderRadius: '8px',
                                            border: '1px solid #CBD5E1', fontSize: '0.78rem', outline: 'none',
                                        }}
                                    />
                                </div>
                            </div>

                            <div style={{ overflowX: 'auto' }}>
                                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.75rem' }}>
                                    <thead>
                                        <tr style={{ background: '#F8FAFC', borderBottom: '2px solid #E2E8F0', color: '#475569', textAlign: 'right' }}>
                                            <th style={{ textAlign: 'left', padding: '9px 8px' }}>Prestador / Agenda</th>
                                            <th style={{ padding: '9px 8px' }}>Total</th>
                                            <th style={{ padding: '9px 8px' }}>Consultas</th>
                                            <th style={{ padding: '9px 8px' }}>ECG</th>
                                            <th style={{ padding: '9px 8px' }}>Ecodoppler</th>
                                            <th style={{ padding: '9px 8px' }}>Ergom.</th>
                                            <th style={{ padding: '9px 8px' }}>Holter/MAPA</th>
                                            <th style={{ padding: '9px 8px' }}>IC UCI</th>
                                            <th style={{ padding: '9px 8px' }}>Hemo/Cx</th>
                                            <th style={{ padding: '9px 8px' }}>Ausent.</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filteredPrestadores.map(p => {
                                            const isExp = expandedPrestador === p.prestador;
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
                                                                    <div style={{ fontWeight: 700, color: '#0F172A', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                                        {p.prestador}
                                                                        {p.isGuardia && (
                                                                            <span style={{
                                                                                fontSize: '0.62rem', fontWeight: 800, padding: '1px 6px',
                                                                                borderRadius: '999px', background: '#FFFBEB', color: '#B45309',
                                                                                border: '1px solid #FDE68A',
                                                                            }}>
                                                                                GUARDIA
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    <div style={{ fontSize: '0.67rem', color: '#64748B' }}>{p.sedesLabel}</div>
                                                                </div>
                                                            </div>
                                                        </td>
                                                        <td style={{ padding: '9px 8px', textAlign: 'right', fontWeight: 800, color: NAVY }}>
                                                            {p.totalIntegral.toLocaleString('es-AR')}
                                                        </td>
                                                        <td style={{ padding: '9px 8px', textAlign: 'right', fontWeight: 600 }}>{p.consultas}</td>
                                                        <td style={{ padding: '9px 8px', textAlign: 'right', color: CARDIO_ACCENT, fontWeight: 700 }}>{p.ecgEff}</td>
                                                        <td style={{ padding: '9px 8px', textAlign: 'right', color: '#0284C7', fontWeight: 700 }}>{p.ecodoppler}</td>
                                                        <td style={{ padding: '9px 8px', textAlign: 'right', color: '#7C3AED', fontWeight: 600 }}>{p.ergometria}</td>
                                                        <td style={{ padding: '9px 8px', textAlign: 'right', color: '#475569' }}>{p.holterMapa}</td>
                                                        <td style={{ padding: '9px 8px', textAlign: 'right', color: '#475569' }}>{p.interconsultas}</td>
                                                        <td style={{ padding: '9px 8px', textAlign: 'right', color: '#047857', fontWeight: 700 }}>{p.hemodinamia}</td>
                                                        <td style={{ padding: '9px 8px', textAlign: 'right', color: p.ausentismoPct > 15 ? '#DC2626' : '#475569' }}>
                                                            {p.ausentismoPct.toFixed(1)}%
                                                        </td>
                                                    </tr>
                                                    {isExp && (
                                                        <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0' }}>
                                                            <td colSpan={10} style={{ padding: '12px 16px' }}>
                                                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
                                                                    <div style={{ fontSize: '0.75rem', fontWeight: 700, color: NAVY }}>
                                                                        Evolución mensual — {p.prestador} (ECG Chequeo: {p.ecgChequeo} · Ausentes: {p.ausentes})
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
                                                                            padding: '7px 10px', minWidth: '145px', fontSize: '0.71rem',
                                                                        }}>
                                                                            <div style={{ fontWeight: 800, color: NAVY }}>{ms.ym}</div>
                                                                            <div>Cons: <strong>{ms.consultas}</strong> · ECG: <strong style={{ color: CARDIO_ACCENT }}>{ms.ecg}</strong></div>
                                                                            <div style={{ color: '#475569' }}>EcoD: <strong style={{ color: '#0284C7' }}>{ms.ecodoppler}</strong> · Erg: <strong>{ms.ergometria}</strong></div>
                                                                            {(ms.holterMapa > 0 || ms.interconsultas > 0 || ms.hemodinamia > 0) && (
                                                                                <div style={{ color: '#64748B', fontSize: '0.68rem' }}>
                                                                                    H/M:{ms.holterMapa} · IC:{ms.interconsultas} · Hemo:{ms.hemodinamia}
                                                                                </div>
                                                                            )}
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

                    {/* ═══ TAB 3: ESTUDIOS E INDICADORES ═══ */}
                    {activeTab === 'indicadores' && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                            <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '16px' }}>
                                <div style={{ fontSize: '0.88rem', fontWeight: 800, color: NAVY, marginBottom: '12px' }}>
                                    Estudios Complementarios y Alta Complejidad Mensual (Ecodoppler · Ergometría · Holter/MAPA · Interconsultas · Hemodinamia)
                                </div>
                                <div style={{ width: '100%', height: '250px' }}>
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart data={analytics.monthlySeries}>
                                            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                                            <XAxis dataKey="ym" tick={{ fontSize: 11, fill: '#475569' }} />
                                            <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                                            <Tooltip contentStyle={TOOLTIP_STYLE} />
                                            <Legend wrapperStyle={{ fontSize: '0.75rem' }} />
                                            <Bar dataKey="ecodoppler" name="Ecodoppler Cardio" fill="#0284C7" radius={[4, 4, 0, 0]} />
                                            <Bar dataKey="ergometria" name="Ergometrías" fill="#7C3AED" radius={[4, 4, 0, 0]} />
                                            <Bar dataKey="holterMapa" name="Holter / MAPA" fill="#F59E0B" radius={[4, 4, 0, 0]} />
                                            <Bar dataKey="interconsultas" name="Interconsultas UCI/Piso" fill="#10B981" radius={[4, 4, 0, 0]} />
                                            <Bar dataKey="hemodinamia" name="Hemodinamia / Cx" fill="#E11D48" radius={[4, 4, 0, 0]} />
                                        </BarChart>
                                    </ResponsiveContainer>
                                </div>
                            </div>

                            <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '16px' }}>
                                <div style={{ fontSize: '0.88rem', fontWeight: 800, color: NAVY, marginBottom: '12px' }}>
                                    Matriz de Indicadores — Servicio de Cardiología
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
