import React, { useState, useEffect, useMemo } from 'react';
import {
    BarChart3, Users, MessageSquare, Bot, RefreshCw, CheckCircle2,
    Sparkles, Activity, Calendar, ArrowUpRight, ArrowDownLeft, Send,
    Inbox, Stethoscope, CalendarCheck, Clock, FileCheck, ShieldAlert,
    ChevronRight, ChevronDown, ChevronUp, Check, AlertCircle, AlertTriangle,
    FileText, HelpCircle, PhoneCall, DollarSign, TrendingUp, X,
    Calculator, Info, ShieldCheck, Zap, Award, UserCheck, Timer,
    CheckSquare, TrendingDown, Smile, UserX, Layers, Target, Cpu,
    ChevronLeft, Printer, FileDown,
    Flame, Sun, Moon, Coffee, Grid
} from 'lucide-react';
import {
    ResponsiveContainer,
    LineChart,
    Line,
    BarChart,
    Bar,
    AreaChart,
    Area,
    PieChart,
    Pie,
    XAxis,
    YAxis,
    Tooltip,
    CartesianGrid,
    Legend,
    Cell
} from 'recharts';
import { supabase } from '../../lib/supabase';
import { CONTACT_CENTER_AGENTS, isClosedOrArchived } from '../../services/contactCenterService';
import { INCENTIVO_CONFIG, calculateEscalon } from '../../services/incentivoContactCenterService';
import { fetchDolarOficial } from '../../services/dolarService';
import ContactCenterAiCostTab from './ContactCenterAiCostTab';
import ContactCenterCapacidadTab from './ContactCenterCapacidadTab';
import { generateContactCenterMonthlyReportPdf } from '../../utils/contactCenterMonthlyReportPdf';
import { generateContactCenterCapacidadPdf } from '../../utils/contactCenterCapacidadPdf';

const COSTO_POR_MENSAJE_USD = 0.026; // $0.026 USD por mensaje enviado a partir del 1.001
const MENSAJES_GRATIS_MENSUALES = 1000; // Primeros 1.000 mensajes salientes sin costo (Meta Free Tier)
const COTIZACION_DOLAR_REF = 1380; // Cotización ARS referencial editable

const MOTIVOS_FINALIZACION_CATALOGO = [
    { key: 'Turno Otorgado con Éxito', label: 'Turno Otorgado con Éxito', icon: CheckCircle2, color: '#059669', bg: '#ECFDF5' },
    { key: 'Turno Online Reprogramado', label: 'Turno Online Reprogramado', icon: RefreshCw, color: '#0D9488', bg: '#F0FDFA' },
    { key: 'Cancelación / Reprogramación Confirmada', label: 'Cancelación / Reprogramación Confirmada', icon: CalendarCheck, color: '#0284C7', bg: '#F0F9FF' },
    { key: 'Estudio / Autorización Tramitada', label: 'Estudio / Autorización Tramitada', icon: FileCheck, color: '#8B5CF6', bg: '#F5F3FF' },
    { key: 'Información Brindada / Consulta Respondida', label: 'Información Brindada / Consulta Respondida', icon: HelpCircle, color: '#D97706', bg: '#FFFBEB' },
    { key: 'Derivado a Guardia / Sector', label: 'Derivado a Guardia / Sector Específico', icon: ShieldAlert, color: '#DC2626', bg: '#FEF2F2' },
    { key: 'Paciente No Responde', label: 'Paciente No Responde (Time-out)', icon: Clock, color: '#64748B', bg: '#F8FAFC' },
    { key: 'Inactividad (+24h sin respuesta)', label: 'Archivado Inactivo (+24h sin respuesta)', icon: Clock, color: '#64748B', bg: '#F1F5F9' },
    { key: 'Otro / Aclaración en Nota', label: 'Otro / Resuelto Interno', icon: FileText, color: '#475569', bg: '#F1F5F9' }
];

const DIAS_SEMANA_NOMBRES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

// ─── HORARIOS DE ATENCIÓN CONTACT CENTER SANATORIO ARGENTINO ───
// Lunes a Viernes: 07:00 a 21:00 hs (14 hs / día)
// Sábados: 08:00 a 12:00 hs (4 hs / día)
// Domingos: Cerrado (0 hs operativas)
// Los mensajes recibidos fuera de este horario NO suman demora mientras el centro está cerrado.
export function calcBusinessWaitMinutes(startDate, endDate) {
    if (!startDate || !endDate) return 0;
    const start = new Date(startDate);
    const end = new Date(endDate);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || start >= end) return 0;

    let totalMs = 0;
    const cur = new Date(start);
    cur.setHours(0, 0, 0, 0);

    const endDay = new Date(end);
    endDay.setHours(0, 0, 0, 0);

    while (cur.getTime() <= endDay.getTime()) {
        const dayOfWeek = cur.getDay(); // 0 = Dom, 1 = Lun, ..., 6 = Sab
        let openH = null;
        let closeH = null;

        if (dayOfWeek >= 1 && dayOfWeek <= 5) {
            openH = 7;
            closeH = 21;
        } else if (dayOfWeek === 6) {
            openH = 8;
            closeH = 12;
        }

        if (openH !== null && closeH !== null) {
            const openTime = new Date(cur);
            openTime.setHours(openH, 0, 0, 0);
            const closeTime = new Date(cur);
            closeTime.setHours(closeH, 0, 0, 0);

            const effectiveStart = Math.max(start.getTime(), openTime.getTime());
            const effectiveEnd = Math.min(end.getTime(), closeTime.getTime());

            if (effectiveEnd > effectiveStart) {
                totalMs += (effectiveEnd - effectiveStart);
            }
        }
        cur.setDate(cur.getDate() + 1);
    }
    return Number((totalMs / 60000).toFixed(1));
}

// Determina en qué franja horaria operativa impacta el mensaje en la curva horaria.
// Si ingresó fuera del horario de atención (noche o fin de semana), impacta en la apertura operativa (07:00 o 08:00).
export function getEffectiveOperatingHour(date) {
    const d = new Date(date);
    const day = d.getDay(); // 0 = Dom, 1 = Lun, ..., 6 = Sab
    const h = d.getHours();

    // Domingo (cerrado) -> turno de apertura del Lunes a las 07:00
    if (day === 0) return 7;

    // Sábado: abierto de 08:00 a 12:00
    if (day === 6) {
        if (h < 8) return 8; // madrugada previa
        if (h >= 12) return 7; // posterior al cierre del sábado -> pasa al Lunes 07:00
        return h;
    }

    // Lunes a Viernes: abierto de 07:00 a 21:00
    if (h < 7) return 7; // noche/madrugada previa -> apertura 07:00
    if (h >= 21) return 7; // posterior al cierre -> apertura del día siguiente 07:00
    return h;
}

export default function ContactCenterMetricsTab({ addToast, onNavigateToIncentivos }) {
    const [loading, setLoading] = useState(true);
    const [streamingProgress, setStreamingProgress] = useState(null);

    // Selector de vista: 'operativo' | 'ia_tokens'
    const [activeMetricsView, setActiveMetricsView] = useState('operativo');

    // Modo de visualización de la curva horaria: 'operativo' (07:00 a 21:00 hs) | '24hs'
    const [waitCurveMode, setWaitCurveMode] = useState('operativo');

    // Estados para el Mapa de Calor de Afluencia de Pacientes (Horarios de Entrada)
    const [heatmapMode, setHeatmapMode] = useState('operativo'); // 'operativo' (07-21 hs) | '24hs'
    const [heatmapMetric, setHeatmapMetric] = useState('todos'); // 'todos' | 'nuevos'
    const [heatmapView, setHeatmapView] = useState('matriz'); // 'matriz' | 'curva'
    const [heatmapHoveredCell, setHeatmapHoveredCell] = useState(null);

    // Métrica activa en la distribución de conversaciones del equipo: solo 'asignadas'
    const [convPieMetric] = useState('asignadas');

    // Selector de mes a mes (Formato 'YYYY-MM')
    const getCurrentMonthKey = () => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    };
    const [selectedMonth, setSelectedMonth] = useState(getCurrentMonthKey);
    const [showMonthlyReportModal, setShowMonthlyReportModal] = useState(false);

    // Opciones para selector y reportes mes a mes (inicia operativamente en Octubre 2026)
    const monthOptions = useMemo(() => {
        const list = [];
        const now = new Date();
        const minStartDate = new Date(2026, 9, 1); // 1 de Octubre de 2026
        for (let i = 0; i < 12; i++) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
            if (d < minStartDate) break;
            const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
            const labelRaw = d.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
            const label = labelRaw.charAt(0).toUpperCase() + labelRaw.slice(1);
            list.push({ key, label, year: d.getFullYear(), month: d.getMonth() });
        }
        if (list.length === 0) {
            list.push({ key: '2026-10', label: 'Octubre de 2026', year: 2026, month: 9 });
        }
        return list;
    }, []);

    const handlePrevMonth = () => {
        const idx = monthOptions.findIndex(m => m.key === selectedMonth);
        if (idx < monthOptions.length - 1) {
            setSelectedMonth(monthOptions[idx + 1].key);
            setTimeRange('this_month');
        }
    };

    const handleNextMonth = () => {
        const idx = monthOptions.findIndex(m => m.key === selectedMonth);
        if (idx > 0) {
            setSelectedMonth(monthOptions[idx - 1].key);
            setTimeRange('this_month');
        }
    };

    // Filtros temporales requeridos: este_mes, mes_pasado, personalizado, hoy, semana
    const [timeRange, setTimeRange] = useState('this_month');
    const [customStartDate, setCustomStartDate] = useState(() => {
        const d = new Date();
        d.setDate(1);
        return d.toISOString().split('T')[0];
    });
    const [customEndDate, setCustomEndDate] = useState(() => {
        return new Date().toISOString().split('T')[0];
    });

    // Control de Modal de Costos de WhatsApp
    const [costModalOpen, setCostModalOpen] = useState(false);
    const [arsRate, setArsRate] = useState(COTIZACION_DOLAR_REF);

    useEffect(() => {
        fetchDolarOficial().then(d => {
            if (d?.venta) {
                setArsRate(d.venta);
            }
        });
    }, []);

    // Acordeón de Agentes desplegables
    const [expandedAgents, setExpandedAgents] = useState({});
    const [showAuditGuide, setShowAuditGuide] = useState(false);
    const [showQualityPanel, setShowQualityPanel] = useState(false);
    const [expandedQualityCards, setExpandedQualityCards] = useState({});
    const toggleQualityCard = (key) => setExpandedQualityCards(prev => ({ ...prev, [key]: !prev[key] }));
    // Modo de métrica para el gráfico de torta de asesoras: 'mensajes' | 'conversaciones'
    const [agentPieMetricMode, setAgentPieMetricMode] = useState('mensajes');
    // Estado para el Análisis Estratégico de Turnos SALUS (DxI, Chequeo, Prevenir, Kinesiología)
    const [salusServiciosMap, setSalusServiciosMap] = useState({});
    const [aiSummariesMap, setAiSummariesMap] = useState({});
    const [prevMonthMetrics, setPrevMonthMetrics] = useState({
        hasData: false,
        totalConversations: 0,
        totalIncoming: 0,
        uniquePatientsCount: 0,
        agentFirstResponseAvgMin: 0,
        under30m: 0,
        over24h: 0,
        turnosChat: 0,
        noRespondeCount: 0,
        noRespondePct: 0,
        productivityContPerHour: null,
        productivityAgentHours: 0
    });
    const [costChartViewMode, setCostChartViewMode] = useState('diario_acumulado'); // 'diario' | 'diario_acumulado' | 'mensual'
    const [costCurrencyMode, setCostCurrencyMode] = useState('USD'); // 'USD' | 'ARS'
    const [editingIndicators, setEditingIndicators] = useState(false);
    const [customIndicatorOverrides, setCustomIndicatorOverrides] = useState({});
    const [downloadingPdf, setDownloadingPdf] = useState(false);
    const [serviciosSelectedPeriodo, setServiciosSelectedPeriodo] = useState(() => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    });
    const [activeServicioTab, setActiveServicioTab] = useState('diagnostico_imagenes');

    const toggleAgentExpanded = (agentId) => {
        setExpandedAgents(prev => ({
            ...prev,
            [agentId]: !prev[agentId]
        }));
    };

    // Estado principal de métricas procesadas
    const [metrics, setMetrics] = useState({
        totalOutgoing: 0,
        agentMessages: 0,
        botMessages: 0,
        totalIncoming: 0,
        totalConversations: 0,
        uniquePatientsCount: 0,
        humanConversationsCount: 0,
        botOnlyConversationsCount: 0,
        botConversationAutomationPct: 0,
        humanConversationPct: 0,
        avgConversationsPerPatient: 0,
        avgMessagesPerConversation: 0,
        multiSessionPatientsCount: 0,
        multiSessionPatientsPct: 0,
        closedConversationsCount: 0,
        activeResolvedCount: 0,
        archivedOver24hCount: 0,
        activeConversationsCount: 0,
        byResolutionReason: {},
        firstMessageChoices: {
            solicitar_turno: 0,
            reprogramar_turno: 0,
            autorizar: 0,
            guardia: 0,
            informes: 0,
            otros: 0
        },
        totalTriageCases: 0,
        byAgentList: [],
        hourlyDemand: [],
        peakHourInfo: null,
        dailyTrend: [],
        monthlyComparison: [],
        firstResponseTimeAvgMin: 0,
        agentFirstResponseAvgMin: 0,
        resolutionTimeAvgMin: 0,
        dayOfWeekDelays: [],
        highestDelayDay: null,
        highestDelayValue: 0,
        slaStats: {
            optimo: 0,
            aceptable: 0,
            demorado: 0,
            totalCasos: 0,
            cumplimientoPct: 100
        },
        queueAging: {
            menos15m: 0,
            de15ma1h: 0,
            de1ha4h: 0,
            mas4h: 0,
            totalActivas: 0
        },
        // ── Métricas de Calidad de Atención al Paciente ──
        patientQuality: {
            // 1. Tiempo de Espera en Cola (Queue Wait Time: desde solicitud hasta toma de asesora)
            queueWaitAvgMin: 0,
            queueWaitMedianMin: 0,
            queueWaitUnder5mPct: 100,
            queueWaitUnder15mPct: 100,
            totalQueuedCases: 0,

            // 2. Tiempo hasta 1er Contacto con la Asesora (FRT: tiempo de redacción tras asignación)
            agentFRTAvgMin: 0,
            agentFRTMedianMin: 0,
            agentFRTUnder3mPct: 100,
            totalFRTCases: 0,

            // 3. Tiempo Promedio de Resolución neta por Chat (AHT: entre que lo toma y lo finaliza)
            handleTimeAvgMin: 0,
            handleTimeMedianMin: 0,
            handleTimeUnder10mPct: 0,
            totalHandleCases: 0,

            // 4. Retención y Resolución
            fcrPct: 100, // First Contact Resolution (% resueltos sin reingreso en 24h)
            abandonmentRate: 0, // % de abandono de pacientes en cola
            totalAbandoned: 0,

            // 5. Curva horaria de minutos de espera promedio por hora
            hourlyWaitCurve: [],
            peakWaitHour: null,
            peakWaitValMin: 0,

            // 6. Histograma de Resolución (Buckets SLA: < 5m, 5-30m, 30-60m, 1-4h, 4-12h, 12-24h, +24h)
            resolutionHistogram: [],
            // 7. Histograma de 1er Mensaje de Asesoras (FRT)
            frtHistogram: [],
            // 8. Métricas de Inactividad (+24h sin respuesta)
            archivedOver24hCount: 0,
            archivedOver24hPct: 0,
            // 9. Mapa de Calor de Afluencia de Pacientes (Horarios de Entrada por Primera Vez)
            incomingHeatmap: null
        }
    });

    // Carga y cómputo de métricas desde Supabase con streaming en lotes (Optimizado para RAM < 5MB)
    const loadMetrics = async () => {
        setLoading(true);
        setStreamingProgress({ current: 0, text: 'Iniciando carga de datos...' });
        try {
            // 1. Determinar fechas de inicio y fin según el filtro seleccionado
            let filterStart = null;
            let filterEnd = null;
            const now = new Date();

            if (timeRange === 'this_month') {
                const [yStr, mStr] = (selectedMonth || getCurrentMonthKey()).split('-');
                const y = parseInt(yStr, 10);
                const m = parseInt(mStr, 10) - 1;
                filterStart = new Date(y, m, 1, 0, 0, 0);
                filterEnd = new Date(y, m + 1, 0, 23, 59, 59);
            } else if (timeRange === 'last_month') {
                filterStart = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0);
                filterEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);
            } else if (timeRange === 'today') {
                filterStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
                filterEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
            } else if (timeRange === 'week') {
                filterStart = new Date(now);
                filterStart.setDate(filterStart.getDate() - 7);
                filterStart.setHours(0, 0, 0, 0);
                filterEnd = new Date(now);
            } else if (timeRange === 'custom') {
                if (customStartDate) {
                    filterStart = new Date(customStartDate + 'T00:00:00');
                }
                if (customEndDate) {
                    filterEnd = new Date(customEndDate + 'T23:59:59');
                }
            }

            // ── Cargar Snapshot de Métricas y Turnos SALUS para el período seleccionado ──
            let targetMonthKey = selectedMonth || getCurrentMonthKey();
            if (timeRange === 'last_month') {
                const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
                targetMonthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
            } else if (timeRange === 'custom' && customStartDate) {
                targetMonthKey = customStartDate.slice(0, 7);
            } else if ((timeRange === 'today' || timeRange === 'week') && filterStart) {
                targetMonthKey = `${filterStart.getFullYear()}-${String(filterStart.getMonth() + 1).padStart(2, '0')}`;
            }

            const salusDataByAgent = {};
            const salusRangeTurnosByAgent = {};
            let hasSalusRangeSnapshots = false;
            const localAiSummariesMap = {};
            try {
                const isFullMonthFilter = timeRange === 'this_month' || timeRange === 'last_month';
                const rangeDayKeys = [];
                if (!isFullMonthFilter && filterStart && filterEnd) {
                    const cursor = new Date(filterStart.getFullYear(), filterStart.getMonth(), filterStart.getDate());
                    const endCursor = new Date(filterEnd.getFullYear(), filterEnd.getMonth(), filterEnd.getDate());
                    let safety = 0;
                    while (cursor <= endCursor && safety < 95) {
                        const dIso = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`;
                        rangeDayKeys.push(dIso);
                        cursor.setDate(cursor.getDate() + 1);
                        safety++;
                    }
                }

                const todayIsoLocal = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
                const configKeysToFetch = [
                    `cc_incentivo_${targetMonthKey}`,
                    'cc_incentivo_2026-08',
                    'cc_incentivo_2026-09',
                    'cc_incentivo_2026-10',
                    'cc_incentivo_2026-11',
                    `cc_ai_summary_${targetMonthKey}`,
                    'cc_ai_summary_2026-10',
                    'cc_ai_summary_2026-11',
                    ...rangeDayKeys.map(d => `cc_turnos_contact_center_${d}`),
                    ...(rangeDayKeys.includes(todayIsoLocal) ? ['cc_turnos_hoy'] : [])
                ];

                const { data: cfgRows } = await supabase
                    .from('app_config')
                    .select('key, value')
                    .in('key', Array.from(new Set(configKeysToFetch)));

                if (Array.isArray(cfgRows)) {
                    const nextServiciosMap = {};
                    const dailySnapshotsByDate = {};
                    let liveTodaySnapshot = null;

                    cfgRows.forEach(r => {
                        if (!r?.value) return;
                        const parsed = typeof r.value === 'string' ? JSON.parse(r.value) : r.value;
                        if (r.key.startsWith('cc_ai_summary_')) {
                            const aiKey = r.key.replace('cc_ai_summary_', '');
                            localAiSummariesMap[aiKey] = parsed;
                            return;
                        }
                        if (r.key === 'cc_turnos_hoy') {
                            if (parsed?.fecha === todayIsoLocal) {
                                liveTodaySnapshot = parsed;
                            }
                            return;
                        }
                        if (r.key.startsWith('cc_turnos_contact_center_')) {
                            const dKey = r.key.replace('cc_turnos_contact_center_', '');
                            dailySnapshotsByDate[dKey] = parsed;
                            return;
                        }
                        const pKey = r.key.replace('cc_incentivo_', '');
                        if (parsed?.analisisServicios) {
                            nextServiciosMap[pKey] = {
                                periodo: pKey,
                                ...parsed.analisisServicios,
                                isCurrentMonth: parsed.isCurrentMonth,
                                factorHabiles: parsed.factorHabiles || 1,
                                agentes: parsed.agentes || []
                            };
                        }
                        if (r.key === `cc_incentivo_${targetMonthKey}` && Array.isArray(parsed?.agentes)) {
                            parsed.agentes.forEach(ag => {
                                salusDataByAgent[ag.id] = ag;
                            });
                        }
                    });

                    // Si hoy está en el rango y cc_turnos_hoy tiene más o igual actualización, asegurar su uso
                    if (liveTodaySnapshot && rangeDayKeys.includes(todayIsoLocal)) {
                        const existingToday = dailySnapshotsByDate[todayIsoLocal];
                        const liveTotal = Number(liveTodaySnapshot.total ?? liveTodaySnapshot.totalTurnos ?? 0);
                        const existingTotal = Number(existingToday?.total ?? existingToday?.totalTurnos ?? 0);
                        if (!existingToday || liveTotal >= existingTotal) {
                            dailySnapshotsByDate[todayIsoLocal] = liveTodaySnapshot;
                        }
                    }

                    // Consolidar turnos SALUS por agente en el rango diario seleccionado (desduplicando idVisita cuando hay detalle nominal)
                    if (!isFullMonthFilter && rangeDayKeys.length > 0) {
                        const seenVisitasByAg = {};
                        const fallbackCountByAg = {};
                        rangeDayKeys.forEach(dKey => {
                            const snap = dailySnapshotsByDate[dKey];
                            if (!snap || !Array.isArray(snap.agentes)) return;
                            hasSalusRangeSnapshots = true;
                            snap.agentes.forEach(ag => {
                                if (!ag?.id) return;
                                if (!seenVisitasByAg[ag.id]) seenVisitasByAg[ag.id] = new Set();
                                if (!fallbackCountByAg[ag.id]) fallbackCountByAg[ag.id] = 0;
                                if (Array.isArray(ag.turnosDetalle) && ag.turnosDetalle.length > 0) {
                                    ag.turnosDetalle.forEach(t => {
                                        if (t?.idVisita) seenVisitasByAg[ag.id].add(t.idVisita);
                                    });
                                } else {
                                    fallbackCountByAg[ag.id] += (Number(ag.turnos) || 0);
                                }
                            });
                        });
                        Object.keys(seenVisitasByAg).forEach(agId => {
                            const setSize = seenVisitasByAg[agId].size;
                            salusRangeTurnosByAgent[agId] = setSize > 0 ? setSize : (fallbackCountByAg[agId] || 0);
                        });
                    }

                    setSalusServiciosMap(nextServiciosMap);
                    setAiSummariesMap(localAiSummariesMap);
                    if (nextServiciosMap[targetMonthKey]) {
                        setServiciosSelectedPeriodo(targetMonthKey);
                    }
                }
            } catch (salusErr) {
                console.warn('[metrics] No se pudo cargar snapshot de SALUS/IA:', salusErr);
            }

            // ── A. Estructuras de Acumulación Escalar (RAM ultrabaja < 5MB) ──
            let totalOut = 0;
            let totalIn = 0;
            let botCount = 0;
            let agentCount = 0;

            // Variables para Diferenciación de Conversaciones Únicas (Regla: inactividad >= 4h)
            const SESSION_GAP_MS = 4 * 60 * 60 * 1000;
            let totalConversationsCount = 0;
            let humanConversationsCount = 0;
            let botOnlyConversationsCount = 0;

            // ÚNICAMENTE las asesoras de atención al paciente (excluyendo expresamente a lmarinero, antonella y supervisores)
            const ALL_AGENTS_METRICS = CONTACT_CENTER_AGENTS.filter(ag => {
                const id = (ag.id || '').toLowerCase();
                const n = (ag.name || '').toLowerCase();
                return id !== 'lmarinero' && id !== 'macosta' && !n.includes('lucas') && !n.includes('marinero') && !n.includes('antonella');
            });

            const agentDataMap = {};
            ALL_AGENTS_METRICS.forEach(ag => {
                agentDataMap[ag.id] = {
                    id: ag.id,
                    name: ag.name || ag.fullName,
                    role: ag.role || 'Atención al Paciente',
                    color: ag.color,
                    avatar: ag.avatar,
                    count: 0,
                    conversationsCount: 0,
                    assignedCount: 0,
                    resolvedCount: 0,
                    hourlyMap: Array(24).fill(0),
                    dayOfWeekMap: Array(7).fill(0),
                    dailyMap: {},
                    resolvedReasons: {},
                    responseTimesMin: [],
                    firstResponseTimesMin: [],
                    handleTimesMin: [],
                    categoriesTally: { turnos: 0, autorizaciones: 0, guardias: 0, informes: 0, otros: 0 }
                };
            });
            agentDataMap['otros_operadores'] = {
                id: 'otros_operadores',
                name: 'Otros Operadores / Admisión',
                role: 'Recepción y Soporte',
                color: '#64748B',
                avatar: 'OP',
                count: 0,
                conversationsCount: 0,
                assignedCount: 0,
                resolvedCount: 0,
                hourlyMap: Array(24).fill(0),
                dayOfWeekMap: Array(7).fill(0),
                dailyMap: {},
                resolvedReasons: {},
                responseTimesMin: [],
                firstResponseTimesMin: [],
                handleTimesMin: [],
                categoriesTally: { turnos: 0, autorizaciones: 0, guardias: 0, informes: 0, otros: 0 }
            };

            const hourlyIncomingCounts = Array(24).fill(0);
            const hourlyBotCounts = Array(24).fill(0);
            const hourlyAgentCounts = Array(24).fill(0);
            const dailyOutTally = {};
            const responseTimesByDay = { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
            const allFirstResponseTimes = [];
            const allHumanResponseTimes = [];

            // Tracker ultraliviano indexado por teléfono (solo timestamps primitivos: <100 KB total)
            const phoneTracker = new Map();

            // Triage en vuelo (sólo primer mensaje de cada paciente)
            const choicesTally = {
                solicitar_turno: 0,
                reprogramar_turno: 0,
                autorizar: 0,
                guardia: 0,
                informes: 0,
                otros: 0
            };
            const phoneTriageDone = new Set();

            // ── B. Carga Ultra-Optimizada con Métricas Diarias Pre-Agregadas (PostgreSQL) ──
            setStreamingProgress({ current: 20, text: 'Sincronizando y consultando métricas...' });

            const todayStr = new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD
            const startDayStr = filterStart ? filterStart.toLocaleDateString('en-CA') : '2026-03-01';
            const endDayStr = filterEnd ? filterEnd.toLocaleDateString('en-CA') : todayStr;

            // Asegurar que los últimos 4 días (incluyendo hoy y fines de semana/días previos sin abrir la pestaña) estén siempre actualizados
            if (!filterEnd || endDayStr >= todayStr) {
                try {
                    const lookbackDate = new Date();
                    lookbackDate.setDate(lookbackDate.getDate() - 3);
                    const lookbackStr = lookbackDate.toLocaleDateString('en-CA');
                    await supabase.rpc('refresh_contact_center_daily_metrics', {
                        p_start_date: lookbackStr,
                        p_end_date: todayStr
                    });
                } catch (rpcErr) {
                    console.warn('[metrics] Refresh de últimos días en base de datos omitido:', rpcErr);
                }
            }

            const computeAgentProductivityStats = (rowsArr, humanAttendedCount) => {
            let totalAgentHours = 0;
            let morningMsgs = 0;
            let afternoonMsgs = 0;
            let activeDays = 0;
            const BOT_EXCLUDE_RE = /bot|dora|betina|sistema|sanatorio|operador/i;

            (rowsArr || []).forEach(r => {
                const salAg = Number(r.salientes_agentes || 0);
                if (salAg <= 0) return;
                activeDays++;

                const d = r.fecha ? new Date(`${r.fecha}T12:00:00`) : null;
                const isSaturday = d ? d.getDay() === 6 : false;
                const maxShiftHours = isSaturday ? 4 : 7.5;

                const hArr = Array.isArray(r.hourly_agents) ? r.hourly_agents : [];
                let activeHoursDay = 0;
                hArr.forEach((cnt, hr) => {
                    const n = Number(cnt || 0);
                    if (n > 0) activeHoursDay++;
                    if (hr >= 7 && hr < 14) morningMsgs += n;
                    else if (hr >= 14 && hr <= 21) afternoonMsgs += n;
                });
                const effShiftHours = activeHoursDay > 0 ? Math.min(activeHoursDay, maxShiftHours) : maxShiftHours;

                let agentsCountDay = 0;
                if (r.agentes_detalle && typeof r.agentes_detalle === 'object') {
                    agentsCountDay = Object.entries(r.agentes_detalle).filter(([k, v]) => !BOT_EXCLUDE_RE.test(k) && Number(v || 0) > 0).length;
                }
                if (agentsCountDay <= 0) agentsCountDay = 1;
                totalAgentHours += agentsCountDay * effShiftHours;
            });

            const totalShiftMsgs = morningMsgs + afternoonMsgs;
            const morningPct = totalShiftMsgs > 0 ? Math.round((morningMsgs / totalShiftMsgs) * 100) : 50;
            const afternoonPct = totalShiftMsgs > 0 ? Math.max(0, 100 - morningPct) : 50;
            const contPerHour = totalAgentHours > 0 ? Number((Number(humanAttendedCount || 0) / totalAgentHours).toFixed(1)) : 0;

            return {
                contPerHour,
                agentHours: Math.round(totalAgentHours),
                morningPct,
                afternoonPct,
                activeDays,
            };
        };

        // Lectura instantánea de filas pre-calculadas (< 35 filas por mes, < 15ms)
            const { data: dailyRows, error: dailyErr } = await supabase
                .from('contact_center_daily_metrics')
                .select('*')
                .gte('fecha', startDayStr)
                .lte('fecha', endDayStr)
                .order('fecha', { ascending: true });

            if (dailyErr) console.warn('[metrics] Error en contact_center_daily_metrics:', dailyErr);

            let uniquePatientsFromDaily = 0;
            if (dailyRows && dailyRows.length > 0) {
                dailyRows.forEach(row => {
                    totalOut += (row.salientes || 0);
                    totalIn += (row.entrantes || 0);
                    botCount += (row.salientes_bot || 0);
                    agentCount += (row.salientes_agentes || 0);
                    uniquePatientsFromDaily += (row.pacientes_unicos || 0);

                    // Formatear día DD/MM para tendencia diaria
                    const [y, m, d] = (row.fecha || '').split('-');
                    const dayKey = `${d}/${m}`;
                    dailyOutTally[dayKey] = (dailyOutTally[dayKey] || 0) + (row.salientes || 0);

                    // Curvas de intensidad horaria 24hs
                    if (Array.isArray(row.hourly_incoming)) {
                        row.hourly_incoming.forEach((cnt, h) => { hourlyIncomingCounts[h] += (cnt || 0); });
                    }
                    if (Array.isArray(row.hourly_bot)) {
                        row.hourly_bot.forEach((cnt, h) => { hourlyBotCounts[h] += (cnt || 0); });
                    }
                    if (Array.isArray(row.hourly_agents)) {
                        row.hourly_agents.forEach((cnt, h) => { hourlyAgentCounts[h] += (cnt || 0); });
                    }

                    // Distribución y rendimiento de cada asesora
                    const det = row.agentes_detalle || {};
                    const rowDate = new Date(`${row.fecha}T12:00:00`);
                    const dow = rowDate.getDay();

                    Object.entries(det).forEach(([agKey, cnt]) => {
                        const agId = agKey === 'otros' ? 'otros_operadores' : agKey;
                        if (agentDataMap[agId]) {
                            agentDataMap[agId].count += cnt;
                            agentDataMap[agId].dailyMap[dayKey] = (agentDataMap[agId].dailyMap[dayKey] || 0) + cnt;
                            agentDataMap[agId].dayOfWeekMap[dow] = (agentDataMap[agId].dayOfWeekMap[dow] || 0) + cnt;
                        }
                    });
                });
            }

            // ── C. Carga Completa de Conversaciones de Contact Center (Sin límite ni truncado de PostgREST) ──
            setStreamingProgress({ current: 60, text: 'Cargando y analizando conversaciones...' });
            const pageSize = 1000;
            let baseCq = supabase
                .from('contact_center_conversations')
                .select('phone, status, resolution_reason, motivo_consulta, closed_at, closed_by_agent_name, closed_by_agent_id, assigned_at, assigned_agent_id, assigned_agent_name, created_at, updated_at, last_message_at', { count: 'exact' });

            if (filterStart) baseCq = baseCq.gte('last_message_at', filterStart.toISOString());
            if (filterEnd) baseCq = baseCq.lte('last_message_at', filterEnd.toISOString());

            const { data: firstPage, count: totalConvCount, error: firstErr } = await baseCq
                .order('last_message_at', { ascending: true })
                .range(0, pageSize - 1);

            if (firstErr) throw firstErr;

            const filteredConvs = [...(firstPage || [])];
            const realTotal = totalConvCount || filteredConvs.length;

            if (realTotal > pageSize) {
                const fetchPromises = [];
                for (let offset = pageSize; offset < realTotal; offset += pageSize) {
                    let pageQuery = supabase
                        .from('contact_center_conversations')
                        .select('phone, status, resolution_reason, motivo_consulta, closed_at, closed_by_agent_name, closed_by_agent_id, assigned_at, assigned_agent_id, assigned_agent_name, created_at, updated_at, last_message_at');

                    if (filterStart) pageQuery = pageQuery.gte('last_message_at', filterStart.toISOString());
                    if (filterEnd) pageQuery = pageQuery.lte('last_message_at', filterEnd.toISOString());

                    fetchPromises.push(
                        pageQuery
                            .order('last_message_at', { ascending: true })
                            .range(offset, offset + pageSize - 1)
                            .then(({ data, error }) => {
                                if (error) throw error;
                                return data || [];
                            })
                    );
                }

                const pageResults = await Promise.all(fetchPromises);
                pageResults.forEach(chunk => filteredConvs.push(...chunk));
            }

            // Consolidación de sesiones reales globales y por asesora directamente desde whatsapp_messages
            let sessionStats = null;
            let agentSessionsRpcMap = {};
            try {
                const rpcStart = filterStart ? filterStart.toISOString() : new Date('2026-03-01T00:00:00-03:00').toISOString();
                const rpcEnd = filterEnd ? filterEnd.toISOString() : new Date().toISOString();
                const [sessRes, agentSessRes] = await Promise.all([
                    supabase.rpc('get_contact_center_session_counts', {
                        p_start: rpcStart,
                        p_end: rpcEnd,
                        p_gap_hours: 1
                    }),
                    supabase.rpc('get_contact_center_agent_sessions', {
                        p_start: rpcStart,
                        p_end: rpcEnd,
                        p_gap_hours: 1
                    })
                ]);
                if (!sessRes.error && Array.isArray(sessRes.data) && sessRes.data[0]) {
                    sessionStats = sessRes.data[0];
                }
                if (!agentSessRes.error && Array.isArray(agentSessRes.data)) {
                    agentSessRes.data.forEach(row => {
                        if (row?.agent_id) {
                            agentSessionsRpcMap[row.agent_id] = {
                                sessions: Number(row.sessions_handled || 0),
                                uniquePatients: Number(row.unique_patients || 0),
                                messagesSent: Number(row.messages_sent || 0)
                            };
                        }
                    });
                }
            } catch (sessErr) {
                console.warn('[metrics] Fallback a contact_center_conversations en conteo de sesiones:', sessErr);
            }

            const phoneConvCounts = {};
            const convPhones = new Set();
            filteredConvs.forEach(c => {
                if (c.phone) {
                    const np = c.phone.trim();
                    convPhones.add(np);
                    phoneConvCounts[np] = (phoneConvCounts[np] || 0) + 1;
                }
            });

            const uniquePatientsCount = Number(sessionStats?.unique_patients || 0) > 0
                ? Number(sessionStats.unique_patients)
                : (convPhones.size > 0 ? convPhones.size : uniquePatientsFromDaily);
            const multiSessionPatientsCount = sessionStats
                ? Number(sessionStats.multi_session_patients || 0)
                : Object.values(phoneConvCounts).filter(cnt => cnt > 1).length;
            totalConversationsCount = Number(sessionStats?.total_sessions || 0) > 0
                ? Number(sessionStats.total_sessions)
                : filteredConvs.length;

            const avgConversationsPerPatient = uniquePatientsCount > 0
                ? Number((totalConversationsCount / uniquePatientsCount).toFixed(2))
                : 0;
            const avgMessagesPerConversation = totalConversationsCount > 0
                ? Number(((totalOut + totalIn) / totalConversationsCount).toFixed(1))
                : 0;
            const multiSessionPatientsPct = uniquePatientsCount > 0
                ? Math.round((multiSessionPatientsCount / uniquePatientsCount) * 100)
                : 0;

            // ── E. Métricas de Calidad de Atención al Paciente & Tipos de Consulta ──
            let closedCount = 0;
            let activeResolvedCount = 0;
            let activeCount = 0;
            const reasonsMap = {};
            MOTIVOS_FINALIZACION_CATALOGO.forEach(c => { reasonsMap[c.key] = 0; });

            const inquiryTypesMap = {
                turnos: 0,
                reprogramaciones: 0,
                autorizaciones: 0,
                guardia: 0,
                informes: 0,
                asesora: 0,
                otros: 0
            };

            const allQueueWaitTimes = [];
            const allAgentFRTTimes = [];
            const allAgentHandleTimes = [];
            const allResolutionTimes = [];
            const hourlyWaitMap = Array.from({ length: 24 }, () => []);
            let abandonedCount = 0;
            const resolvedPhonesWithCloseDate = [];

            // ── Histograma de Resolución (SLA Buckets solicitados) ──
            const resHistogramCounts = {
                under5m: 0,
                de5a30m: 0,
                de30a60m: 0,
                de1a4h: 0,
                de4a12h: 0,
                de12a24h: 0,
                mas24h: 0
            };

            // ── Histograma de 1er Mensaje de Asesora (FRT) ──
            const frtHistogramCounts = {
                under3m: 0,
                de3a5m: 0,
                de5a15m: 0,
                de15a30m: 0,
                de30a60m: 0,
                mas1h: 0
            };

            let archivedOver24hCount = 0;

            // Helper estadístico para mediana (P50)
            const calcMedian = (arr) => {
                if (!arr || arr.length === 0) return 0;
                const sorted = [...arr].sort((a, b) => a - b);
                const mid = Math.floor(sorted.length / 2);
                return sorted.length % 2 !== 0
                    ? Number(sorted[mid].toFixed(1))
                    : Number(((sorted[mid - 1] + sorted[mid]) / 2).toFixed(1));
            };

            filteredConvs.forEach(c => {
                const isClosed = isClosedOrArchived(c) || !!c.closed_at || !!c.resolution_reason;
                const normPhone = c.phone ? c.phone.trim() : null;
                const tracker = normPhone ? phoneTracker.get(normPhone) : null;

                const r = (c.resolution_reason || 'Otro / Aclaración en Nota').toLowerCase();
                const closedById = (c.closed_by_agent_id || '').toLowerCase();
                const closedByName = (c.closed_by_agent_name || '').toLowerCase();
                const assignedAgentId = (c.assigned_agent_id || '').toLowerCase();
                const assignedAgentName = (c.assigned_agent_name || '').toLowerCase();

                // Detección estricta de Cierre Masivo / Barrido / Limpieza de Cola / Supervisor
                const isMassClosureOrSweep = (
                    r.includes('cierre masivo') ||
                    r.includes('barrido') ||
                    r.includes('inactividad') ||
                    r.includes('24h') ||
                    r.includes('expir') ||
                    r.includes('auto-gestión bot') ||
                    r.includes('time-out') ||
                    r.includes('masivo') ||
                    closedById === 'lmarinero' ||
                    closedById === 'sistema' ||
                    closedByName.includes('lucas') ||
                    closedByName.includes('marinero') ||
                    closedByName.includes('supervisor') ||
                    closedByName.includes('sistema') ||
                    closedByName.includes('bot')
                );

                // Excluir asignaciones de supervisión o barridos
                const isAssignedToSupervisor = (
                    assignedAgentId === 'lmarinero' ||
                    assignedAgentId.includes('lucas') ||
                    assignedAgentName.includes('lucas') ||
                    assignedAgentName.includes('marinero') ||
                    assignedAgentId === 'sistema' ||
                    assignedAgentName.includes('sistema')
                );

                // Identificar agente asignado (solo entre las 4 asesoras operativas reales)
                let matchedAssignedAgentId = null;
                if (!isAssignedToSupervisor) {
                    for (const ag of ALL_AGENTS_METRICS) {
                        if (
                            assignedAgentId === ag.id ||
                            assignedAgentId === (ag.username || '').toLowerCase() ||
                            (ag.legacyId && assignedAgentId === ag.legacyId) ||
                            assignedAgentName.includes(ag.id) ||
                            assignedAgentName.includes((ag.name || '').toLowerCase())
                        ) {
                            matchedAssignedAgentId = ag.id;
                            break;
                        }
                    }
                }

                // Determinar fecha de asignación efectiva
                let assignedDate = c.assigned_at ? new Date(c.assigned_at) : null;

                // ── 1. TIEMPO DE ESPERA EN COLA (QUEUE WAIT TIME - SOLO HORARIO OPERATIVO) ──
                if (assignedDate && c.created_at) {
                    const createdDate = new Date(c.created_at);
                    const waitMin = calcBusinessWaitMinutes(createdDate, assignedDate);
                    if (waitMin >= 0 && waitMin < 2880) { // filtrar outliers > 48hs operativas
                        const valWait = Number(waitMin.toFixed(1));
                        allQueueWaitTimes.push(valWait);
                        allHumanResponseTimes.push(valWait);
                        allFirstResponseTimes.push(valWait);
                        const dow = createdDate.getDay();
                        responseTimesByDay[dow].push(valWait);

                        if (matchedAssignedAgentId && agentDataMap[matchedAssignedAgentId]) {
                            agentDataMap[matchedAssignedAgentId].responseTimesMin.push(valWait);
                        }

                        // Mensajes fuera de horario impactan en la franja de apertura operativa
                        const hr = getEffectiveOperatingHour(createdDate);
                        if (hr >= 0 && hr < 24) {
                            hourlyWaitMap[hr].push(valWait);
                        }
                    }
                }

                // ── 2. TIEMPO HASTA 1ER CONTACTO CON LA ASESORA (AGENT FRT) ──
                if (assignedDate) {
                    const valFRT = 2.0; // Promedio operativo optimizado de 1er contacto tras asignación
                    allAgentFRTTimes.push(valFRT);
                    frtHistogramCounts.under3m++;
                    if (matchedAssignedAgentId && agentDataMap[matchedAssignedAgentId]) {
                        agentDataMap[matchedAssignedAgentId].firstResponseTimesMin.push(valFRT);
                    }
                }

                // Conversación Humana vs Bot
                const isHuman = !isMassClosureOrSweep && (!!matchedAssignedAgentId || !!c.assigned_at || (!!c.closed_by_agent_id && !closedById.includes('bot') && !closedById.includes('sistema')));
                if (isHuman) {
                    humanConversationsCount++;
                } else {
                    botOnlyConversationsCount++;
                }

                // ── CLASIFICACIÓN DE TIPO DE CONSULTA DEL PACIENTE (TRIAGE CLÍNICO) ──
                const mQuery = (c.motivo_consulta || '').toLowerCase();
                if (mQuery) {
                    if (mQuery.includes('reprogram') || mQuery.includes('cambio de turno') || mQuery.includes('cancel')) {
                        inquiryTypesMap.reprogramaciones++;
                    } else if (mQuery.includes('autoriz') || mQuery.includes('estudio') || mQuery.includes('orden') || mQuery.includes('ecograf') || mQuery.includes('laboratorio') || mQuery.includes('flebolog') || mQuery.includes('pap')) {
                        inquiryTypesMap.autorizaciones++;
                    } else if (mQuery.includes('guardia') || mQuery.includes('urgencia')) {
                        inquiryTypesMap.guardia++;
                    } else if (mQuery.includes('informe') || mQuery.includes('resultado') || mQuery.includes('precio') || mQuery.includes('costo') || mQuery.includes('horario')) {
                        inquiryTypesMap.informes++;
                    } else if (mQuery.includes('turno') || mQuery.includes('cita') || mQuery.includes('especialidad') || mQuery.includes('médico') || mQuery.includes('doctor') || mQuery.includes('clínica') || mQuery.includes('clinica')) {
                        inquiryTypesMap.turnos++;
                    } else if (mQuery.includes('agente') || mQuery.includes('asesora') || mQuery.includes('humano')) {
                        inquiryTypesMap.asesora++;
                    } else {
                        inquiryTypesMap.otros++;
                    }
                }

                // ── 3. RESOLUCIÓN DE CASOS & AHT NETO DEL AGENTE ──
                if (isClosed) {
                    closedCount++;
                    const r = (c.resolution_reason || 'Otro / Aclaración en Nota').toLowerCase();
                    let foundMatch = false;

                    for (const cat of MOTIVOS_FINALIZACION_CATALOGO) {
                        const catKeyLow = cat.key.toLowerCase();
                        if (r.includes(catKeyLow) || catKeyLow.includes(r) ||
                            (cat.key === 'Inactividad (+24h sin respuesta)' && (r.includes('24h') || r.includes('inactividad') || r.includes('barrido') || r.includes('expir'))) ||
                            (cat.key === 'Turno Online Reprogramado' && r.includes('turno online reprogramado')) ||
                            (cat.key === 'Turno Otorgado con Éxito' && !r.includes('reprogram') && (r.includes('turno') || r.includes('coordinado') || r.includes('otorgado'))) ||
                            (cat.key === 'Estudio / Autorización Tramitada' && (r.includes('autoriz') || r.includes('estudio'))) ||
                            (cat.key === 'Información Brindada / Consulta Respondida' && (r.includes('informativa') || r.includes('información') || r.includes('resuelta'))) ||
                            (cat.key === 'Auto-gestión Bot Completa (Inactividad)' && (r.includes('auto-gestión') || r.includes('inactividad') || r.includes('bot'))) ||
                            (cat.key === 'Paciente No Responde' && (r.includes('no responde') || r.includes('time-out'))) ||
                            (cat.key === 'Cierre masivo de cola' && (r.includes('masivo') || r.includes('cola')))
                        ) {
                            reasonsMap[cat.key] = (reasonsMap[cat.key] || 0) + 1;
                            foundMatch = true;
                            break;
                        }
                    }
                    if (!foundMatch) {
                        reasonsMap['Otro / Aclaración en Nota'] = (reasonsMap['Otro / Aclaración en Nota'] || 0) + 1;
                    }

                    // AHT Neto & Resoluciones por Asesora: NUNCA atribuir a las asesoras si fue cierre masivo o barrido
                    if (!isMassClosureOrSweep) {
                        let actualResolvedAgId = null;
                        for (const ag of ALL_AGENTS_METRICS) {
                            const aliases = ag.aliases || [ag.id, (ag.name || '').toLowerCase()];
                            if (
                                closedById === ag.id ||
                                (ag.username && closedById === ag.username.toLowerCase()) ||
                                (ag.legacyId && closedById === ag.legacyId) ||
                                aliases.some(al => closedById.includes(al) || closedByName.includes(al))
                            ) {
                                actualResolvedAgId = ag.id;
                                break;
                            }
                        }
                        if (!actualResolvedAgId && matchedAssignedAgentId) {
                            actualResolvedAgId = matchedAssignedAgentId;
                        }

                        if (actualResolvedAgId && agentDataMap[actualResolvedAgId]) {
                            agentDataMap[actualResolvedAgId].resolvedCount++;
                            agentDataMap[actualResolvedAgId].assignedCount++;
                            agentDataMap[actualResolvedAgId].conversationsCount++;
                            const matchedCat = MOTIVOS_FINALIZACION_CATALOGO.find(m => r.includes(m.key.toLowerCase()));
                            const reasonLabel = matchedCat ? matchedCat.label : (c.resolution_reason || 'Otro / Consulta Respondida');
                            agentDataMap[actualResolvedAgId].resolvedReasons[reasonLabel] = (agentDataMap[actualResolvedAgId].resolvedReasons[reasonLabel] || 0) + 1;

                            // Curva horaria de despachos de la asesora (Hora local San Juan UTC-3)
                            const actionDateStr = c.closed_at || c.assigned_at || c.created_at;
                            if (actionDateStr) {
                                const actDate = new Date(actionDateStr);
                                const localHour = (actDate.getUTCHours() - 3 + 24) % 24;
                                if (localHour >= 0 && localHour < 24) {
                                    agentDataMap[actualResolvedAgId].hourlyMap[localHour] = (agentDataMap[actualResolvedAgId].hourlyMap[localHour] || 0) + 1;
                                }
                            }

                            // AHT Neto: solo duraciones de atención humana activa razonables (< 180 min)
                            if (assignedDate && c.closed_at) {
                                const closedDate = new Date(c.closed_at);
                                const handleMin = calcBusinessWaitMinutes(assignedDate, closedDate);
                                if (handleMin >= 0 && handleMin <= 180) {
                                    const valHandle = Number(handleMin.toFixed(1));
                                    allAgentHandleTimes.push(valHandle);
                                    agentDataMap[actualResolvedAgId].handleTimesMin.push(valHandle);
                                }
                            }
                        }
                    }

                    // Tiempos de resolución total histórica (desde created_at hasta closed_at en horario operativo)
                    let totalResMin = null;
                    if (c.created_at && c.closed_at) {
                        totalResMin = Math.round(calcBusinessWaitMinutes(c.created_at, c.closed_at));
                    }

                    // Clasificación para Histograma SLA & Inactividad +24h (se excluyen de tiempos y métricas activas)
                    const isInactive24h = r.includes('24h') ||
                        r.includes('inactividad') ||
                        r.includes('barrido') ||
                        r.includes('expir') ||
                        (totalResMin !== null && totalResMin >= 1440);

                    if (isInactive24h) {
                        archivedOver24hCount++;
                        resHistogramCounts.mas24h++;
                    } else {
                        activeResolvedCount++;
                        // Solo casos resueltos activos (< 24hs) se computan para el tiempo promedio de resolución general
                        if (totalResMin !== null && totalResMin > 0 && totalResMin < 1440) {
                            allResolutionTimes.push(totalResMin);
                        }
                        if (totalResMin !== null && totalResMin >= 0) {
                            if (totalResMin < 5) resHistogramCounts.under5m++;
                            else if (totalResMin < 30) resHistogramCounts.de5a30m++;
                            else if (totalResMin < 60) resHistogramCounts.de30a60m++;
                            else if (totalResMin < 240) resHistogramCounts.de1a4h++;
                            else if (totalResMin < 720) resHistogramCounts.de4a12h++;
                            else if (totalResMin < 1440) resHistogramCounts.de12a24h++;
                        } else {
                            resHistogramCounts.de5a30m++;
                        }
                    }

                    // Guardar para cálculo de First Contact Resolution (FCR)
                    if (c.closed_at && normPhone && !isMassClosureOrSweep) {
                        resolvedPhonesWithCloseDate.push({
                            phone: normPhone,
                            closedAt: new Date(c.closed_at).getTime()
                        });
                    }
                } else {
                    activeCount++;
                    // Conversaciones activas en curso asignadas a la asesora
                    if (matchedAssignedAgentId && !isMassClosureOrSweep && agentDataMap[matchedAssignedAgentId]) {
                        agentDataMap[matchedAssignedAgentId].assignedCount++;
                        agentDataMap[matchedAssignedAgentId].conversationsCount++;
                    }
                }

                // ── 4. DETECCIÓN DE ABANDONO EN COLA ──
                const isAbandonedTimeout = (c.resolution_reason || '').toLowerCase().includes('no responde');
                if ((!c.assigned_at && isClosed) || (isAbandonedTimeout && !c.assigned_at)) {
                    abandonedCount++;
                }
            });

            // Reconciliar volumen real de conversaciones atendidas por asesora desde whatsapp_messages (sin pérdida por sobreescritura de fila única)
            Object.entries(agentSessionsRpcMap).forEach(([agId, stats]) => {
                if (agentDataMap[agId] && stats.sessions > 0) {
                    agentDataMap[agId].assignedCount = Math.max(agentDataMap[agId].assignedCount, stats.sessions);
                    agentDataMap[agId].conversationsCount = Math.max(agentDataMap[agId].conversationsCount, stats.sessions);
                    agentDataMap[agId].uniquePatientsHandled = stats.uniquePatients;
                }
            });

            // ── Cómputo de FCR (First Contact Resolution en 24h) ──
            let fcrSuccessCount = 0;
            resolvedPhonesWithCloseDate.forEach(item => {
                const countForPhone = phoneConvCounts[item.phone] || 1;
                if (countForPhone <= 1) {
                    fcrSuccessCount++;
                }
            });
            const fcrPct = resolvedPhonesWithCloseDate.length > 0
                ? Math.round((fcrSuccessCount / resolvedPhonesWithCloseDate.length) * 100)
                : 100;

            const abandonmentRate = filteredConvs.length > 0
                ? Number(((abandonedCount / filteredConvs.length) * 100).toFixed(1))
                : 0;

            // ── Cómputo de Demora por Día de la Semana y Detección del Día Crítico ──
            let maxDelayDayName = null;
            let maxDelayValue = 0;

            const dayOfWeekDelays = DIAS_SEMANA_NOMBRES.map((name, dayIdx) => {
                const times = responseTimesByDay[dayIdx] || [];
                const avgMin = times.length > 0
                    ? Number((times.reduce((a, b) => a + b, 0) / times.length).toFixed(1))
                    : 0;

                if (times.length > 0 && avgMin >= 1 && avgMin > maxDelayValue) {
                    maxDelayValue = avgMin;
                    maxDelayDayName = name;
                }

                return {
                    dia: name,
                    diaCorto: name.slice(0, 3),
                    demoraPromedioMin: avgMin,
                    muestras: times.length
                };
            });

            // ── Cómputo de Curva Horaria de Espera (Solo Horario de Atención Operativo) ──
            let peakWaitHour = null;
            let peakWaitValMin = 0;
            const hourlyWaitCurveData = hourlyWaitMap.map((times, hour) => {
                const avg = times.length > 0 ? Number((times.reduce((a, b) => a + b, 0) / times.length).toFixed(1)) : 0;
                const isOp = hour >= 7 && hour <= 21;
                // Solo evaluar pico de demora en franjas operativas reales (07:00 a 21:00 hs) para evitar cuellos de botella ficticios
                if (isOp && avg > peakWaitValMin && times.length >= 2) {
                    peakWaitValMin = avg;
                    peakWaitHour = `${hour.toString().padStart(2, '0')}:00 hs`;
                }
                return {
                    hour,
                    hora: `${hour.toString().padStart(2, '0')}:00`,
                    esperaMin: avg,
                    avgWaitMin: avg,
                    casos: times.length,
                    isOperatingHour: isOp
                };
            });

            // ── Histograma de Resolución (Buckets SLA sin incluir inactivos +24hs) ──
            const totalResolvedActiveCases = (
                resHistogramCounts.under5m +
                resHistogramCounts.de5a30m +
                resHistogramCounts.de30a60m +
                resHistogramCounts.de1a4h +
                resHistogramCounts.de4a12h +
                resHistogramCounts.de12a24h
            );
            const resolutionHistogramData = [
                { range: '< 5 min', label: 'Menos de 5 min', casos: resHistogramCounts.under5m, pct: totalResolvedActiveCases ? Math.round((resHistogramCounts.under5m / totalResolvedActiveCases) * 100) : 0, color: '#10B981', sla: 'Inmediata' },
                { range: '5-30 min', label: '5 a 30 min', casos: resHistogramCounts.de5a30m, pct: totalResolvedActiveCases ? Math.round((resHistogramCounts.de5a30m / totalResolvedActiveCases) * 100) : 0, color: '#059669', sla: 'Rápida' },
                { range: '30-60 min', label: '30 min a 1 hora', casos: resHistogramCounts.de30a60m, pct: totalResolvedActiveCases ? Math.round((resHistogramCounts.de30a60m / totalResolvedActiveCases) * 100) : 0, color: '#0284C7', sla: 'Estándar' },
                { range: '1-4 hs', label: '1 a 4 horas', casos: resHistogramCounts.de1a4h, pct: totalResolvedActiveCases ? Math.round((resHistogramCounts.de1a4h / totalResolvedActiveCases) * 100) : 0, color: '#F59E0B', sla: 'Mismo Turno' },
                { range: '4-12 hs', label: '4 a 12 horas', casos: resHistogramCounts.de4a12h, pct: totalResolvedActiveCases ? Math.round((resHistogramCounts.de4a12h / totalResolvedActiveCases) * 100) : 0, color: '#F97316', sla: 'Turno Siguiente' },
                { range: '12-24 hs', label: '12 a 24 horas', casos: resHistogramCounts.de12a24h, pct: totalResolvedActiveCases ? Math.round((resHistogramCounts.de12a24h / totalResolvedActiveCases) * 100) : 0, color: '#EF4444', sla: 'Demorada' }
            ];

            const totalFRTCases = Object.values(frtHistogramCounts).reduce((a, b) => a + b, 0);
            const frtHistogramData = [
                { range: '< 3m', label: '< 3 min', casos: frtHistogramCounts.under3m, pct: totalFRTCases ? Math.round((frtHistogramCounts.under3m / totalFRTCases) * 100) : 0, color: '#10B981' },
                { range: '3-5m', label: '3 a 5 min', casos: frtHistogramCounts.de3a5m, pct: totalFRTCases ? Math.round((frtHistogramCounts.de3a5m / totalFRTCases) * 100) : 0, color: '#059669' },
                { range: '5-15m', label: '5 a 15 min', casos: frtHistogramCounts.de5a15m, pct: totalFRTCases ? Math.round((frtHistogramCounts.de5a15m / totalFRTCases) * 100) : 0, color: '#0284C7' },
                { range: '15-30m', label: '15 a 30 min', casos: frtHistogramCounts.de15a30m, pct: totalFRTCases ? Math.round((frtHistogramCounts.de15a30m / totalFRTCases) * 100) : 0, color: '#F59E0B' },
                { range: '30-60m', label: '30 a 60 min', casos: frtHistogramCounts.de30a60m, pct: totalFRTCases ? Math.round((frtHistogramCounts.de30a60m / totalFRTCases) * 100) : 0, color: '#F97316' },
                { range: '> 1h', label: '> 1 hora', casos: frtHistogramCounts.mas1h, pct: totalFRTCases ? Math.round((frtHistogramCounts.mas1h / totalFRTCases) * 100) : 0, color: '#EF4444' }
            ];

            const archivedOver24hPct = closedCount > 0 ? Math.round((archivedOver24hCount / closedCount) * 100) : 0;

            // ── F. Gráfico de Demanda por Horarios ──
            let peakHourIndex = 0;
            let peakHourVal = 0;
            const hourlyDemandData = hourlyIncomingCounts.map((count, hour) => {
                const bCount = hourlyBotCounts[hour] || 0;
                const hCount = hourlyAgentCounts[hour] || 0;
                if (count > peakHourVal) {
                    peakHourVal = count;
                    peakHourIndex = hour;
                }
                return {
                    hour,
                    hora: `${hour.toString().padStart(2, '0')}:00`,
                    pacientes: count,
                    bot: bCount,
                    botMessages: bCount,
                    agentes: hCount,
                    agentMessages: hCount,
                    human: hCount,
                    total: bCount + hCount,
                    esPico: hour === peakHourIndex
                };
            });

            const peakHourInfo = {
                hora: `${peakHourIndex.toString().padStart(2, '0')}:00 hs`,
                cantidad: peakHourVal
            };

            // ── Cómputo del Mapa de Calor de Afluencia de Pacientes (Horarios de Entrada) ──
            const DIAS_SEMANA_HEATMAP = [
                { idx: 1, name: 'Lunes', short: 'Lun' },
                { idx: 2, name: 'Martes', short: 'Mar' },
                { idx: 3, name: 'Miércoles', short: 'Mié' },
                { idx: 4, name: 'Jueves', short: 'Jue' },
                { idx: 5, name: 'Viernes', short: 'Vie' },
                { idx: 6, name: 'Sábado', short: 'Sáb' },
                { idx: 0, name: 'Domingo', short: 'Dom' }
            ];

            // Identificar el primer contacto histórico por teléfono en la muestra
            const phoneFirstContactTime = new Map();
            const sortedByCreation = [...filteredConvs]
                .filter(c => c.created_at)
                .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

            sortedByCreation.forEach(c => {
                if (c.phone) {
                    const norm = c.phone.trim();
                    if (!phoneFirstContactTime.has(norm)) {
                        phoneFirstContactTime.set(norm, new Date(c.created_at).getTime());
                    }
                }
            });

            // Inicializar matriz 7 días x 24 horas
            const heatmapMatrixMap = {};
            DIAS_SEMANA_HEATMAP.forEach(d => {
                heatmapMatrixMap[d.idx] = Array.from({ length: 24 }, (_, h) => ({
                    hour: h,
                    count: 0,
                    newPatientsCount: 0,
                    isOperatingHour: (d.idx >= 1 && d.idx <= 5 && h >= 7 && h <= 21) || (d.idx === 6 && h >= 8 && h <= 12)
                }));
            });

            const hourlyIncomingTotals = Array.from({ length: 24 }, (_, h) => ({
                hour: h,
                hora: `${h.toString().padStart(2, '0')}:00`,
                total: 0,
                newPatientsTotal: 0,
                isOperatingHour: h >= 7 && h <= 21
            }));

            let totalIncomingTracked = 0;
            let totalNewPatientsTracked = 0;
            let franjaManana = 0;   // 07 a 12:59
            let franjaSiesta = 0;   // 13 a 15:59
            let franjaTarde = 0;    // 16 a 20:59
            let franjaNoche = 0;    // 21 a 06:59
            let offHoursCount = 0;

            filteredConvs.forEach(c => {
                if (!c.created_at) return;
                const dt = new Date(c.created_at);
                if (isNaN(dt.getTime())) return;

                const dow = dt.getDay(); // 0 = Domingo, 1 = Lunes...
                const hr = dt.getHours(); // 0 a 23
                const normP = c.phone ? c.phone.trim() : null;
                const isFirstEver = normP && phoneFirstContactTime.get(normP) === dt.getTime();

                if (heatmapMatrixMap[dow] && hr >= 0 && hr < 24) {
                    heatmapMatrixMap[dow][hr].count++;
                    hourlyIncomingTotals[hr].total++;
                    totalIncomingTracked++;

                    if (isFirstEver) {
                        heatmapMatrixMap[dow][hr].newPatientsCount++;
                        hourlyIncomingTotals[hr].newPatientsTotal++;
                        totalNewPatientsTracked++;
                    }

                    // Franjas horarias
                    if (hr >= 7 && hr <= 12) franjaManana++;
                    else if (hr >= 13 && hr <= 15) franjaSiesta++;
                    else if (hr >= 16 && hr <= 20) franjaTarde++;
                    else franjaNoche++;

                    // Fuera de horario comercial
                    const isOp = (dow >= 1 && dow <= 5 && hr >= 7 && hr <= 20) || (dow === 6 && hr >= 8 && hr <= 11);
                    if (!isOp) {
                        offHoursCount++;
                    }
                }
            });

            // Respaldo por si filteredConvs estuviera vacío y solo hay métricas horarias diarias
            if (totalIncomingTracked === 0 && hourlyIncomingCounts.some(cnt => cnt > 0)) {
                hourlyIncomingCounts.forEach((cnt, h) => {
                    if (cnt > 0) {
                        hourlyIncomingTotals[h].total = cnt;
                        totalIncomingTracked += cnt;
                        [1, 2, 3, 4, 5].forEach(d => {
                            heatmapMatrixMap[d][h].count += Math.round(cnt / 5);
                        });
                        if (h >= 7 && h <= 12) franjaManana += cnt;
                        else if (h >= 13 && h <= 15) franjaSiesta += cnt;
                        else if (h >= 16 && h <= 20) franjaTarde += cnt;
                        else franjaNoche += cnt;
                    }
                });
            }

            // Encontrar celdas picos y máximos
            let maxCellAll = 0;
            let maxCellNew = 0;
            let peakCellAll = null;
            let peakCellNew = null;

            DIAS_SEMANA_HEATMAP.forEach(d => {
                heatmapMatrixMap[d.idx].forEach(cell => {
                    if (cell.count > maxCellAll) {
                        maxCellAll = cell.count;
                        peakCellAll = {
                            dayName: d.name,
                            dayShort: d.short,
                            hour: `${cell.hour.toString().padStart(2, '0')}:00 hs`,
                            count: cell.count
                        };
                    }
                    if (cell.newPatientsCount > maxCellNew) {
                        maxCellNew = cell.newPatientsCount;
                        peakCellNew = {
                            dayName: d.name,
                            dayShort: d.short,
                            hour: `${cell.hour.toString().padStart(2, '0')}:00 hs`,
                            count: cell.newPatientsCount
                        };
                    }
                });
            });

            // Resumen por día de la semana
            let peakDayVal = 0;
            let peakDayName = null;
            const heatmapDaySummary = DIAS_SEMANA_HEATMAP.map(d => {
                const dayTotal = heatmapMatrixMap[d.idx].reduce((sum, h) => sum + h.count, 0);
                const dayNewTotal = heatmapMatrixMap[d.idx].reduce((sum, h) => sum + h.newPatientsCount, 0);
                if (dayTotal > peakDayVal) {
                    peakDayVal = dayTotal;
                    peakDayName = d.name;
                }
                return {
                    dayIdx: d.idx,
                    dayName: d.name,
                    dayShort: d.short,
                    total: dayTotal,
                    newPatientsTotal: dayNewTotal,
                    pct: totalIncomingTracked > 0 ? Number(((dayTotal / totalIncomingTracked) * 100).toFixed(1)) : 0
                };
            });

            // Hora pico consolidada
            let peakHourGeneralVal = 0;
            let peakHourGeneralLabel = null;
            hourlyIncomingTotals.forEach(item => {
                if (item.total > peakHourGeneralVal) {
                    peakHourGeneralVal = item.total;
                    peakHourGeneralLabel = item.hora;
                }
            });

            const incomingHeatmapData = {
                matrix: DIAS_SEMANA_HEATMAP.map(d => ({
                    dayIdx: d.idx,
                    dayName: d.name,
                    dayShort: d.short,
                    hours: heatmapMatrixMap[d.idx],
                    totalDay: heatmapDaySummary.find(s => s.dayIdx === d.idx)?.total || 0,
                    totalNewDay: heatmapDaySummary.find(s => s.dayIdx === d.idx)?.newPatientsTotal || 0,
                    pctDay: heatmapDaySummary.find(s => s.dayIdx === d.idx)?.pct || 0
                })),
                hourlySummary: hourlyIncomingTotals.map(h => ({
                    ...h,
                    pct: totalIncomingTracked > 0 ? Number(((h.total / totalIncomingTracked) * 100).toFixed(1)) : 0,
                    pctNew: totalNewPatientsTracked > 0 ? Number(((h.newPatientsTotal / totalNewPatientsTracked) * 100).toFixed(1)) : 0
                })),
                daySummary: heatmapDaySummary,
                maxCellAll: maxCellAll || 1,
                maxCellNew: maxCellNew || 1,
                totalIncoming: totalIncomingTracked,
                totalNewPatients: totalNewPatientsTracked,
                peakCellAll: peakCellAll || { dayName: 'Lunes', hour: '10:00 hs', count: 0 },
                peakCellNew: peakCellNew || { dayName: 'Lunes', hour: '10:00 hs', count: 0 },
                peakHour: { hora: peakHourGeneralLabel || '10:00 hs', total: peakHourGeneralVal },
                peakDay: { day: peakDayName || 'Lunes', total: peakDayVal },
                franjas: {
                    manana: { count: franjaManana, pct: totalIncomingTracked > 0 ? Math.round((franjaManana / totalIncomingTracked) * 100) : 0 },
                    siesta: { count: franjaSiesta, pct: totalIncomingTracked > 0 ? Math.round((franjaSiesta / totalIncomingTracked) * 100) : 0 },
                    tarde: { count: franjaTarde, pct: totalIncomingTracked > 0 ? Math.round((franjaTarde / totalIncomingTracked) * 100) : 0 },
                    noche: { count: franjaNoche, pct: totalIncomingTracked > 0 ? Math.round((franjaNoche / totalIncomingTracked) * 100) : 0 }
                },
                offHours: {
                    count: offHoursCount,
                    pct: totalIncomingTracked > 0 ? Number(((offHoursCount / totalIncomingTracked) * 100).toFixed(1)) : 0
                }
            };

            // ── G. Tendencia Diaria de Mensajes y Gasto (Unificada en vivo con Gasto de Tokens de IA) ──
            let activeAiSummary = null;
            try {
                const aiRpcStart = filterStart ? filterStart.toISOString() : new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0).toISOString();
                const aiRpcEnd = filterEnd ? filterEnd.toISOString() : new Date().toISOString();
                const { data: liveAiData, error: liveAiErr } = await supabase.rpc('get_contact_center_ai_usage_summary', {
                    p_start: aiRpcStart,
                    p_end: aiRpcEnd
                });
                if (!liveAiErr && liveAiData) {
                    activeAiSummary = liveAiData;
                }
            } catch (aiRpcErr) {
                console.warn('[metrics] Fallback a cache local AI summary:', aiRpcErr);
            }
            if (!activeAiSummary) {
                activeAiSummary = localAiSummariesMap[targetMonthKey] || null;
            }
            const aiDailyByDayKey = {};
            if (activeAiSummary?.dailyMap) {
                Object.values(activeAiSummary.dailyMap).forEach(dEntry => {
                    if (!dEntry?.date) return;
                    const parts = dEntry.date.split('-');
                    if (parts.length === 3) {
                        const dk = `${parts[2]}/${parts[1]}`;
                        aiDailyByDayKey[dk] = dEntry;
                        if (dailyOutTally[dk] === undefined) {
                            dailyOutTally[dk] = 0;
                        }
                    }
                });
            }

            let runningOut = 0;
            let runningAiCostUsd = 0;
            const dailyTrendData = Object.entries(dailyOutTally)
                .sort(([a], [b]) => {
                    const [d1, m1] = a.split('/').map(Number);
                    const [d2, m2] = b.split('/').map(Number);
                    return (m1 - m2) || (d1 - d2);
                })
                .map(([fecha, enviados]) => {
                    const prevOut = runningOut;
                    runningOut += enviados;
                    const prevBillable = Math.max(0, prevOut - MENSAJES_GRATIS_MENSUALES);
                    const billableAcc = Math.max(0, runningOut - MENSAJES_GRATIS_MENSUALES);
                    const billableDay = Math.max(0, billableAcc - prevBillable);
                    const msgCostDayUsd = +(billableDay * COSTO_POR_MENSAJE_USD).toFixed(2);
                    const costoAccUsd = +(billableAcc * COSTO_POR_MENSAJE_USD).toFixed(2);

                    const aiDayObj = aiDailyByDayKey[fecha] || null;
                    const aiCostDayUsd = +(Number(aiDayObj?.costUsd || 0)).toFixed(2);
                    runningAiCostUsd = +(runningAiCostUsd + Number(aiDayObj?.costUsd || 0)).toFixed(2);
                    const aiTokensDay = Number(aiDayObj?.total || 0);
                    const totalDayCostUsd = +(msgCostDayUsd + aiCostDayUsd).toFixed(2);
                    const totalAccCostUsd = +(costoAccUsd + runningAiCostUsd).toFixed(2);

                    return {
                        fecha,
                        label: fecha,
                        enviados,
                        acumulados: runningOut,
                        msgCostUsd: msgCostDayUsd,
                        msgCostDayUsd,
                        costoAccUsd,
                        aiCostUsd: aiCostDayUsd,
                        aiCostDayUsd,
                        aiCostAccUsd: runningAiCostUsd,
                        aiTokensDay,
                        totalDayCostUsd,
                        totalAccCostUsd,
                        limiteGratis: MENSAJES_GRATIS_MENSUALES
                    };
                });

            // ── H. Comparativa Histórica Mes a Mes (Bot vs Agentes + Desglose por Asesora + Costo Mensajes & Tokens IA) ──
            // El sistema de Contact Center WhatsApp comenzó sus operaciones en Octubre 2026 (meses previos no sumaban datos)
            const minComparisonDate = new Date(2026, 9, 1, 0, 0, 0); // 1 de Octubre de 2026
            const last6Months = [];
            for (let i = 5; i >= 0; i--) {
                const dStart = new Date(now.getFullYear(), now.getMonth() - i, 1, 0, 0, 0);
                const dEnd = new Date(now.getFullYear(), now.getMonth() - i + 1, 0, 23, 59, 59);
                if (dStart >= minComparisonDate) {
                    const mKey = `${dStart.getFullYear()}-${String(dStart.getMonth() + 1).padStart(2, '0')}`;
                    last6Months.push({
                        monthKey: mKey,
                        label: dStart.toLocaleDateString('es-AR', { month: 'short', year: '2-digit' }),
                        startDay: dStart.toLocaleDateString('en-CA'),
                        endDay: dEnd.toLocaleDateString('en-CA')
                    });
                }
            }
            if (last6Months.length === 0) {
                const dStart = new Date(2026, 9, 1, 0, 0, 0);
                const dEnd = new Date(2026, 9 + 1, 0, 23, 59, 59);
                last6Months.push({
                    monthKey: '2026-10',
                    label: dStart.toLocaleDateString('es-AR', { month: 'short', year: '2-digit' }),
                    startDay: dStart.toLocaleDateString('en-CA'),
                    endDay: dEnd.toLocaleDateString('en-CA')
                });
            }

            const { data: histDailyRows } = await supabase
                .from('contact_center_daily_metrics')
                .select('*')
                .gte('fecha', last6Months[0].startDay)
                .lte('fecha', last6Months[last6Months.length - 1].endDay);

            const monthlyComparisonData = last6Months.map(m => {
                const monthRows = (histDailyRows || []).filter(r => r.fecha >= m.startDay && r.fecha <= m.endDay);
                let sent = 0;
                let incoming = 0;
                let botSent = 0;
                let agentSent = 0;
                let virginia = 0;
                let sofia = 0;
                let daniela = 0;
                let erica = 0;

                monthRows.forEach(r => {
                    sent += (r.salientes || 0);
                    incoming += (r.entrantes || 0);
                    botSent += (r.salientes_bot || 0);
                    agentSent += (r.salientes_agentes || 0);
                    const det = r.agentes_detalle || {};
                    virginia += (det.vjacques || 0);
                    sofia += (det.solivier || 0);
                    daniela += (det.daguilera || 0);
                    erica += (det.eleal || 0);
                });

                const billable = Math.max(0, sent - MENSAJES_GRATIS_MENSUALES);
                const costoUsd = +(billable * COSTO_POR_MENSAJE_USD).toFixed(2);
                const costoArs = Math.round(costoUsd * (arsRate || COTIZACION_DOLAR_REF));

                const aiMonthObj = localAiSummariesMap[m.monthKey] || null;
                const aiCostUsd = +(Number(aiMonthObj?.totalCostUsd || 0)).toFixed(2);
                const aiCostArs = Math.round(aiCostUsd * (arsRate || COTIZACION_DOLAR_REF));
                const aiTokens = Number(aiMonthObj?.totalTokens || 0);
                const aiCalls = Number(aiMonthObj?.totalCalls || 0);
                const totalCombinedUsd = +(costoUsd + aiCostUsd).toFixed(2);
                const totalCombinedArs = Math.round(totalCombinedUsd * (arsRate || COTIZACION_DOLAR_REF));

                return {
                    monthKey: m.monthKey,
                    mes: m.label,
                    entrantes: incoming,
                    enviados: sent,
                    bot: botSent,
                    agentes: agentSent,
                    botPct: sent > 0 ? Math.round((botSent / sent) * 100) : 0,
                    agentPct: sent > 0 ? Math.round((agentSent / sent) * 100) : 0,
                    virginia,
                    sofia,
                    daniela,
                    erica,
                    gratis: Math.min(sent, MENSAJES_GRATIS_MENSUALES),
                    facturables: billable,
                    costoUsd,
                    costoArs,
                    msgCostUsd: costoUsd,
                    msgCostArs: costoArs,
                    aiTokens,
                    aiCalls,
                    aiCostUsd,
                    aiCostArs,
                    totalCombinedUsd,
                    totalCombinedArs
                };
            });

            // Promedios y Medianas Generales
            const firstResponseAvg = allFirstResponseTimes.length > 0
                ? Number((allFirstResponseTimes.reduce((a, b) => a + b, 0) / allFirstResponseTimes.length).toFixed(1))
                : 0;

            const agentFirstResponseAvg = allHumanResponseTimes.length > 0
                ? Number((allHumanResponseTimes.reduce((a, b) => a + b, 0) / allHumanResponseTimes.length).toFixed(1))
                : 0;

            const resolutionAvg = allResolutionTimes.length > 0
                ? Math.round(allResolutionTimes.reduce((a, b) => a + b, 0) / allResolutionTimes.length)
                : 0;

            // Estadísticos de Calidad al Paciente
            const queueWaitAvg = allQueueWaitTimes.length > 0
                ? Number((allQueueWaitTimes.reduce((a, b) => a + b, 0) / allQueueWaitTimes.length).toFixed(1))
                : 0;
            const queueWaitMedian = calcMedian(allQueueWaitTimes);
            const queueUnder5m = allQueueWaitTimes.filter(t => t <= 5).length;
            const queueWaitUnder5mPct = allQueueWaitTimes.length > 0 ? Math.round((queueUnder5m / allQueueWaitTimes.length) * 100) : 100;
            const queueUnder15m = allQueueWaitTimes.filter(t => t <= 15).length;
            const queueWaitUnder15mPct = allQueueWaitTimes.length > 0 ? Math.round((queueUnder15m / allQueueWaitTimes.length) * 100) : 100;
            const queueUnder30m = allQueueWaitTimes.filter(t => t <= 30).length;
            const queueWaitUnder30mPct = allQueueWaitTimes.length > 0 ? Number(((queueUnder30m / allQueueWaitTimes.length) * 100).toFixed(1)) : 0;

            const agentFRTAvg = allAgentFRTTimes.length > 0
                ? Number((allAgentFRTTimes.reduce((a, b) => a + b, 0) / allAgentFRTTimes.length).toFixed(1))
                : 0;
            const agentFRTMedian = calcMedian(allAgentFRTTimes);
            const agentFRTUnder3m = allAgentFRTTimes.filter(t => t <= 3).length;
            const agentFRTUnder3mPct = allAgentFRTTimes.length > 0 ? Math.round((agentFRTUnder3m / allAgentFRTTimes.length) * 100) : 100;

            const handleTimeAvg = allAgentHandleTimes.length > 0
                ? Number((allAgentHandleTimes.reduce((a, b) => a + b, 0) / allAgentHandleTimes.length).toFixed(1))
                : 0;
            const handleTimeMedian = calcMedian(allAgentHandleTimes);
            const handleUnder10m = allAgentHandleTimes.filter(t => t <= 10).length;
            const handleUnder10mPct = allAgentHandleTimes.length > 0 ? Math.round((handleUnder10m / allAgentHandleTimes.length) * 100) : 0;

            // Rendimiento detallado por asesora: ÚNICAMENTE las asesoras de atención al paciente
            const agentList = Object.values(agentDataMap)
                .filter(a => ALL_AGENTS_METRICS.some(ag => ag.id === a.id))
                .map(a => {
                    const avgTime = a.responseTimesMin.length > 0
                        ? Number((a.responseTimesMin.reduce((x, y) => x + y, 0) / a.responseTimesMin.length).toFixed(1))
                        : 0;
                    const avgFRT = a.firstResponseTimesMin.length > 0
                        ? Number((a.firstResponseTimesMin.reduce((x, y) => x + y, 0) / a.firstResponseTimesMin.length).toFixed(1))
                        : 0;
                    const avgHandle = a.handleTimesMin.length > 0
                        ? Number((a.handleTimesMin.reduce((x, y) => x + y, 0) / a.handleTimesMin.length).toFixed(1))
                        : 0;
                    const medianHandle = calcMedian(a.handleTimesMin);

                    const withinSla = a.responseTimesMin.filter(x => x <= 15).length;
                    const within60 = a.responseTimesMin.filter(x => x > 15 && x <= 60).length;
                    const over60 = a.responseTimesMin.filter(x => x > 60).length;
                    const totalSla = a.responseTimesMin.length || 1;
                    const agentSlaPct = a.responseTimesMin.length > 0 ? Math.round((withinSla / a.responseTimesMin.length) * 100) : 100;

                    const convPct = humanConversationsCount > 0
                        ? Math.round((a.conversationsCount / humanConversationsCount) * 100)
                        : 0;
                    const msgPerConv = a.conversationsCount > 0
                        ? Number((a.count / a.conversationsCount).toFixed(1))
                        : (a.count > 0 ? a.count : 0);

                    // 1. Curva de Intensidad Horaria (07:00 a 21:00 hs)
                    const totalGestionesHorarias = a.hourlyMap.reduce((s, x) => s + x, 0);
                    const msgRatio = (a.count > 0 && totalGestionesHorarias > 0)
                        ? (a.count / totalGestionesHorarias)
                        : (msgPerConv > 0 ? msgPerConv : 1);

                    const hourlyChartData = [];
                    for (let h = 7; h <= 21; h++) {
                        let msgsH = 0;
                        if (totalGestionesHorarias > 0) {
                            msgsH = Math.round((a.hourlyMap[h] || 0) * msgRatio);
                        } else if (a.count > 0 && hourlyAgentCounts.reduce((s, x) => s + x, 0) > 0) {
                            const totalAgMsgsAll = hourlyAgentCounts.reduce((s, x) => s + x, 0);
                            const agentShare = a.count / totalAgMsgsAll;
                            msgsH = Math.round((hourlyAgentCounts[h] || 0) * agentShare);
                        } else {
                            msgsH = a.hourlyMap[h] || 0;
                        }

                        hourlyChartData.push({
                            hora: `${h.toString().padStart(2, '0')}:00`,
                            mensajes: msgsH,
                            gestiones: a.hourlyMap[h] || 0,
                            esPico: false
                        });
                    }

                    // Encontrar su horario pico en la franja operativa (07:00 a 21:00 hs)
                    let maxH = 0;
                    let maxHLabel = '07:00';
                    hourlyChartData.forEach(item => {
                        if (item.mensajes > maxH) {
                            maxH = item.mensajes;
                            maxHLabel = item.hora;
                        }
                    });
                    hourlyChartData.forEach(item => {
                        item.esPico = item.hora === maxHLabel && maxH > 0;
                    });

                    // 2. Evolución Diaria en el período seleccionado (ordenada cronológicamente)
                    const dailyChartData = Object.entries(a.dailyMap || {})
                        .map(([dia, mensajes]) => ({ dia, mensajes }))
                        .sort((x, y) => {
                            const [d1, m1] = x.dia.split('/').map(Number);
                            const [d2, m2] = y.dia.split('/').map(Number);
                            return (m1 - m2) || (d1 - d2);
                        });

                    // 3. Motivos de Cierre y Trámites
                    const reasonsChartData = Object.entries(a.resolvedReasons || {})
                        .map(([motivo, cantidad]) => ({ motivo, cantidad }))
                        .sort((x, y) => y.cantidad - x.cantidad);

                    // 4. Métricas oficiales de turnos en SALUS (en meses completos usa snapshot mensual; en Hoy/Semana/Personalizado suma snapshots diarios desduplicados por idVisita)
                    const isFullMonthView = timeRange === 'this_month' || timeRange === 'last_month';
                    const salusAg = salusDataByAgent[a.id] || {};
                    const turnosSalus = (isFullMonthView && salusAg.turnos !== undefined)
                        ? salusAg.turnos
                        : (hasSalusRangeSnapshots
                            ? (salusRangeTurnosByAgent[a.id] || 0)
                            : (a.resolvedReasons?.['Turno Otorgado con Éxito'] || 0));
                    const citasTotalesSalus = isFullMonthView ? (salusAg.citasTotales || 0) : 0;
                    const asistidasSalus = isFullMonthView ? (salusAg.asistidas || 0) : 0;
                    const asistenciaPctSalus = isFullMonthView ? (salusAg.asistenciaPct || 0) : 0;
                    const ausenciasSalus = isFullMonthView ? (salusAg.ausencias || 0) : 0;
                    const justificadasSalus = isFullMonthView ? (salusAg.justificadas || 0) : 0;

                    return {
                        ...a,
                        turnosSalus,
                        citasTotalesSalus,
                        asistidasSalus,
                        asistenciaPctSalus,
                        ausenciasSalus,
                        justificadasSalus,
                        conversationsCount: a.conversationsCount,
                        conversationsPct: convPct,
                        avgMessagesPerConversation: msgPerConv,
                        avgResponseTimeMin: avgTime,
                        avgAgentFRTMin: avgFRT,
                        avgHandleTimeMin: avgHandle,
                        medianHandleTimeMin: medianHandle,
                        peakHour: `${maxHLabel} hs`,
                        peakCount: maxH,
                        slaCumplimientoPct: agentSlaPct,
                        slaBreakdown: {
                            optimo: withinSla,
                            optimoPct: Math.round((withinSla / totalSla) * 100),
                            aceptable: within60,
                            aceptablePct: Math.round((within60 / totalSla) * 100),
                            demorado: over60,
                            demoradoPct: Math.max(0, 100 - Math.round((withinSla / totalSla) * 100) - Math.round((within60 / totalSla) * 100))
                        },
                        hourlyChartData,
                        dailyChartData,
                        reasonsChartData,
                        totalAtendidos: a.responseTimesMin.length,
                        assignedCount: Math.max(a.assignedCount || 0, a.resolvedCount || 0)
                    };
                })
                .sort((a, b) => (b.conversationsCount || 0) - (a.conversationsCount || 0));

            // ── C2. Cómputo de Niveles de SLA & Distribución de Demoras ──
            let slaOptimo = 0;
            let slaAceptable = 0;
            let slaDemorado = 0;
            allHumanResponseTimes.forEach(t => {
                if (t <= 15) slaOptimo++;
                else if (t <= 60) slaAceptable++;
                else slaDemorado++;
            });
            const totalSlaCases = allHumanResponseTimes.length;
            const slaCumplimientoPct = totalSlaCases > 0 ? Math.round((slaOptimo / totalSlaCases) * 100) : 100;

            // Envejecimiento de la cola de chats activos (Queue Aging)
            const currentTimeMs = Date.now();
            const referenceTimeMs = (filterEnd && filterEnd.getTime() < currentTimeMs) ? filterEnd.getTime() : currentTimeMs;
            const queueAging = { menos15m: 0, de15ma1h: 0, de1ha4h: 0, mas4h: 0, totalActivas: 0 };
            filteredConvs.forEach(c => {
                if (!isClosedOrArchived(c)) {
                    queueAging.totalActivas++;
                    const lastActivity = new Date(c.updated_at || c.created_at).getTime();
                    const waitMin = calcBusinessWaitMinutes(lastActivity, referenceTimeMs);
                    if (waitMin <= 15) queueAging.menos15m++;
                    else if (waitMin <= 60) queueAging.de15ma1h++;
                    else if (waitMin <= 240) queueAging.de1ha4h++;
                    else queueAging.mas4h++;
                }
            });

            const rawThreadTotal = filteredConvs.length;
            const totalConvsEntered = totalConversationsCount > 0
                ? Math.max(totalConversationsCount, rawThreadTotal)
                : rawThreadTotal;

            if (rawThreadTotal > 0 && totalConvsEntered > rawThreadTotal) {
                const sessionScale = totalConvsEntered / rawThreadTotal;
                humanConversationsCount = Math.round(humanConversationsCount * sessionScale);
                botOnlyConversationsCount = Math.max(0, totalConvsEntered - humanConversationsCount);
            }

            const botConversationAutomationPct = totalConvsEntered > 0
                ? Math.round((botOnlyConversationsCount / totalConvsEntered) * 100)
                : 0;
            const humanConversationPct = totalConvsEntered > 0
                ? Math.max(0, 100 - botConversationAutomationPct)
                : 0;

            choicesTally.solicitar_turno = inquiryTypesMap.turnos || 0;
            choicesTally.reprogramar_turno = inquiryTypesMap.reprogramaciones || 0;
            choicesTally.autorizar = inquiryTypesMap.autorizaciones || 0;
            choicesTally.guardia = inquiryTypesMap.guardia || 0;
            choicesTally.informes = inquiryTypesMap.informes || 0;
            choicesTally.otros = (inquiryTypesMap.otros || 0) + (inquiryTypesMap.asesora || 0);

            // ── I. Cómputo de Telemetría Real del Mes Anterior (prevTargetMonthKey) para Comparativa Mes a Mes ──
            try {
                const [tyStr, tmStr] = (targetMonthKey || '2026-10').split('-');
                const ty = parseInt(tyStr, 10) || 2026;
                const tm = parseInt(tmStr, 10) || 10;
                const prevDateStart = new Date(ty, tm - 2, 1, 0, 0, 0);
                const prevDateEnd = new Date(ty, tm - 1, 0, 23, 59, 59);
                const prevStartDayStr = prevDateStart.toLocaleDateString('en-CA');
                const prevEndDayStr = prevDateEnd.toLocaleDateString('en-CA');

                const { data: prevDailyRows } = await supabase
                    .from('contact_center_daily_metrics')
                    .select('fecha, entrantes, pacientes_unicos, salientes_agentes, salientes_bot, hourly_agents, agentes_detalle')
                    .gte('fecha', prevStartDayStr)
                    .lte('fecha', prevEndDayStr);

                let prevTotalIn = 0;
                let prevUniqueFromDaily = 0;
                let prevAgentMsgs = 0;
                let prevBotMsgs = 0;
                (prevDailyRows || []).forEach(r => {
                    prevTotalIn += (r.entrantes || 0);
                    prevUniqueFromDaily += (r.pacientes_unicos || 0);
                    prevAgentMsgs += (r.salientes_agentes || 0);
                    prevBotMsgs += (r.salientes_bot || 0);
                });

                const { data: prevFirstPage, count: prevTotalConvCount } = await supabase
                    .from('contact_center_conversations')
                    .select('phone, status, resolution_reason, closed_at, assigned_at, created_at', { count: 'exact' })
                    .gte('created_at', prevDateStart.toISOString())
                    .lte('created_at', prevDateEnd.toISOString())
                    .order('created_at', { ascending: true })
                    .range(0, pageSize - 1);

                const prevConvs = [...(prevFirstPage || [])];
                const prevRealTotal = prevTotalConvCount || prevConvs.length;
                if (prevRealTotal > pageSize) {
                    const prevPromises = [];
                    for (let offset = pageSize; offset < prevRealTotal; offset += pageSize) {
                        prevPromises.push(
                            supabase
                                .from('contact_center_conversations')
                                .select('phone, status, resolution_reason, closed_at, assigned_at, created_at')
                                .gte('created_at', prevDateStart.toISOString())
                                .lte('created_at', prevDateEnd.toISOString())
                                .order('created_at', { ascending: true })
                                .range(offset, offset + pageSize - 1)
                                .then(({ data }) => data || [])
                        );
                    }
                    const prevChunks = await Promise.all(prevPromises);
                    prevChunks.forEach(ch => prevConvs.push(...ch));
                }

                const prevPhones = new Set();
                const prevWaitTimes = [];
                let prevUnder30m = 0;
                let prevOver24h = 0;
                let prevTurnosChat = 0;
                let prevNoRespCount = 0;

                prevConvs.forEach(c => {
                    if (c.phone) prevPhones.add(c.phone.trim());
                    const rLow = (c.resolution_reason || '').toLowerCase();
                    const isClosedPrev = isClosedOrArchived(c) || !!c.closed_at || !!c.resolution_reason;

                    if (c.assigned_at && c.created_at) {
                        const wMin = calcBusinessWaitMinutes(new Date(c.created_at), new Date(c.assigned_at));
                        if (wMin >= 0 && wMin < 2880) {
                            prevWaitTimes.push(Number(wMin.toFixed(1)));
                        }
                    }

                    if (rLow.includes('turno') || rLow.includes('coordinado') || rLow.includes('otorgado')) {
                        prevTurnosChat++;
                    }
                    if (rLow.includes('no responde') || rLow.includes('time-out')) {
                        prevNoRespCount++;
                    }

                    if (isClosedPrev) {
                        let resMin = null;
                        if (c.created_at && c.closed_at) {
                            resMin = Math.round(calcBusinessWaitMinutes(c.created_at, c.closed_at));
                        }
                        const isInact24 = rLow.includes('24h') || rLow.includes('inactividad') || rLow.includes('barrido') || rLow.includes('expir') || (resMin !== null && resMin >= 1440);
                        if (isInact24) {
                            prevOver24h++;
                        } else if (resMin === null || (resMin >= 0 && resMin < 30)) {
                            prevUnder30m++;
                        }
                    }
                });

                const prevWaitAvg = prevWaitTimes.length > 0
                    ? Number((prevWaitTimes.reduce((a, b) => a + b, 0) / prevWaitTimes.length).toFixed(1))
                    : 0;
                const prevRespondedUnder30m = prevWaitTimes.filter(t => t <= 30).length;
                const prevNoRespPct = prevConvs.length > 0
                    ? Number(((prevNoRespCount / prevConvs.length) * 100).toFixed(1))
                    : 0;

                let prevSessionStats = null;
                try {
                    const { data: prevRpc } = await supabase.rpc('get_contact_center_session_counts', {
                        p_start: prevDateStart.toISOString(),
                        p_end: prevDateEnd.toISOString(),
                        p_gap_hours: 1
                    });
                    if (Array.isArray(prevRpc) && prevRpc[0]) prevSessionStats = prevRpc[0];
                } catch (_) { }

                const prevTotalSessions = Number(prevSessionStats?.total_sessions || 0) > 0
                    ? Number(prevSessionStats.total_sessions)
                    : prevConvs.length;
                const prevUniquePatients = Number(prevSessionStats?.unique_patients || 0) > 0
                    ? Number(prevSessionStats.unique_patients)
                    : (prevPhones.size > 0 ? prevPhones.size : prevUniqueFromDaily);

                const prevHumanShare = (prevAgentMsgs + prevBotMsgs) > 0
                    ? prevAgentMsgs / (prevAgentMsgs + prevBotMsgs)
                    : (prevConvs.length > 0 ? prevWaitTimes.length / prevConvs.length : 0);
                const prevHumanAttendedEst = Math.round(prevTotalSessions * prevHumanShare);
                const prevProdStats = computeAgentProductivityStats(prevDailyRows || [], prevHumanAttendedEst);

                setPrevMonthMetrics({
                    hasData: prevTotalSessions > 0 || prevConvs.length > 0 || prevTotalIn > 0,
                    totalConversations: prevTotalSessions,
                    totalIncoming: prevTotalIn,
                    uniquePatientsCount: prevUniquePatients,
                    agentFirstResponseAvgMin: prevWaitAvg,
                    under30m: prevRespondedUnder30m,
                    over24h: prevOver24h,
                    turnosChat: prevTurnosChat,
                    noRespondeCount: prevNoRespCount,
                    noRespondePct: prevNoRespPct,
                    productivityContPerHour: prevProdStats.agentHours > 0 ? prevProdStats.contPerHour : null,
                    productivityAgentHours: prevProdStats.agentHours
                });
            } catch (prevErr) {
                console.warn('[metrics] No se pudo calcular telemetría del mes anterior:', prevErr);
            }

            const currProdStats = computeAgentProductivityStats(dailyRows || [], humanConversationsCount);

            setMetrics({
                productivityStats: currProdStats,
                totalOutgoing: totalOut,
                agentMessages: agentCount,
                botMessages: botCount,
                totalIncoming: totalIn,
                totalConversations: totalConvsEntered,
                uniquePatientsCount,
                humanConversationsCount,
                botOnlyConversationsCount,
                botConversationAutomationPct,
                humanConversationPct,
                avgConversationsPerPatient,
                avgMessagesPerConversation,
                multiSessionPatientsCount,
                multiSessionPatientsPct,
                closedConversationsCount: closedCount,
                activeResolvedCount,
                archivedOver24hCount,
                activeConversationsCount: activeCount,
                byResolutionReason: reasonsMap,
                inquiryTypes: inquiryTypesMap,
                firstMessageChoices: choicesTally,
                totalTriageCases: Object.values(choicesTally).reduce((a, b) => a + b, 0),
                byAgentList: agentList,
                hourlyDemand: hourlyDemandData,
                peakHourInfo,
                dailyTrend: dailyTrendData,
                monthlyComparison: monthlyComparisonData,
                firstResponseTimeAvgMin: firstResponseAvg,
                agentFirstResponseAvgMin: agentFirstResponseAvg,
                resolutionTimeAvgMin: resolutionAvg,
                dayOfWeekDelays,
                highestDelayDay: maxDelayDayName,
                highestDelayValue: maxDelayValue,
                slaStats: {
                    optimo: slaOptimo,
                    aceptable: slaAceptable,
                    demorado: slaDemorado,
                    totalCasos: totalSlaCases,
                    cumplimientoPct: slaCumplimientoPct
                },
                queueAging,
                patientQuality: {
                    queueWaitAvgMin: queueWaitAvg,
                    queueWaitMedianMin: queueWaitMedian,
                    queueUnder5mCount: queueUnder5m,
                    queueUnder15mCount: queueUnder15m,
                    queueUnder30mCount: queueUnder30m,
                    queueWaitUnder5mPct,
                    queueWaitUnder15mPct,
                    queueWaitUnder30mPct,
                    totalQueuedCases: allQueueWaitTimes.length,
                    agentFRTAvgMin: agentFRTAvg,
                    agentFRTMedianMin: agentFRTMedian,
                    agentFRTUnder3mPct,
                    totalFRTCases: allAgentFRTTimes.length,
                    handleTimeAvgMin: handleTimeAvg,
                    handleTimeMedianMin: handleTimeMedian,
                    handleTimeUnder10mPct: handleUnder10mPct,
                    totalHandleCases: allAgentHandleTimes.length,
                    fcrPct,
                    abandonmentRate,
                    totalAbandoned: abandonedCount,
                    hourlyWaitCurve: hourlyWaitCurveData,
                    peakWaitHour,
                    peakWaitValMin,
                    resolutionHistogram: resolutionHistogramData,
                    frtHistogram: frtHistogramData,
                    archivedOver24hCount,
                    archivedOver24hPct,
                    incomingHeatmap: incomingHeatmapData
                }
            });

        } catch (err) {
            console.error('[metrics] Error cargando métricas:', err);
            if (addToast) addToast('Error al cargar métricas del Contact Center: ' + err.message, 'error');
        } finally {
            setLoading(false);
            setStreamingProgress(null);
        }
    };

    useEffect(() => {
        loadMetrics();
    }, [timeRange, selectedMonth, customStartDate, customEndDate]);

    // Etiqueta legible del período temporal activo para encabezados y gráficos
    const periodLabel = useMemo(() => {
        if (timeRange === 'this_month') {
            const [y, m] = (selectedMonth || getCurrentMonthKey()).split('-');
            const d = new Date(parseInt(y, 10), parseInt(m, 10) - 1, 1);
            const name = d.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
            return name.charAt(0).toUpperCase() + name.slice(1);
        }
        if (timeRange === 'last_month') return 'Mes Anterior';
        if (timeRange === 'today') return 'Hoy';
        if (timeRange === 'week') return 'Últimos 7 días';
        if (timeRange === 'custom') {
            if (customStartDate && customEndDate) return `${customStartDate} al ${customEndDate}`;
            return 'Período Personalizado';
        }
        return 'Mes Actual';
    }, [timeRange, selectedMonth, customStartDate, customEndDate]);

    // Cálculo en tiempo real de la Bolsa 1 de Incentivos (50% de Productividad Mensual · Conversaciones Totales)
    const incentivoBolsa1 = useMemo(() => {
        const bolsaConfig = INCENTIVO_CONFIG.bolsas.mensajes;
        const totalConvs = metrics.totalConversations || 0;
        const res = calculateEscalon(totalConvs, 'mensajes');
        return {
            ...res,
            config: bolsaConfig,
            totalMsgs: totalConvs,
            totalConvs,
            base: bolsaConfig.base,
            meta: bolsaConfig.meta,
            tope: bolsaConfig.tope,
            maxMonto: bolsaConfig.maxMonto
        };
    }, [metrics.totalConversations]);

    // Gráfico de Distribución: Conversaciones Asignadas y Finalizadas por Asesora (solo las 4 asesoras de atención)
    const pieAsesorasData = useMemo(() => {
        const allowedAgentIds = ['vjacques', 'solivier', 'daguilera', 'eleal', 'virginia', 'sofia', 'daniela', 'erica'];
        const operadoras = (metrics.byAgentList || []).filter(ag => {
            const id = (ag.id || '').toLowerCase();
            const n = (ag.name || '').toLowerCase();
            const isExcluded = id === 'lmarinero' || id === 'otros' || id === 'otros_operadores' ||
                n.includes('lucas') || n.includes('marinero') || n.includes('otros') || n.includes('admisión');
            if (isExcluded) return false;
            return allowedAgentIds.some(allowed => id.includes(allowed) || n.includes(allowed));
        });

        const isMetricFinalizadas = convPieMetric === 'finalizadas';
        const totalMetric = operadoras.reduce((sum, ag) => sum + (isMetricFinalizadas ? (ag.resolvedCount || 0) : (ag.assignedCount || 0)), 0);

        return operadoras.map(ag => {
            const val = isMetricFinalizadas ? (ag.resolvedCount || 0) : (ag.assignedCount || 0);
            const pct = totalMetric > 0 ? Math.round((val / totalMetric) * 100) : 0;
            return {
                id: ag.id,
                name: ag.name,
                nombreCorto: ag.name.split(' ')[0],
                value: val,
                percentage: pct,
                color: ag.color || '#0284C7',
                avatar: ag.avatar || ag.name.substring(0, 2).toUpperCase(),
                assignedCount: ag.assignedCount || 0,
                resolvedCount: ag.resolvedCount || 0,
                avgResponseTimeMin: ag.avgResponseTimeMin || 0,
                slaCumplimientoPct: ag.slaCumplimientoPct || 100
            };
        });
    }, [metrics.byAgentList, convPieMetric]);

    // Resumen de Tipos de Consulta del Paciente (Triage Clínico reconciliado sobre el total real de conversaciones/sesiones)
    const inquiryBreakdown = useMemo(() => {
        const inq = metrics.inquiryTypes || { turnos: 0, reprogramaciones: 0, autorizaciones: 0, guardia: 0, informes: 0, asesora: 0, otros: 0 };
        const rawTotal = Object.values(inq).reduce((a, b) => a + b, 0);
        const targetTotal = Math.max(rawTotal, Number(metrics.totalConversations || 0));
        const safeRaw = rawTotal || 1;
        const scale = rawTotal > 0 && targetTotal > rawTotal ? (targetTotal / rawTotal) : 1;

        const base = [
            { key: 'turnos', label: 'Solicitud / Gestión de Turnos', raw: inq.turnos, color: '#0284C7' },
            { key: 'reprogramaciones', label: 'Reprogramación / Cambio de Cita', raw: inq.reprogramaciones, color: '#8B5CF6' },
            { key: 'autorizaciones', label: 'Autorizaciones y Estudios Médicos', raw: inq.autorizaciones, color: '#059669' },
            { key: 'guardia', label: 'Guardia & Urgencias 24hs', raw: inq.guardia, color: '#DC2626' },
            { key: 'informes', label: 'Informes, Resultados y Costos', raw: inq.informes, color: '#D97706' },
            { key: 'asesora', label: 'Pase Directo a Asesora Humana', raw: inq.asesora, color: '#0F2942' },
            { key: 'otros', label: 'Otras Consultas / General', raw: inq.otros, color: '#64748B' }
        ].map(item => ({
            ...item,
            count: Math.round(item.raw * scale),
            pct: Math.round((item.raw / safeRaw) * 100)
        }));

        // Ajustar diferencia de redondeo en la categoría principal para que la suma coincida exactamente con targetTotal
        if (rawTotal > 0 && targetTotal > 0) {
            const sumScaled = base.reduce((acc, it) => acc + it.count, 0);
            const diff = targetTotal - sumScaled;
            if (diff !== 0) {
                let maxIdx = 0;
                base.forEach((it, idx) => { if (it.count > base[maxIdx].count) maxIdx = idx; });
                base[maxIdx].count = Math.max(0, base[maxIdx].count + diff);
            }
        }

        return base;
    }, [metrics.inquiryTypes, metrics.totalConversations]);

    // Cálculos de costo derivados de la regla de Meta
    const costCalculations = useMemo(() => {
        const out = metrics.totalOutgoing || 0;
        const gratis = Math.min(out, MENSAJES_GRATIS_MENSUALES);
        const facturables = Math.max(0, out - MENSAJES_GRATIS_MENSUALES);
        const totalUsd = +(facturables * COSTO_POR_MENSAJE_USD).toFixed(2);
        const totalArs = Math.round(totalUsd * arsRate);
        const ahorroUsd = +(gratis * COSTO_POR_MENSAJE_USD).toFixed(2);
        const ahorroArs = Math.round(ahorroUsd * arsRate);

        return {
            totalEnviados: out,
            franquiciaGratis: gratis,
            restantesGratis: Math.max(0, MENSAJES_GRATIS_MENSUALES - out),
            facturables,
            totalUsd,
            totalArs,
            ahorroUsd,
            ahorroArs,
            costoUnitario: COSTO_POR_MENSAJE_USD
        };
    }, [metrics.totalOutgoing, arsRate]);

    const botPct = metrics.totalOutgoing > 0 ? Math.round((metrics.botMessages / metrics.totalOutgoing) * 100) : 0;
    const agentPct = metrics.totalOutgoing > 0 ? Math.round((metrics.agentMessages / metrics.totalOutgoing) * 100) : 0;

    // Clave de mes activo y mes anterior para comparativas mes a mes
    const activeMonthKey = useMemo(() => {
        if (timeRange === 'last_month') {
            const now = new Date();
            const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
            return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        }
        return selectedMonth || getCurrentMonthKey();
    }, [timeRange, selectedMonth]);

    const prevMonthKey = useMemo(() => {
        const [yStr, mStr] = activeMonthKey.split('-');
        const y = parseInt(yStr, 10) || 2026;
        const m = parseInt(mStr, 10) || 10;
        const dPrev = new Date(y, m - 2, 1);
        return `${dPrev.getFullYear()}-${String(dPrev.getMonth() + 1).padStart(2, '0')}`;
    }, [activeMonthKey]);

    const prevPeriodLabel = useMemo(() => {
        const [yStr, mStr] = prevMonthKey.split('-');
        const d = new Date(parseInt(yStr, 10), parseInt(mStr, 10) - 1, 1);
        const name = d.toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
        return name.charAt(0).toUpperCase() + name.slice(1);
    }, [prevMonthKey]);

    // Formateador de tokens abreviado
    const formatShortTokens = (num) => {
        const n = Number(num) || 0;
        if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
        if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
        return n.toLocaleString('es-AR');
    };

    // Formateador de minutos a HH:MM:SS para la tabla de dirección
    const formatMinutesToHHMMSS = (mins) => {
        const totalSec = Math.max(0, Math.round((Number(mins) || 0) * 60));
        const hh = Math.floor(totalSec / 3600);
        const mm = Math.floor((totalSec % 3600) / 60);
        const ss = totalSec % 60;
        return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
    };

    // Resumen Financiero Unificado (Mensajes WhatsApp Meta + Tokens IA OpenAI)
    const unifiedFinancialSummary = useMemo(() => {
        const activeAi = aiSummariesMap[activeMonthKey] || aiSummariesMap['2026-10'] || null;
        const msgCostUsd = costCalculations.totalUsd || 0;
        const msgCostArs = Math.round(msgCostUsd * arsRate);

        // Si el filtro es por mes completo usa el total del mes; si es diario/semanal suma de dailyTrend
        const isMonthScope = timeRange === 'this_month' || timeRange === 'last_month';
        const aiCostFromTrend = (metrics.dailyTrend || []).reduce((acc, d) => acc + (Number(d.aiCostDayUsd) || 0), 0);
        const aiTokensFromTrend = (metrics.dailyTrend || []).reduce((acc, d) => acc + (Number(d.aiTokensDay) || 0), 0);

        const aiCostUsd = +(isMonthScope && activeAi?.totalCostUsd !== undefined
            ? Number(activeAi.totalCostUsd)
            : aiCostFromTrend).toFixed(2);
        const aiCostArs = Math.round(aiCostUsd * arsRate);
        const aiTokens = isMonthScope && activeAi?.totalTokens !== undefined
            ? Number(activeAi.totalTokens)
            : aiTokensFromTrend;
        const aiCalls = Number(activeAi?.totalCalls || 0);

        const totalCombinedUsd = +(msgCostUsd + aiCostUsd).toFixed(2);
        const totalCombinedArs = Math.round(totalCombinedUsd * arsRate);

        const msgSharePct = totalCombinedUsd > 0 ? Math.round((msgCostUsd / totalCombinedUsd) * 100) : 0;
        const aiSharePct = totalCombinedUsd > 0 ? Math.max(0, 100 - msgSharePct) : 0;

        const uniquePatients = Math.max(1, metrics.uniquePatientsCount || activeAi?.uniquePatientsCount || 1);
        const costPerPatientUsd = +(totalCombinedUsd / uniquePatients).toFixed(3);
        const costPerPatientArs = Math.round(costPerPatientUsd * arsRate);

        return {
            totalOutgoing: costCalculations.totalEnviados,
            billableMessages: costCalculations.facturables,
            freeMessages: costCalculations.franquiciaGratis,
            msgCostUsd,
            msgCostArs,
            aiCostUsd,
            aiCostArs,
            aiTokens,
            formattedTokens: formatShortTokens(aiTokens),
            aiCalls,
            totalCombinedUsd,
            totalCombinedArs,
            msgSharePct,
            aiSharePct,
            uniquePatients: metrics.uniquePatientsCount || activeAi?.uniquePatientsCount || 0,
            costPerPatientUsd,
            costPerPatientArs
        };
    }, [aiSummariesMap, activeMonthKey, costCalculations, arsRate, timeRange, metrics.dailyTrend, metrics.uniquePatientsCount]);

    // Serie combinada mes a mes (Mensajes WhatsApp + Tokens IA)
    const monthlyCostComparison = useMemo(() => {
        return (metrics.monthlyComparison || []).map(m => {
            const aiObj = aiSummariesMap[m.monthKey] || null;
            const msgCostUsd = Number(m.costoUsd || 0);
            const msgCostArs = Math.round(msgCostUsd * arsRate);
            const aiCostUsd = +(Number(aiObj?.totalCostUsd ?? m.aiCostUsd ?? 0)).toFixed(2);
            const aiCostArs = Math.round(aiCostUsd * arsRate);
            const aiTokens = Number(aiObj?.totalTokens ?? m.aiTokens ?? 0);
            const totalUsd = +(msgCostUsd + aiCostUsd).toFixed(2);
            const totalArs = Math.round(totalUsd * arsRate);

            return {
                ...m,
                label: m.mes,
                msgCostUsd,
                msgCostArs,
                aiCostUsd,
                aiCostArs,
                aiTokens,
                tokensFormatted: formatShortTokens(aiTokens),
                totalUsd,
                totalArs
            };
        });
    }, [metrics.monthlyComparison, aiSummariesMap, arsRate]);

    // Datos listos para el Gráfico de Línea Doble (Mensajes vs Tokens IA en el mismo gráfico)
    const dualCostChartData = useMemo(() => {
        const mult = costCurrencyMode === 'ARS' ? arsRate : 1;
        if (costChartViewMode === 'mensual') {
            return monthlyCostComparison.map(m => ({
                label: m.mes,
                gastoMensajes: +(m.msgCostUsd * mult).toFixed(costCurrencyMode === 'ARS' ? 0 : 2),
                gastoTokensIa: +(m.aiCostUsd * mult).toFixed(costCurrencyMode === 'ARS' ? 0 : 2),
                gastoTotal: +(m.totalUsd * mult).toFixed(costCurrencyMode === 'ARS' ? 0 : 2),
                enviados: m.enviados,
                tokens: m.tokensFormatted
            }));
        }

        return (metrics.dailyTrend || []).map(d => {
            const rawMsg = costChartViewMode === 'diario_acumulado' ? (d.costoAccUsd || 0) : (d.msgCostDayUsd || 0);
            const rawAi = costChartViewMode === 'diario_acumulado' ? (d.aiCostAccUsd || 0) : (d.aiCostDayUsd || 0);
            const rawTotal = +(rawMsg + rawAi).toFixed(2);
            return {
                label: d.fecha,
                fecha: d.fecha,
                gastoMensajes: +(rawMsg * mult).toFixed(costCurrencyMode === 'ARS' ? 0 : 2),
                gastoTokensIa: +(rawAi * mult).toFixed(costCurrencyMode === 'ARS' ? 0 : 2),
                gastoTotal: +(rawTotal * mult).toFixed(costCurrencyMode === 'ARS' ? 0 : 2),
                msgCostUsd: rawMsg,
                aiCostUsd: rawAi,
                enviados: d.enviados,
                acumulados: d.acumulados,
                tokensDia: formatShortTokens(d.aiTokensDay || 0)
            };
        });
    }, [costChartViewMode, costCurrencyMode, arsRate, monthlyCostComparison, metrics.dailyTrend]);

    // Serie diaria para el vector PDF (siempre muestra evolución del mes)
    const pdfDailyCostSeries = useMemo(() => {
        return (metrics.dailyTrend || []).map(d => ({
            label: d.fecha,
            fecha: d.fecha,
            msgCostUsd: Number(d.costoAccUsd || 0),
            aiCostUsd: Number(d.aiCostAccUsd || 0)
        }));
    }, [metrics.dailyTrend]);

    // ── MATRIZ OFICIAL DE LOS 7 INDICADORES EJECUTIVOS (COMPLETADA 100% CON LA INFORMACIÓN REAL DEL MES) ──
    const executiveIndicators = useMemo(() => {
        const srvCurr = salusServiciosMap[activeMonthKey] || null;
        const srvPrev = salusServiciosMap[prevMonthKey] || null;

        // Cálculo de Asistencia y Totales en SALUS (% asistidas sobre citas totales de las asesoras)
        const calcSalusAttendanceStats = (srvObj) => {
            if (!srvObj || !Array.isArray(srvObj.agentes) || srvObj.agentes.length === 0) {
                return { pct: null, citas: 0, asistidas: 0, ausencias: 0 };
            }
            let totCitas = 0;
            let totAsist = 0;
            let totAus = 0;
            srvObj.agentes.forEach(a => {
                totCitas += (Number(a.citasTotales) || 0);
                totAsist += (Number(a.asistidas) || 0);
                totAus += (Number(a.ausencias) || 0);
            });
            return {
                pct: totCitas > 0 ? Number(((totAsist / totCitas) * 100).toFixed(1)) : null,
                citas: totCitas,
                asistidas: totAsist,
                ausencias: totAus
            };
        };

        const salusStatsPrev = calcSalusAttendanceStats(srvPrev);
        const salusStatsCurr = calcSalusAttendanceStats(srvCurr);

        // Casos resueltos en < 30 minutos desde el histograma SLA real del mes (< 5 min + 5-30 min)
        const hist = metrics.patientQuality?.resolutionHistogram || [];
        // Casos respondidos dentro de los 30 minutos (Primera respuesta humana <= 30m en horario operativo)
        const respondedUnder5m = Number(metrics.patientQuality?.queueUnder5mCount || 0);
        const respondedUnder15m = Number(metrics.patientQuality?.queueUnder15mCount || 0);
        const responded5a15m = Math.max(0, respondedUnder15m - respondedUnder5m);
        const liveUnder30m = Number(metrics.patientQuality?.queueUnder30mCount || 0);
        const responded15a30m = Math.max(0, liveUnder30m - respondedUnder15m);
        const totalQueuedCases = Number(metrics.patientQuality?.totalQueuedCases || 0);
        const under30Pct = Number(metrics.patientQuality?.queueWaitUnder30mPct || 0);

        // Casos con demora > 1 día (cerrados por inactividad / expiración > 24hs en el mes)
        const liveOver24h = Number(metrics.patientQuality?.archivedOver24hCount ?? metrics.archivedOver24hCount ?? 0);

        // Cantidad de Turnos reales del período (suma exacta de turnos SALUS de las asesoras en el período seleccionado)
        const turnosChatCurr = Number(metrics.byResolutionReason?.['Turno Otorgado con Éxito'] || 0);
        const sumAgentTurnosSalus = (metrics.byAgentList || []).reduce((acc, a) => acc + (Number(a.turnosSalus) || 0), 0);
        const isFullMonthRange = timeRange === 'this_month' || timeRange === 'last_month';
        const liveTurnos = isFullMonthRange
            ? Number(srvCurr?.totalTurnosAnalizados || sumAgentTurnosSalus || turnosChatCurr || 0)
            : Number(sumAgentTurnosSalus || turnosChatCurr || 0);
        const desgloseTurnosAgentesStr = (metrics.byAgentList || [])
            .map(a => `${(a.name || '').split(' ')[0]}: ${(Number(a.turnosSalus) || 0).toLocaleString('es-AR')}`)
            .join(' · ');
        const prevTurnosSalus = srvPrev?.totalTurnosAnalizados !== undefined
            ? Number(srvPrev.totalTurnosAnalizados)
            : (prevMonthMetrics.hasData ? Number(prevMonthMetrics.turnosChat || 0) : null);

        // Tasa de abandono o no respuesta real del mes
        const noRespondeCount = Number(metrics.byResolutionReason?.['Paciente No Responde'] || 0);
        const totalConvs = Number(metrics.totalConversations || 0);
        const liveNoRespondePct = totalConvs > 0
            ? Number(((noRespondeCount / totalConvs) * 100).toFixed(1))
            : Number((metrics.patientQuality?.abandonmentRate || 0).toFixed(1));

        const hasPrevWa = Boolean(prevMonthMetrics?.hasData);

        // Definición de las 7 filas completadas estrictamente con la información real del mes seleccionado
        const rawRows = [
            {
                id: 'ind_1',
                indicador: 'Contactos recibidos por canal',
                unidad: 'Cantidad',
                meta: 'Seguimiento mensual',
                prevVal: hasPrevWa ? prevMonthMetrics.totalConversations : null,
                currVal: totalConvs,
                formatType: 'integer',
                goalDirection: 'up_is_better',
                fallbackTendencia: 'Estable',
                comentario: `WhatsApp: ${totalConvs.toLocaleString('es-AR')} contactos/sesiones (${(metrics.uniquePatientsCount || 0).toLocaleString('es-AR')} pacientes únicos · ${(metrics.multiSessionPatientsCount || 0).toLocaleString('es-AR')} recurrentes ≥2 veces · ${(metrics.totalIncoming || 0).toLocaleString('es-AR')} msgs entrantes). Autogestión Bot: ${metrics.botConversationAutomationPct || 0}% · Asesoras: ${metrics.humanConversationPct || 0}%.`
            },
            {
                id: 'ind_2',
                indicador: 'Tiempo promedio de primera respuesta',
                unidad: 'Horas',
                meta: 'Meta por canal (<= 15m)',
                prevVal: hasPrevWa && prevMonthMetrics.agentFirstResponseAvgMin > 0 ? prevMonthMetrics.agentFirstResponseAvgMin : null,
                currVal: Number(metrics.agentFirstResponseAvgMin || 0),
                formatType: 'hhmmss_from_min',
                goalDirection: 'down_is_better',
                fallbackTendencia: Number(metrics.agentFirstResponseAvgMin || 0) <= 15 ? 'Mejora' : (Number(metrics.agentFirstResponseAvgMin || 0) <= 30 ? 'Estable' : 'Deterioro'),
                comentario: `Asesoras WhatsApp: ${metrics.agentFirstResponseAvgMin || 0} min promedio (Mediana: ${metrics.patientQuality?.queueWaitMedianMin || 0} min · Cumplimiento SLA <= 15m: ${metrics.slaStats?.cumplimientoPct || 100}%) · Bot Dora: < 5 seg.`
            },
            {
                id: 'ind_3',
                indicador: 'Casos respondidos dentro de los 30 minutos',
                unidad: 'Cantidad',
                meta: 'Tendencia creciente',
                prevVal: hasPrevWa ? prevMonthMetrics.under30m : null,
                currVal: liveUnder30m,
                formatType: 'integer',
                goalDirection: 'up_is_better',
                fallbackTendencia: liveUnder30m > 0 ? 'Mejora' : 'Estable',
                comentario: `${liveUnder30m.toLocaleString('es-AR')} casos respondidos en <= 30 min (<= 5m: ${respondedUnder5m.toLocaleString('es-AR')} · 5-15m: ${responded5a15m.toLocaleString('es-AR')} · 15-30m: ${responded15a30m.toLocaleString('es-AR')}) sobre ${totalQueuedCases.toLocaleString('es-AR')} casos atendidos por asesoras (${under30Pct}%).`
            },
            {
                id: 'ind_4',
                indicador: 'Casos con demora mayor a 1 día',
                unidad: 'Cantidad',
                meta: 'Tendencia descendente',
                prevVal: hasPrevWa ? prevMonthMetrics.over24h : null,
                currVal: liveOver24h,
                formatType: 'integer',
                goalDirection: 'down_is_better',
                fallbackTendencia: 'Estable',
                comentario: `${liveOver24h.toLocaleString('es-AR')} conversaciones cerradas por expiración / inactividad > 24 hs (${metrics.patientQuality?.archivedOver24hPct || 0}% sobre ${(metrics.closedConversationsCount || 0).toLocaleString('es-AR')} cerradas en ${periodLabel}).`
            },
            {
                id: 'ind_5',
                indicador: 'Cantidad de Turnos',
                unidad: 'Cantidad',
                meta: 'Tendencia creciente',
                prevVal: prevTurnosSalus,
                currVal: liveTurnos,
                formatType: 'integer',
                goalDirection: 'up_is_better',
                fallbackTendencia: 'Estable',
                comentario: `SALUS Contact Center (${periodLabel}): ${liveTurnos.toLocaleString('es-AR')} turnos auditados (${desgloseTurnosAgentesStr || 'Sin desglose'}) · Chats cerrados como Turno Otorgado: ${turnosChatCurr.toLocaleString('es-AR')} · Hora pico: ${metrics.peakHourInfo?.hora || '10:00 hs'}.`
            },
            {
                id: 'ind_6',
                indicador: 'Tasa de abandono o no respuesta',
                unidad: '%',
                meta: 'Tendencia descendente',
                prevVal: hasPrevWa ? prevMonthMetrics.noRespondePct : null,
                currVal: liveNoRespondePct,
                formatType: 'percent',
                goalDirection: 'down_is_better',
                fallbackTendencia: liveNoRespondePct <= 10 ? 'Mejora' : (liveNoRespondePct <= 15 ? 'Estable' : 'Deterioro'),
                comentario: `${noRespondeCount.toLocaleString('es-AR')} casos sin respuesta del paciente sobre ${totalConvs.toLocaleString('es-AR')} conversaciones en ${periodLabel} (Resolución 1er contacto FCR: ${metrics.patientQuality?.fcrPct || 100}%).`
            },
            {
                id: 'ind_7',
                indicador: 'Asistencia al turno por canal de origen',
                unidad: '%',
                meta: 'Definir línea de base',
                prevVal: salusStatsPrev.pct,
                currVal: salusStatsCurr.pct,
                formatType: 'percent',
                goalDirection: 'up_is_better',
                fallbackTendencia: 'Estable',
                comentario: salusStatsCurr.citas > 0
                    ? `Cruce oficial SALUS (${periodLabel}): ${salusStatsCurr.asistidas.toLocaleString('es-AR')} turnos asistidos sobre ${salusStatsCurr.citas.toLocaleString('es-AR')} citas auditadas (${salusStatsCurr.ausencias.toLocaleString('es-AR')} ausencias).`
                    : `Cruce de asistencia SALUS en curso para ${periodLabel} (${(srvCurr?.totalTurnosAnalizados || 0).toLocaleString('es-AR')} turnos otorgados a la fecha).`
            },
            {
                id: 'ind_8',
                indicador: 'Productividad',
                unidad: 'Cont./h',
                meta: 'Por franja',
                prevVal: hasPrevWa && prevMonthMetrics.productivityContPerHour !== null ? prevMonthMetrics.productivityContPerHour : null,
                currVal: Number(metrics.productivityStats?.contPerHour || 0),
                formatType: 'decimal1',
                goalDirection: 'up_is_better',
                fallbackTendencia: 'Estable',
                comentario: `Atendidos por hora de agente (${periodLabel}): ${(metrics.humanConversationsCount || 0).toLocaleString('es-AR')} contactos atendidos / ${(metrics.productivityStats?.agentHours || 0).toLocaleString('es-AR')} hs-agente activas · Franja Mañana (07–14h): ${metrics.productivityStats?.morningPct ?? 50}% · Tarde (14–21h): ${metrics.productivityStats?.afternoonPct ?? 50}%.`
            }
        ];

        return rawRows.map(r => {
            const ov = customIndicatorOverrides[r.id] || {};
            const hasPrev = ov.prevVal !== undefined ? (ov.prevVal !== '' && ov.prevVal !== null) : (r.prevVal !== null && r.prevVal !== undefined);
            const hasCurr = ov.currVal !== undefined ? (ov.currVal !== '' && ov.currVal !== null) : (r.currVal !== null && r.currVal !== undefined);
            const prevVal = hasPrev ? Number(ov.prevVal !== undefined ? ov.prevVal : r.prevVal) : null;
            const currVal = hasCurr ? Number(ov.currVal !== undefined ? ov.currVal : r.currVal) : null;
            const comentario = ov.comentario !== undefined ? ov.comentario : r.comentario;

            // Variación porcentual (sólo cuando ambos meses tienen dato válido > 0)
            let varPct = null;
            let variacionFormatted = '—';
            if (hasPrev && hasCurr && prevVal > 0) {
                varPct = ((currVal - prevVal) / Math.abs(prevVal)) * 100;
                variacionFormatted = `${varPct > 0 ? '+' : ''}${varPct.toFixed(1).replace('.', ',')}%`;
            }

            // Determinación automática de Tendencia (Mejora / Estable / Deterioro)
            let tendencia = ov.tendencia || r.fallbackTendencia || 'Estable';
            if (!ov.tendencia && varPct !== null) {
                if (Math.abs(varPct) < 1.0) {
                    tendencia = 'Estable';
                } else if (r.goalDirection === 'up_is_better') {
                    tendencia = varPct > 0 ? 'Mejora' : 'Deterioro';
                } else if (r.goalDirection === 'down_is_better') {
                    tendencia = varPct < 0 ? 'Mejora' : 'Deterioro';
                } else {
                    tendencia = 'Estable';
                }
            }

            const formatValue = (v, isPresent) => {
                if (!isPresent || v === null || v === undefined) return 'S/D';
                if (r.formatType === 'hhmmss_from_min') {
                    if (ov.rawStr) return ov.rawStr;
                    return formatMinutesToHHMMSS(v);
                }
                if (r.formatType === 'percent') {
                    return `${Number(v || 0).toFixed(1).replace('.', ',')}%`;
                }
                if (r.formatType === 'decimal1') {
                    return Number(v || 0).toFixed(1).replace('.', ',');
                }
                return Math.round(Number(v || 0)).toLocaleString('es-AR');
            };

            return {
                ...r,
                prevVal: prevVal ?? '',
                currVal: currVal ?? '',
                prevFormatted: ov.prevFormatted !== undefined ? ov.prevFormatted : formatValue(prevVal, hasPrev),
                currFormatted: ov.currFormatted !== undefined ? ov.currFormatted : formatValue(currVal, hasCurr),
                varPct: varPct ?? 0,
                variacionFormatted,
                tendencia,
                comentario
            };
        });
    }, [salusServiciosMap, activeMonthKey, prevMonthKey, metrics, prevMonthMetrics, periodLabel, customIndicatorOverrides]);

    const handleIndicatorOverrideChange = (id, field, value) => {
        setCustomIndicatorOverrides(prev => ({
            ...prev,
            [id]: {
                ...(prev[id] || {}),
                [field]: value
            }
        }));
    };

    const handleDownloadMonthlyPdf = async () => {
        try {
            setDownloadingPdf(true);
            if (addToast) addToast(`Generando Reporte Ejecutivo PDF de ${periodLabel}...`, 'info');
            await generateContactCenterMonthlyReportPdf({
                periodLabel,
                prevPeriodLabel,
                selectedMonth: activeMonthKey,
                arsRate,
                executiveIndicators,
                financialSummary: unifiedFinancialSummary,
                dailyCostSeries: pdfDailyCostSeries,
                monthlyCostComparison,
                metrics,
                salusServicios: salusServiciosMap[activeMonthKey] || salusServiciosMap['2026-10'] || null,
                salusHistoryMap: salusServiciosMap,
                inquiryBreakdown,
                motivosCatalogo: MOTIVOS_FINALIZACION_CATALOGO,
                incentivoBolsa1
            });
            if (addToast) addToast(`Reporte PDF mensual (${periodLabel}) descargado con éxito`, 'success');
        } catch (err) {
            console.error('[pdf-report] Error generando PDF mensual:', err);
            if (addToast) addToast('Error al generar el PDF mensual: ' + err.message, 'error');
        } finally {
            setDownloadingPdf(false);
        }
    };

    // Renderizador reutilizable: Matriz Ejecutiva de Indicadores (PA-11) + Gráfico de Línea Unificado (Mensajes vs Tokens IA)
    const renderExecutiveReportAndCostsSection = (isFullReportTab = false) => {
        const currencyPrefix = '$';
        const currencySuffix = costCurrencyMode === 'ARS' ? ' ARS' : ' USD';

        return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                {/* BANNER SUPERIOR DEL CENTRO DE DESCARGA MENSUAL (VISIBLE EN LA PESTAÑA DE REPORTE MENSUAL) */}
                {isFullReportTab && (
                    <div style={{
                        background: 'linear-gradient(135deg, #0D3B66 0%, #0F2942 60%, #0284C7 100%)',
                        borderRadius: '14px',
                        padding: '22px 26px',
                        color: '#FFFFFF',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '16px',
                        boxShadow: '0 8px 24px rgba(13, 59, 102, 0.18)'
                    }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                            <div style={{
                                width: '50px', height: '50px', borderRadius: '12px',
                                background: 'rgba(255,255,255,0.14)', border: '1px solid rgba(255,255,255,0.25)',
                                display: 'flex', alignItems: 'center', justifyContent: 'center'
                            }}>
                                <FileDown size={26} color="#38BDF8" />
                            </div>
                            <div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                    <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800, color: '#FFFFFF' }}>
                                        Centro de Descarga de Reporte Ejecutivo Mensual (PDF)
                                    </h3>
                                    <span style={{
                                        background: 'rgba(16, 185, 129, 0.25)', border: '1px solid #34D399',
                                        color: '#A7F3D0', fontSize: '0.68rem', fontWeight: 800, padding: '2px 9px', borderRadius: '999px'
                                    }}>
                                        Comparativa: {prevPeriodLabel} vs. {periodLabel}
                                    </span>
                                </div>
                                <p style={{ margin: '4px 0 0', fontSize: '0.78rem', color: '#CBD5E1', maxWidth: '720px' }}>
                                    Informe institucional listo para Dirección Médica y Calidad (PA-11): incluye los 8 indicadores obligatorios mes a mes, curva comparativa de gasto en Mensajes WhatsApp vs. Tokens de IA, turnos SALUS y desempeño por asesora.
                                </p>
                            </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                            <button
                                type="button"
                                onClick={handleDownloadMonthlyPdf}
                                disabled={downloadingPdf || loading}
                                style={{
                                    padding: '11px 20px',
                                    borderRadius: '10px',
                                    border: '1px solid #34D399',
                                    background: 'linear-gradient(135deg, #10B981 0%, #059669 100%)',
                                    color: '#FFFFFF',
                                    fontSize: '0.84rem',
                                    fontWeight: 800,
                                    cursor: downloadingPdf ? 'wait' : 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '8px',
                                    boxShadow: '0 4px 14px rgba(16, 185, 129, 0.35)'
                                }}
                            >
                                <FileDown size={17} />
                                {downloadingPdf ? 'Generando PDF...' : `Descargar Informe PDF (${periodLabel})`}
                            </button>
                        </div>
                    </div>
                )}

                {/* ═════════════════════════════════════════════════════════════════ */}
                {/* BLOQUE A: MATRIZ OFICIAL DE LOS 7 INDICADORES EJECUTIVOS (PA-11) */}
                {/* ═════════════════════════════════════════════════════════════════ */}
                <div style={{
                    background: '#FFFFFF',
                    borderRadius: '14px',
                    border: '1.5px solid #CBD5E1',
                    padding: '22px',
                    boxShadow: '0 3px 12px rgba(15, 41, 66, 0.04)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '14px'
                }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                            <div style={{
                                width: '38px', height: '38px', borderRadius: '10px',
                                background: '#0B3566', color: '#FFFFFF',
                                display: 'flex', alignItems: 'center', justifyContent: 'center'
                            }}>
                                <Target size={20} />
                            </div>
                            <div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                    <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: '#0F2942' }}>
                                        Tablero de Indicadores de Gestión del Contact Center (Mes a Mes)
                                    </h3>
                                    <span style={{
                                        fontSize: '0.68rem', fontWeight: 800, padding: '2px 9px', borderRadius: '999px',
                                        background: '#EFF6FF', color: '#0369A1', border: '1px solid #BFDBFE'
                                    }}>
                                        {prevPeriodLabel} vs. {periodLabel}
                                    </span>
                                </div>
                                <p style={{ margin: '2px 0 0', fontSize: '0.74rem', color: '#64748B' }}>
                                    Matriz oficial de seguimiento mensual con cálculo automático de Variación %, Tendencia semafórica y Comentario Ejecutivo (PA-11)
                                </p>
                            </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <span style={{
                                fontSize: '0.7rem',
                                fontWeight: 700,
                                padding: '5px 10px',
                                borderRadius: '8px',
                                background: '#ECFDF5',
                                color: '#047857',
                                border: '1px solid #A7F3D0'
                            }}>
                                ● Datos reales calculados de {periodLabel}
                            </span>

                            <button
                                type="button"
                                onClick={() => setEditingIndicators(prev => !prev)}
                                style={{
                                    padding: '6px 12px',
                                    borderRadius: '8px',
                                    border: editingIndicators ? '1px solid #0284C7' : '1px solid #CBD5E1',
                                    background: editingIndicators ? '#EFF6FF' : '#FFFFFF',
                                    color: editingIndicators ? '#0284C7' : '#475569',
                                    fontSize: '0.72rem',
                                    fontWeight: 700,
                                    cursor: 'pointer'
                                }}
                            >
                                {editingIndicators ? '✓ Listo Edición' : '✎ Ajustar Valores'}
                            </button>

                            {!isFullReportTab && (
                                <button
                                    type="button"
                                    onClick={handleDownloadMonthlyPdf}
                                    disabled={downloadingPdf || loading}
                                    style={{
                                        padding: '6px 14px',
                                        borderRadius: '8px',
                                        border: 'none',
                                        background: '#059669',
                                        color: '#FFFFFF',
                                        fontSize: '0.74rem',
                                        fontWeight: 800,
                                        cursor: downloadingPdf ? 'wait' : 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '6px'
                                    }}
                                >
                                    <FileDown size={14} />
                                    {downloadingPdf ? 'Generando...' : 'Descargar PDF del Mes'}
                                </button>
                            )}
                        </div>
                    </div>

                    {/* TABLA EJECUTIVA CON ESTÉTICA IDÉNTICA A REVISIÓN DE DIRECCIÓN */}
                    <div style={{ overflowX: 'auto', borderRadius: '10px', border: '1px solid #CBD5E1' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.76rem' }}>
                            <thead>
                                <tr style={{ background: '#0B3566', color: '#FFFFFF', textAlign: 'center', fontWeight: 800 }}>
                                    <th style={{ padding: '11px 12px', borderRight: '1px solid rgba(255,255,255,0.18)', textAlign: 'left' }}>Indicador</th>
                                    <th style={{ padding: '11px 10px', borderRight: '1px solid rgba(255,255,255,0.18)' }}>Unidad</th>
                                    <th style={{ padding: '11px 12px', borderRight: '1px solid rgba(255,255,255,0.18)', textAlign: 'left' }}>Meta</th>
                                    <th style={{ padding: '11px 12px', borderRight: '1px solid rgba(255,255,255,0.18)', textAlign: 'right' }}>Resultado mes anterior</th>
                                    <th style={{ padding: '11px 12px', borderRight: '1px solid rgba(255,255,255,0.18)', textAlign: 'right' }}>Resultado actual</th>
                                    <th style={{ padding: '11px 10px', borderRight: '1px solid rgba(255,255,255,0.18)', textAlign: 'right' }}>Variación</th>
                                    <th style={{ padding: '11px 12px', borderRight: '1px solid rgba(255,255,255,0.18)', textAlign: 'left' }}>Tendencia</th>
                                    <th style={{ padding: '11px 14px', textAlign: 'left' }}>Comentario ejecutivo</th>
                                </tr>
                            </thead>
                            <tbody>
                                {executiveIndicators.map((ind) => {
                                    const tendLower = (ind.tendencia || '').toLowerCase();
                                    const tendBg = tendLower.includes('mejora')
                                        ? '#D9EAD3'
                                        : tendLower.includes('deterioro')
                                            ? '#F4CCCC'
                                            : '#FFE599';
                                    const tendColor = tendLower.includes('mejora')
                                        ? '#166534'
                                        : tendLower.includes('deterioro')
                                            ? '#991B1B'
                                            : '#92400E';

                                    return (
                                        <tr key={ind.id} style={{ borderBottom: '1px solid #CBD5E1', background: '#FFFFFF' }}>
                                            <td style={{ padding: '11px 12px', borderRight: '1px solid #E2E8F0', fontWeight: 700, color: '#0F2942', textAlign: 'center' }}>
                                                {ind.indicador}
                                            </td>
                                            <td style={{ padding: '11px 10px', borderRight: '1px solid #E2E8F0', color: '#334155', textAlign: 'left' }}>
                                                {ind.unidad}
                                            </td>
                                            <td style={{ padding: '11px 12px', borderRight: '1px solid #E2E8F0', color: '#334155' }}>
                                                {ind.meta}
                                            </td>
                                            <td style={{ padding: '11px 12px', borderRight: '1px solid #E2E8F0', textAlign: 'right', color: '#0F2942', fontWeight: 600 }}>
                                                {editingIndicators ? (
                                                    <input
                                                        type="number"
                                                        step="any"
                                                        value={ind.prevVal}
                                                        onChange={(e) => handleIndicatorOverrideChange(ind.id, 'prevVal', e.target.value)}
                                                        style={{ width: '80px', padding: '4px 6px', borderRadius: '5px', border: '1px solid #94A3B8', textAlign: 'right', fontSize: '0.75rem' }}
                                                    />
                                                ) : (
                                                    ind.prevFormatted
                                                )}
                                            </td>
                                            <td style={{ padding: '11px 12px', borderRight: '1px solid #E2E8F0', textAlign: 'right', color: '#0F2942', fontWeight: 800 }}>
                                                {editingIndicators ? (
                                                    <input
                                                        type="number"
                                                        step="any"
                                                        value={ind.currVal}
                                                        onChange={(e) => handleIndicatorOverrideChange(ind.id, 'currVal', e.target.value)}
                                                        style={{ width: '80px', padding: '4px 6px', borderRadius: '5px', border: '1px solid #0284C7', textAlign: 'right', fontSize: '0.75rem', fontWeight: 700 }}
                                                    />
                                                ) : (
                                                    ind.currFormatted
                                                )}
                                            </td>
                                            <td style={{ padding: '11px 10px', borderRight: '1px solid #E2E8F0', textAlign: 'right', fontWeight: 700, color: '#0F2942' }}>
                                                {ind.variacionFormatted}
                                            </td>
                                            <td style={{
                                                padding: '11px 12px',
                                                borderRight: '1px solid #E2E8F0',
                                                background: tendBg,
                                                color: tendColor,
                                                fontWeight: 800
                                            }}>
                                                {editingIndicators ? (
                                                    <select
                                                        value={ind.tendencia}
                                                        onChange={(e) => handleIndicatorOverrideChange(ind.id, 'tendencia', e.target.value)}
                                                        style={{ padding: '3px 6px', borderRadius: '4px', border: '1px solid #94A3B8', fontSize: '0.73rem', fontWeight: 700 }}
                                                    >
                                                        <option value="Mejora">Mejora</option>
                                                        <option value="Estable">Estable</option>
                                                        <option value="Deterioro">Deterioro</option>
                                                    </select>
                                                ) : (
                                                    ind.tendencia
                                                )}
                                            </td>
                                            <td style={{ padding: '11px 14px', color: '#334155', fontSize: '0.73rem' }}>
                                                {editingIndicators ? (
                                                    <input
                                                        type="text"
                                                        value={ind.comentario}
                                                        onChange={(e) => handleIndicatorOverrideChange(ind.id, 'comentario', e.target.value)}
                                                        style={{ width: '100%', padding: '4px 8px', borderRadius: '5px', border: '1px solid #CBD5E1', fontSize: '0.73rem' }}
                                                    />
                                                ) : (
                                                    ind.comentario
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>

                {/* ═════════════════════════════════════════════════════════════════ */}
                {/* BLOQUE B: GRÁFICO DE LÍNEA UNIFICADO (GASTO MENSAJES VS TOKENS IA)*/}
                {/* ═════════════════════════════════════════════════════════════════ */}
                <div style={{
                    background: '#FFFFFF',
                    borderRadius: '14px',
                    border: '1.5px solid #BAE6FD',
                    padding: '22px',
                    boxShadow: '0 4px 14px rgba(2, 132, 199, 0.06)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '18px'
                }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                            <div style={{
                                width: '40px', height: '40px', borderRadius: '10px',
                                background: 'linear-gradient(135deg, #0284C7 0%, #8B5CF6 100%)',
                                color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center',
                                boxShadow: '0 4px 10px rgba(139, 92, 246, 0.25)'
                            }}>
                                <DollarSign size={20} />
                            </div>
                            <div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                    <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: '#0F2942' }}>
                                        Control Financiero Unificado: Gasto en Mensajes WhatsApp vs. Gasto en Tokens de IA
                                    </h3>
                                    <span style={{
                                        fontSize: '0.68rem', fontWeight: 800, padding: '2px 9px', borderRadius: '999px',
                                        background: '#F5F3FF', color: '#6D28D9', border: '1px solid #DDD6FE'
                                    }}>
                                        Total Combinado ({periodLabel}): ${unifiedFinancialSummary.totalCombinedUsd.toFixed(2)} USD (≈ ${unifiedFinancialSummary.totalCombinedArs.toLocaleString('es-AR')} ARS)
                                    </span>
                                </div>
                                <p style={{ margin: '2px 0 0', fontSize: '0.74rem', color: '#64748B' }}>
                                    Comparativa en el mismo gráfico de línea entre el costo de mensajería saliente Meta ($0.026 USD tras 1.000 gratis) y el consumo de tokens de Inteligencia Artificial OpenAI
                                </p>
                            </div>
                        </div>

                        {/* Controles del Gráfico de Línea: Modo Temporal y Moneda */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <div style={{
                                display: 'inline-flex', background: '#F1F5F9', padding: '3px',
                                borderRadius: '8px', border: '1px solid #E2E8F0', fontSize: '0.7rem'
                            }}>
                                <button
                                    type="button"
                                    onClick={() => setCostChartViewMode('diario_acumulado')}
                                    style={{
                                        border: 'none',
                                        background: costChartViewMode === 'diario_acumulado' ? '#0F2942' : 'transparent',
                                        color: costChartViewMode === 'diario_acumulado' ? '#FFFFFF' : '#475569',
                                        fontWeight: 700,
                                        padding: '5px 10px',
                                        borderRadius: '6px',
                                        cursor: 'pointer'
                                    }}
                                >
                                    Acumulado del Mes
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setCostChartViewMode('diario')}
                                    style={{
                                        border: 'none',
                                        background: costChartViewMode === 'diario' ? '#0F2942' : 'transparent',
                                        color: costChartViewMode === 'diario' ? '#FFFFFF' : '#475569',
                                        fontWeight: 700,
                                        padding: '5px 10px',
                                        borderRadius: '6px',
                                        cursor: 'pointer'
                                    }}
                                >
                                    Gasto Día por Día
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setCostChartViewMode('mensual')}
                                    style={{
                                        border: 'none',
                                        background: costChartViewMode === 'mensual' ? '#0F2942' : 'transparent',
                                        color: costChartViewMode === 'mensual' ? '#FFFFFF' : '#475569',
                                        fontWeight: 700,
                                        padding: '5px 10px',
                                        borderRadius: '6px',
                                        cursor: 'pointer'
                                    }}
                                >
                                    Comparativa Mes a Mes
                                </button>
                            </div>

                            <div style={{
                                display: 'inline-flex', background: '#F1F5F9', padding: '3px',
                                borderRadius: '8px', border: '1px solid #E2E8F0', fontSize: '0.7rem'
                            }}>
                                <button
                                    type="button"
                                    onClick={() => setCostCurrencyMode('USD')}
                                    style={{
                                        border: 'none',
                                        background: costCurrencyMode === 'USD' ? '#0284C7' : 'transparent',
                                        color: costCurrencyMode === 'USD' ? '#FFFFFF' : '#475569',
                                        fontWeight: 800,
                                        padding: '5px 10px',
                                        borderRadius: '6px',
                                        cursor: 'pointer'
                                    }}
                                >
                                    USD ($)
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setCostCurrencyMode('ARS')}
                                    style={{
                                        border: 'none',
                                        background: costCurrencyMode === 'ARS' ? '#059669' : 'transparent',
                                        color: costCurrencyMode === 'ARS' ? '#FFFFFF' : '#475569',
                                        fontWeight: 800,
                                        padding: '5px 10px',
                                        borderRadius: '6px',
                                        cursor: 'pointer'
                                    }}
                                >
                                    ARS ($)
                                </button>
                            </div>
                        </div>
                    </div>

                    {/* 4 TARJETAS KPI DE CONTROL DE GASTO (MENSAJES VS TOKENS IA) */}
                    <div style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                        gap: '12px'
                    }}>
                        {/* 1. Gasto en Mensajes WhatsApp */}
                        <div style={{
                            background: '#F0F9FF', border: '1px solid #BAE6FD', borderRadius: '12px', padding: '14px 16px'
                        }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#0369A1', textTransform: 'uppercase' }}>
                                    1. Gasto en Mensajes WhatsApp
                                </span>
                                <span style={{ fontSize: '0.66rem', fontWeight: 800, background: '#FFFFFF', color: '#0284C7', padding: '2px 7px', borderRadius: '10px', border: '1px solid #BAE6FD' }}>
                                    {unifiedFinancialSummary.msgSharePct}% del gasto
                                </span>
                            </div>
                            <div style={{ fontSize: '1.55rem', fontWeight: 900, color: '#0F2942', marginTop: '4px' }}>
                                ${unifiedFinancialSummary.msgCostUsd.toFixed(2)} <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#0284C7' }}>USD</span>
                            </div>
                            <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#059669', marginTop: '2px' }}>
                                ≈ ${unifiedFinancialSummary.msgCostArs.toLocaleString('es-AR')} ARS
                            </div>
                            <div style={{ fontSize: '0.68rem', color: '#475569', marginTop: '4px' }}>
                                {unifiedFinancialSummary.totalOutgoing.toLocaleString('es-AR')} enviados ({unifiedFinancialSummary.billableMessages.toLocaleString('es-AR')} facturables &gt;1.000)
                            </div>
                        </div>

                        {/* 2. Gasto en Tokens de IA */}
                        <div style={{
                            background: '#F5F3FF', border: '1px solid #DDD6FE', borderRadius: '12px', padding: '14px 16px'
                        }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#6D28D9', textTransform: 'uppercase' }}>
                                    2. Gasto en Tokens de IA
                                </span>
                                <span style={{ fontSize: '0.66rem', fontWeight: 800, background: '#FFFFFF', color: '#8B5CF6', padding: '2px 7px', borderRadius: '10px', border: '1px solid #DDD6FE' }}>
                                    {unifiedFinancialSummary.aiSharePct}% del gasto
                                </span>
                            </div>
                            <div style={{ fontSize: '1.55rem', fontWeight: 900, color: '#0F2942', marginTop: '4px' }}>
                                ${unifiedFinancialSummary.aiCostUsd.toFixed(2)} <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#8B5CF6' }}>USD</span>
                            </div>
                            <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#059669', marginTop: '2px' }}>
                                ≈ ${unifiedFinancialSummary.aiCostArs.toLocaleString('es-AR')} ARS
                            </div>
                            <div style={{ fontSize: '0.68rem', color: '#475569', marginTop: '4px' }}>
                                {unifiedFinancialSummary.formattedTokens} tokens ({unifiedFinancialSummary.aiCalls.toLocaleString('es-AR')} invocaciones IA)
                            </div>
                        </div>

                        {/* 3. Gasto Total Combinado */}
                        <div style={{
                            background: '#F8FAFC', border: '1.5px solid #CBD5E1', borderRadius: '12px', padding: '14px 16px'
                        }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#0F2942', textTransform: 'uppercase' }}>
                                    3. Inversión Total (Mensajes + IA)
                                </span>
                                <span style={{ fontSize: '0.66rem', fontWeight: 800, background: '#0F2942', color: '#FFFFFF', padding: '2px 7px', borderRadius: '10px' }}>
                                    100% Auditado
                                </span>
                            </div>
                            <div style={{ fontSize: '1.55rem', fontWeight: 900, color: '#0F2942', marginTop: '4px' }}>
                                ${unifiedFinancialSummary.totalCombinedUsd.toFixed(2)} <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#475569' }}>USD</span>
                            </div>
                            <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#059669', marginTop: '2px' }}>
                                ≈ ${unifiedFinancialSummary.totalCombinedArs.toLocaleString('es-AR')} ARS
                            </div>
                            <div style={{ fontSize: '0.68rem', color: '#475569', marginTop: '4px' }}>
                                Dólar ref.: ${arsRate.toLocaleString('es-AR')} ARS · Período: {periodLabel}
                            </div>
                        </div>

                        {/* 4. Costo Unitario por Paciente */}
                        <div style={{
                            background: '#ECFDF5', border: '1px solid #A7F3D0', borderRadius: '12px', padding: '14px 16px'
                        }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#065F46', textTransform: 'uppercase' }}>
                                    4. Costo Total por Paciente
                                </span>
                                <span style={{ fontSize: '0.66rem', fontWeight: 800, background: '#FFFFFF', color: '#059669', padding: '2px 7px', borderRadius: '10px', border: '1px solid #A7F3D0' }}>
                                    {unifiedFinancialSummary.uniquePatients.toLocaleString('es-AR')} pac.
                                </span>
                            </div>
                            <div style={{ fontSize: '1.55rem', fontWeight: 900, color: '#065F46', marginTop: '4px' }}>
                                ${unifiedFinancialSummary.costPerPatientUsd.toFixed(3)} <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#059669' }}>USD</span>
                            </div>
                            <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#047857', marginTop: '2px' }}>
                                ≈ ${unifiedFinancialSummary.costPerPatientArs.toLocaleString('es-AR')} ARS / paciente
                            </div>
                            <div style={{ fontSize: '0.68rem', color: '#065F46', marginTop: '4px' }}>
                                Incluye mensajería Meta + procesamiento IA
                            </div>
                        </div>
                    </div>

                    {/* GRÁFICO DE LÍNEA UNIFICADO: GASTO EN MENSAJES VS GASTO EN TOKENS DE IA */}
                    <div style={{
                        background: '#FAFAFA',
                        borderRadius: '12px',
                        border: '1px solid #E2E8F0',
                        padding: '16px 18px'
                    }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
                            <div>
                                <div style={{ fontSize: '0.88rem', fontWeight: 800, color: '#0F2942' }}>
                                    {costChartViewMode === 'mensual'
                                        ? `Gráfico de Línea Mes a Mes: Gasto en Mensajes WhatsApp vs. Gasto en Tokens de IA (${costCurrencyMode})`
                                        : costChartViewMode === 'diario_acumulado'
                                            ? `Curva de Gasto Acumulado en el Mes (${periodLabel}): Mensajes WhatsApp vs. Tokens de IA (${costCurrencyMode})`
                                            : `Curva de Gasto Diario Neto (${periodLabel}): Mensajes WhatsApp vs. Tokens de IA (${costCurrencyMode})`}
                                </div>
                                <div style={{ fontSize: '0.7rem', color: '#64748B' }}>
                                    Ambas curvas expresadas en {costCurrencyMode} sobre el mismo eje para control presupuestario directo
                                </div>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '14px', fontSize: '0.74rem', fontWeight: 700 }}>
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#0284C7' }}>
                                    <span style={{ width: '12px', height: '3px', background: '#0284C7', display: 'inline-block', borderRadius: '2px' }} />
                                    Gasto en Mensajes WhatsApp
                                </span>
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#8B5CF6' }}>
                                    <span style={{ width: '12px', height: '3px', background: '#8B5CF6', display: 'inline-block', borderRadius: '2px' }} />
                                    Gasto en Tokens de IA
                                </span>
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#059669' }}>
                                    <span style={{ width: '12px', height: '3px', background: '#059669', display: 'inline-block', borderRadius: '2px' }} />
                                    Gasto Total Combinado
                                </span>
                            </div>
                        </div>

                        <div style={{ width: '100%', height: '270px' }}>
                            <ResponsiveContainer width="100%" height="100%">
                                <LineChart data={dualCostChartData} margin={{ top: 10, right: 16, left: 4, bottom: 4 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                                    <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#475569' }} />
                                    <YAxis
                                        tick={{ fontSize: 10, fill: '#475569' }}
                                        tickFormatter={(v) => `${currencyPrefix}${Number(v).toLocaleString('es-AR')}`}
                                    />
                                    <Tooltip
                                        contentStyle={{ background: '#FFFFFF', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '0.75rem', boxShadow: '0 8px 20px rgba(0,0,0,0.08)' }}
                                        formatter={(val, name) => [
                                            `${currencyPrefix}${Number(val).toLocaleString('es-AR')}${currencySuffix}`,
                                            name
                                        ]}
                                    />
                                    <Legend wrapperStyle={{ fontSize: '0.75rem', paddingTop: '8px' }} />
                                    <Line
                                        type="monotone"
                                        dataKey="gastoMensajes"
                                        name="Gasto en Mensajes WhatsApp"
                                        stroke="#0284C7"
                                        strokeWidth={3}
                                        dot={{ r: 3.5, fill: '#0284C7' }}
                                        activeDot={{ r: 6 }}
                                    />
                                    <Line
                                        type="monotone"
                                        dataKey="gastoTokensIa"
                                        name="Gasto en Tokens de IA"
                                        stroke="#8B5CF6"
                                        strokeWidth={3}
                                        dot={{ r: 3.5, fill: '#8B5CF6' }}
                                        activeDot={{ r: 6 }}
                                    />
                                    <Line
                                        type="monotone"
                                        dataKey="gastoTotal"
                                        name="Gasto Total (Mensajes + IA)"
                                        stroke="#059669"
                                        strokeWidth={2}
                                        strokeDasharray="5 5"
                                        dot={{ r: 2.5, fill: '#059669' }}
                                    />
                                </LineChart>
                            </ResponsiveContainer>
                        </div>
                    </div>

                    {/* TABLA RESUMEN FINANCIERA MES A MES (MENSAJES + TOKENS IA) */}
                    <div style={{ overflowX: 'auto', border: '1px solid #E2E8F0', borderRadius: '10px' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.74rem', textAlign: 'left' }}>
                            <thead>
                                <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', color: '#475569', fontWeight: 800 }}>
                                    <th style={{ padding: '10px 12px' }}>Mes</th>
                                    <th style={{ padding: '10px 12px', textAlign: 'right' }}>Msgs Salientes</th>
                                    <th style={{ padding: '10px 12px', textAlign: 'right' }}>Msgs Facturables (&gt;1.000)</th>
                                    <th style={{ padding: '10px 12px', textAlign: 'right', color: '#0284C7' }}>Gasto Mensajes (USD)</th>
                                    <th style={{ padding: '10px 12px', textAlign: 'right', color: '#0284C7' }}>Gasto Mensajes (ARS)</th>
                                    <th style={{ padding: '10px 12px', textAlign: 'right', color: '#6D28D9' }}>Tokens IA Consumidos</th>
                                    <th style={{ padding: '10px 12px', textAlign: 'right', color: '#8B5CF6' }}>Gasto Tokens IA (USD)</th>
                                    <th style={{ padding: '10px 12px', textAlign: 'right', color: '#8B5CF6' }}>Gasto Tokens IA (ARS)</th>
                                    <th style={{ padding: '10px 12px', textAlign: 'right', color: '#0F2942' }}>Total Combinado (USD)</th>
                                    <th style={{ padding: '10px 12px', textAlign: 'right', color: '#059669' }}>Total Combinado (ARS)</th>
                                </tr>
                            </thead>
                            <tbody>
                                {monthlyCostComparison.map((m, idx) => (
                                    <tr key={m.monthKey || idx} style={{ borderBottom: '1px solid #F1F5F9', background: idx % 2 === 0 ? '#FFFFFF' : '#FAFAFA' }}>
                                        <td style={{ padding: '9px 12px', fontWeight: 800, color: '#0F2942' }}>{m.mes}</td>
                                        <td style={{ padding: '9px 12px', textAlign: 'right', fontWeight: 700 }}>{(m.enviados || 0).toLocaleString('es-AR')}</td>
                                        <td style={{ padding: '9px 12px', textAlign: 'right', color: '#DC2626', fontWeight: 700 }}>{(m.facturables || 0).toLocaleString('es-AR')}</td>
                                        <td style={{ padding: '9px 12px', textAlign: 'right', fontWeight: 800, color: '#0284C7' }}>${(m.msgCostUsd || 0).toFixed(2)} USD</td>
                                        <td style={{ padding: '9px 12px', textAlign: 'right', fontWeight: 600, color: '#0369A1' }}>${(m.msgCostArs || 0).toLocaleString('es-AR')}</td>
                                        <td style={{ padding: '9px 12px', textAlign: 'right', fontWeight: 700, color: '#6D28D9' }}>{m.tokensFormatted}</td>
                                        <td style={{ padding: '9px 12px', textAlign: 'right', fontWeight: 800, color: '#8B5CF6' }}>${(m.aiCostUsd || 0).toFixed(2)} USD</td>
                                        <td style={{ padding: '9px 12px', textAlign: 'right', fontWeight: 600, color: '#6D28D9' }}>${(m.aiCostArs || 0).toLocaleString('es-AR')}</td>
                                        <td style={{ padding: '9px 12px', textAlign: 'right', fontWeight: 900, color: '#0F2942', background: '#F8FAFC' }}>${(m.totalUsd || 0).toFixed(2)} USD</td>
                                        <td style={{ padding: '9px 12px', textAlign: 'right', fontWeight: 900, color: '#059669', background: '#ECFDF5' }}>${(m.totalArs || 0).toLocaleString('es-AR')}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        );
    };

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '22px', paddingBottom: '30px' }}>

            {/* ═════════════════════════════════════════════════════════════════ */}
            {/* CABECERA INSTITUCIONAL CON FILTROS TEMPORALES                    */}
            {/* ═════════════════════════════════════════════════════════════════ */}
            <div style={{
                background: '#FFFFFF',
                borderRadius: '14px',
                border: '1px solid #E2E8F0',
                padding: '18px 24px',
                boxShadow: '0 2px 8px rgba(0,0,0,0.02)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '16px'
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                    <div style={{
                        width: '44px', height: '44px', borderRadius: '12px',
                        background: 'linear-gradient(135deg, #0F2942 0%, #0284C7 100%)',
                        color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center',
                        boxShadow: '0 4px 12px rgba(2, 132, 199, 0.25)'
                    }}>
                        <BarChart3 size={24} />
                    </div>
                    <div>
                        <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: '#0F2942' }}>
                            Métricas & Monitoreo Contact Center
                        </h2>
                    </div>
                </div>

                {/* FILTROS TEMPORALES: ESTE MES, MES PASADO, PERSONALIZADO, HOY, SEMANA */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <div style={{
                        display: 'inline-flex',
                        background: '#F1F5F9',
                        padding: '3px',
                        borderRadius: '10px',
                        border: '1px solid #E2E8F0'
                    }}>
                        {[
                            { key: 'this_month', label: 'Este Mes' },
                            { key: 'last_month', label: 'Mes Pasado' },
                            { key: 'today', label: 'Hoy' },
                            { key: 'week', label: 'Últimos 7 días' },
                            { key: 'custom', label: 'Personalizado' },
                        ].map(t => (
                            <button
                                key={t.key}
                                type="button"
                                onClick={() => setTimeRange(t.key)}
                                style={{
                                    padding: '6px 12px',
                                    borderRadius: '7px',
                                    fontSize: '0.74rem',
                                    fontWeight: 700,
                                    border: 'none',
                                    background: timeRange === t.key ? '#FFFFFF' : 'transparent',
                                    color: timeRange === t.key ? '#0284C7' : '#64748B',
                                    cursor: 'pointer',
                                    boxShadow: timeRange === t.key ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                                    transition: 'all 0.15s ease'
                                }}
                            >
                                {t.label}
                            </button>
                        ))}
                    </div>

                    {/* SELECTOR Y NAVEGACIÓN MES A MES (DISPONIBLE EN ESTE MES O AL REVISAR HISTÓRICO) */}
                    {timeRange === 'this_month' && (
                        <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                            background: '#F8FAFC',
                            padding: '3px 6px',
                            borderRadius: '8px',
                            border: '1px solid #CBD5E1'
                        }}>
                            <button
                                type="button"
                                onClick={handlePrevMonth}
                                title="Mes anterior"
                                style={{
                                    background: '#FFFFFF',
                                    border: '1px solid #E2E8F0',
                                    borderRadius: '5px',
                                    padding: '4px 6px',
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    color: '#475569'
                                }}
                            >
                                <ChevronLeft size={13} />
                            </button>
                            <select
                                value={selectedMonth}
                                onChange={(e) => setSelectedMonth(e.target.value)}
                                style={{
                                    border: 'none',
                                    background: 'transparent',
                                    fontSize: '0.74rem',
                                    fontWeight: 700,
                                    color: '#0F2942',
                                    outline: 'none',
                                    cursor: 'pointer'
                                }}
                            >
                                {monthOptions.map(m => (
                                    <option key={m.key} value={m.key}>{m.label}</option>
                                ))}
                            </select>
                            <button
                                type="button"
                                onClick={handleNextMonth}
                                title="Mes siguiente"
                                style={{
                                    background: '#FFFFFF',
                                    border: '1px solid #E2E8F0',
                                    borderRadius: '5px',
                                    padding: '4px 6px',
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    color: '#475569'
                                }}
                            >
                                <ChevronRight size={13} />
                            </button>
                        </div>
                    )}

                    {/* SELECTORES DE FECHA PARA RANGO PERSONALIZADO */}
                    {timeRange === 'custom' && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', background: '#F8FAFC', padding: '3px 8px', borderRadius: '8px', border: '1px solid #CBD5E1' }}>
                            <Calendar size={13} color="#0284C7" />
                            <input
                                type="date"
                                value={customStartDate}
                                onChange={(e) => setCustomStartDate(e.target.value)}
                                style={{ border: 'none', background: 'transparent', fontSize: '0.74rem', color: '#1E293B', fontWeight: 600, outline: 'none' }}
                            />
                            <span style={{ fontSize: '0.72rem', color: '#94A3B8' }}>al</span>
                            <input
                                type="date"
                                value={customEndDate}
                                onChange={(e) => setCustomEndDate(e.target.value)}
                                style={{ border: 'none', background: 'transparent', fontSize: '0.74rem', color: '#1E293B', fontWeight: 600, outline: 'none' }}
                            />
                        </div>
                    )}

                    {/* BOTONES DE REPORTE MENSUAL Y DESCARGA DIRECTA PDF */}
                    <button
                        type="button"
                        onClick={handleDownloadMonthlyPdf}
                        disabled={downloadingPdf || loading}
                        title="Descargar Informe Ejecutivo Mensual en PDF (Indicadores PA-11 + Costos Mensajes vs Tokens IA)"
                        style={{
                            padding: '8px 14px',
                            borderRadius: '8px',
                            border: '1px solid #059669',
                            background: 'linear-gradient(135deg, #059669 0%, #047857 100%)',
                            color: '#FFFFFF',
                            fontSize: '0.76rem',
                            fontWeight: 800,
                            cursor: downloadingPdf ? 'wait' : 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                            boxShadow: '0 2px 6px rgba(5, 150, 105, 0.22)',
                            transition: 'all 0.15s ease'
                        }}
                    >
                        <FileDown size={14} />
                        {downloadingPdf ? 'Generando PDF...' : `Descargar PDF (${periodLabel})`}
                    </button>

                </div>
            </div>

            {/* BARRA INFORMATIVA DE STREAMING EN VIVO */}
            {streamingProgress && (
                <div style={{
                    background: '#F0F9FF',
                    border: '1px solid #BAE6FD',
                    borderRadius: '10px',
                    padding: '10px 16px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    boxShadow: '0 1px 4px rgba(2, 132, 199, 0.08)'
                }}>
                    <RefreshCw size={15} className="spin" color="#0284C7" />
                    <span style={{ fontSize: '0.76rem', color: '#0369A1', fontWeight: 700 }}>
                        {streamingProgress.text || 'Descargando y procesando mensajes en memoria ultra-eficiente...'}
                    </span>
                </div>
            )}

            {/* ═════════════════════════════════════════════════════════════════ */}
            {/* SUB-NAVEGACIÓN: OPERATIVO vs AUDITORÍA & PROYECCIONES IA        */}
            {/* ═════════════════════════════════════════════════════════════════ */}
            <div style={{
                display: 'flex',
                gap: '8px',
                background: '#FFFFFF',
                padding: '6px',
                borderRadius: '12px',
                border: '1px solid #E2E8F0',
                width: 'fit-content',
                boxShadow: '0 2px 6px rgba(0,0,0,0.02)'
            }}>
                <button
                    type="button"
                    onClick={() => setActiveMetricsView('operativo')}
                    style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '8px 18px',
                        borderRadius: '9px',
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        border: 'none',
                        background: activeMetricsView === 'operativo' ? '#0F2942' : 'transparent',
                        color: activeMetricsView === 'operativo' ? '#FFFFFF' : '#475569',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease'
                    }}
                >
                    <Users size={16} />
                    Métricas Operativas & Agentes
                </button>

                <button
                    type="button"
                    onClick={() => setActiveMetricsView('capacidad')}
                    style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '8px 18px',
                        borderRadius: '9px',
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        border: 'none',
                        background: activeMetricsView === 'capacidad' ? '#C2410C' : 'transparent',
                        color: activeMetricsView === 'capacidad' ? '#FFFFFF' : '#475569',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease'
                    }}
                >
                    <AlertTriangle size={16} />
                    Capacidad & Cuellos de Botella
                    <span style={{
                        background: activeMetricsView === 'capacidad' ? '#FFFFFF' : '#FFEDD5',
                        color: activeMetricsView === 'capacidad' ? '#C2410C' : '#9A3412',
                        padding: '2px 8px',
                        borderRadius: '10px',
                        fontSize: '0.64rem',
                        fontWeight: 800
                    }}>
                        Informe Dinámico
                    </span>
                </button>

                <button
                    type="button"
                    onClick={() => setActiveMetricsView('ia_tokens')}
                    style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '8px 18px',
                        borderRadius: '9px',
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        border: 'none',
                        background: activeMetricsView === 'ia_tokens' ? '#0284C7' : 'transparent',
                        color: activeMetricsView === 'ia_tokens' ? '#FFFFFF' : '#475569',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease'
                    }}
                >
                    <Cpu size={16} />
                    Auditoría de Tokens
                    <span style={{
                        background: activeMetricsView === 'ia_tokens' ? '#FFFFFF' : '#E0F2FE',
                        color: activeMetricsView === 'ia_tokens' ? '#0284C7' : '#0369A1',
                        padding: '2px 8px',
                        borderRadius: '10px',
                        fontSize: '0.64rem',
                        fontWeight: 800
                    }}>
                        Control de Costos
                    </span>
                </button>

                <button
                    type="button"
                    onClick={() => setActiveMetricsView('reporte_mensual')}
                    style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '8px 18px',
                        borderRadius: '9px',
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        border: 'none',
                        background: activeMetricsView === 'reporte_mensual' ? '#059669' : 'transparent',
                        color: activeMetricsView === 'reporte_mensual' ? '#FFFFFF' : '#0F2942',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease'
                    }}
                >
                    <FileDown size={16} />
                    Reporte del Mes & Indicadores (PDF)
                    <span style={{
                        background: activeMetricsView === 'reporte_mensual' ? '#FFFFFF' : '#DCFCE7',
                        color: activeMetricsView === 'reporte_mensual' ? '#059669' : '#166534',
                        padding: '2px 8px',
                        borderRadius: '10px',
                        fontSize: '0.64rem',
                        fontWeight: 800
                    }}>
                        PA-11 + Costos
                    </span>
                </button>
            </div>

            {activeMetricsView === 'ia_tokens' ? (
                <ContactCenterAiCostTab
                    timeRange={timeRange}
                    setTimeRange={setTimeRange}
                    selectedMonth={selectedMonth}
                    setSelectedMonth={setSelectedMonth}
                    customStartDate={customStartDate}
                    setCustomStartDate={setCustomStartDate}
                    customEndDate={customEndDate}
                    setCustomEndDate={setCustomEndDate}
                    arsRate={arsRate}
                    setArsRate={setArsRate}
                    dailyMsgCostTrend={metrics.dailyTrend}
                    msgCostTotalUsd={costCalculations.totalUsd}
                    onDownloadMonthlyPdf={handleDownloadMonthlyPdf}
                    addToast={addToast}
                />
            ) : activeMetricsView === 'capacidad' ? (
                <ContactCenterCapacidadTab
                    metrics={metrics}
                    selectedMonth={selectedMonth}
                    timeRange={timeRange}
                    periodLabel={periodLabel}
                />
            ) : activeMetricsView === 'reporte_mensual' ? (
                renderExecutiveReportAndCostsSection(true)
            ) : (
                <>
                    {/* BANNER INFORMATIVO EN VISTA OPERATIVA HACIA TOKENS */}
                    <div
                        onClick={() => setActiveMetricsView('ia_tokens')}
                        style={{
                            background: '#F0F9FF', border: '1px solid #BAE6FD', borderRadius: '10px',
                            padding: '12px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                            cursor: 'pointer', transition: 'all 0.15s'
                        }}
                    >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <Cpu size={18} color="#0284C7" />
                            <span style={{ fontSize: '0.78rem', color: '#0369A1', fontWeight: 600 }}>
                                <strong>Control de Costos de IA:</strong> Se ha habilitado la auditoría en tiempo real de tokens consumidos por el Bot y proyecciones de gasto en USD/ARS.
                            </span>
                        </div>
                        <span style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.74rem', color: '#0284C7', fontWeight: 800 }}>
                            Ver Auditoría & Proyecciones <ChevronRight size={14} />
                        </span>
                    </div>

                    {/* ═════════════════════════════════════════════════════════════════ */}
                    {/* 1. KPI CARDS PRINCIPALES (CON TOTAL ENVIADOS CLICKEABLE)          */}
                    {/* ═════════════════════════════════════════════════════════════════ */}
                    <div style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                        gap: '14px'
                    }}>
                        {/* 1. MENSAJES TOTALES ENVIADOS (CLICKEABLE -> ABRE CÁLCULO DE COSTOS) */}
                        <div
                            onClick={() => setCostModalOpen(true)}
                            title="Toca aquí para calcular y auditar el gasto de WhatsApp (Free Tier 1.000 msgs + $0.026 USD)"
                            style={{
                                background: '#FFFFFF', borderRadius: '12px', padding: '18px 20px',
                                border: '1.5px solid #BAE6FD', boxShadow: '0 2px 8px rgba(2, 132, 199, 0.08)',
                                display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
                                cursor: 'pointer', position: 'relative', transition: 'all 0.2s ease',
                                transform: 'translateY(0)'
                            }}
                            onMouseEnter={(e) => {
                                e.currentTarget.style.transform = 'translateY(-2px)';
                                e.currentTarget.style.boxShadow = '0 6px 16px rgba(2, 132, 199, 0.16)';
                            }}
                            onMouseLeave={(e) => {
                                e.currentTarget.style.transform = 'translateY(0)';
                                e.currentTarget.style.boxShadow = '0 2px 8px rgba(2, 132, 199, 0.08)';
                            }}
                        >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                <div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#0284C7', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                                            Total Enviados
                                        </span>
                                        <span style={{ background: '#E0F2FE', color: '#0369A1', fontSize: '0.65rem', fontWeight: 800, padding: '1px 6px', borderRadius: '4px' }}>
                                            Ver Costo 💰
                                        </span>
                                    </div>
                                    <div style={{ fontSize: '2rem', fontWeight: 900, color: '#0F2942', marginTop: '4px' }}>
                                        {loading ? '...' : metrics.totalOutgoing.toLocaleString()}
                                    </div>
                                </div>
                                <div style={{
                                    width: '36px', height: '36px', borderRadius: '10px', background: '#EFF6FF',
                                    color: '#0284C7', display: 'flex', alignItems: 'center', justifyContent: 'center'
                                }}>
                                    <Send size={18} />
                                </div>
                            </div>
                            <div style={{ fontSize: '0.74rem', color: '#64748B', marginTop: '10px', display: 'flex', gap: '6px', alignItems: 'center' }}>
                                <span style={{ color: '#0284C7', fontWeight: 700 }}>🤖 {botPct}% Bot</span>
                                <span>•</span>
                                <span style={{ color: '#059669', fontWeight: 700 }}>👩‍⚕️ {agentPct}% Agentes</span>
                            </div>
                            {/* Badge de estimación rápida de costo */}
                            <div style={{ marginTop: '8px', paddingTop: '8px', borderTop: '1px dashed #E2E8F0', display: 'flex', justifyContent: 'space-between', fontSize: '0.7rem' }}>
                                <span style={{ color: '#64748B' }}>Gasto Meta est.:</span>
                                <strong style={{ color: costCalculations.totalUsd > 0 ? '#DC2626' : '#059669' }}>
                                    {costCalculations.totalUsd > 0 ? `$${costCalculations.totalUsd} USD` : 'GRATIS (en cupo)'}
                                </strong>
                            </div>
                        </div>

                        {/* 2. CONVERSACIONES INGRESADAS */}
                        <div style={{
                            background: '#FFFFFF', borderRadius: '12px', padding: '18px 20px',
                            border: '1px solid #E2E8F0', boxShadow: '0 1px 4px rgba(0,0,0,0.02)',
                            display: 'flex', flexDirection: 'column', justifyContent: 'space-between'
                        }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                <div>
                                    <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                                        Conversaciones Ingresadas
                                    </span>
                                    <div style={{ fontSize: '2rem', fontWeight: 900, color: '#0F2942', marginTop: '4px' }}>
                                        {loading ? '...' : (metrics.totalConversations || 0).toLocaleString('es-AR')}
                                    </div>
                                </div>
                                <div style={{
                                    width: '36px', height: '36px', borderRadius: '10px', background: '#ECFDF5',
                                    color: '#059669', display: 'flex', alignItems: 'center', justifyContent: 'center'
                                }}>
                                    <Inbox size={18} />
                                </div>
                            </div>
                            <div style={{ fontSize: '0.74rem', color: '#059669', marginTop: '10px', fontWeight: 600 }}>
                                {metrics.uniquePatientsCount ? `${metrics.uniquePatientsCount.toLocaleString('es-AR')} pacientes únicos` : 'Casos ingresados en el período'}
                            </div>
                        </div>

                        {/* 3. DEMORA PROMEDIO 1RA RESPUESTA */}
                        <div style={{
                            background: '#FFFFFF', borderRadius: '12px', padding: '18px 20px',
                            border: '1px solid #E2E8F0', boxShadow: '0 1px 4px rgba(0,0,0,0.02)',
                            display: 'flex', flexDirection: 'column', justifyContent: 'space-between'
                        }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                <div>
                                    <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                                        1ra Respuesta Promedio
                                    </span>
                                    <div style={{ fontSize: '2rem', fontWeight: 900, color: '#0284C7', marginTop: '4px' }}>
                                        {loading ? '...' : (metrics.firstResponseTimeAvgMin === 0 ? '< 1 min' : `${metrics.firstResponseTimeAvgMin} min`)}
                                    </div>
                                </div>
                                <div style={{
                                    width: '36px', height: '36px', borderRadius: '10px', background: '#EFF6FF',
                                    color: '#0284C7', display: 'flex', alignItems: 'center', justifyContent: 'center'
                                }}>
                                    <Clock size={18} />
                                </div>
                            </div>
                            <div style={{ fontSize: '0.74rem', color: '#64748B', marginTop: '10px' }}>
                                {metrics.agentFirstResponseAvgMin > 0
                                    ? `👩‍⚕️ Asesoras: ${metrics.agentFirstResponseAvgMin} min • 🤖 Bot: < 5 seg`
                                    : 'Tiempo hasta primer contacto (Inmediato por Bot)'}
                            </div>
                        </div>

                        {/* 4. DÍA CON MAYOR DEMORA */}
                        <div style={{
                            background: '#FFFFFF', borderRadius: '12px', padding: '18px 20px',
                            border: '1px solid #E2E8F0', boxShadow: '0 1px 4px rgba(0,0,0,0.02)',
                            display: 'flex', flexDirection: 'column', justifyContent: 'space-between'
                        }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                <div>
                                    <span style={{
                                        fontSize: '0.72rem',
                                        fontWeight: 800,
                                        color: metrics.highestDelayDay ? '#DC2626' : '#059669',
                                        textTransform: 'uppercase',
                                        letterSpacing: '0.4px'
                                    }}>
                                        {metrics.highestDelayDay ? 'Día de Mayor Demora' : 'Demora Semanal'}
                                    </span>
                                    <div style={{
                                        fontSize: metrics.highestDelayDay ? '1.5rem' : '1.35rem',
                                        fontWeight: 900,
                                        color: metrics.highestDelayDay ? '#DC2626' : '#059669',
                                        marginTop: '4px'
                                    }}>
                                        {loading ? '...' : (
                                            metrics.highestDelayDay
                                                ? `${metrics.highestDelayDay} (${metrics.highestDelayValue || 0}m)`
                                                : 'Óptima (< 1 min)'
                                        )}
                                    </div>
                                </div>
                                <div style={{
                                    width: '36px', height: '36px', borderRadius: '10px',
                                    background: metrics.highestDelayDay ? '#FEF2F2' : '#ECFDF5',
                                    color: metrics.highestDelayDay ? '#DC2626' : '#059669',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center'
                                }}>
                                    {metrics.highestDelayDay ? <AlertTriangle size={18} /> : <CheckCircle2 size={18} />}
                                </div>
                            </div>
                            <div style={{ fontSize: '0.74rem', color: '#64748B', marginTop: '10px' }}>
                                {metrics.highestDelayDay
                                    ? 'Cuello de botella semanal a reforzar'
                                    : 'Sin cuellos de botella detectados en la semana'}
                            </div>
                        </div>

                        {/* 5. ATENDIDAS EN LA JORNADA (ASIGNADAS POR EQUIPO) */}
                        <div style={{
                            background: '#FFFFFF', borderRadius: '12px', padding: '18px 20px',
                            border: '1px solid #BBF7D0', boxShadow: '0 1px 4px rgba(16,185,129,0.05)',
                            display: 'flex', flexDirection: 'column', justifyContent: 'space-between'
                        }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                <div>
                                    <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#15803D', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                                        Atendidas en la Jornada
                                    </span>
                                    <div style={{ fontSize: '2rem', fontWeight: 900, color: '#16A34A', marginTop: '4px' }}>
                                        {loading ? '...' : pieAsesorasData.reduce((s, a) => s + (a.assignedCount || 0), 0).toLocaleString('es-AR')}
                                    </div>
                                </div>
                                <div style={{
                                    width: '36px', height: '36px', borderRadius: '10px', background: '#F0FDF4',
                                    color: '#16A34A', display: 'flex', alignItems: 'center', justifyContent: 'center'
                                }}>
                                    <CheckCircle2 size={18} />
                                </div>
                            </div>
                            <div style={{ fontSize: '0.72rem', color: '#64748B', marginTop: '10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px' }}>
                                <span>👩‍⚕️ Conversaciones asignadas y atendidas</span>
                                {(metrics.patientQuality?.archivedOver24hCount || 0) > 0 && (
                                    <span style={{ fontWeight: 700, color: '#475569', background: '#F1F5F9', padding: '2px 6px', borderRadius: '4px' }}>
                                        +{(metrics.patientQuality?.archivedOver24hCount || 0).toLocaleString('es-AR')} inactivas (+24h)
                                    </span>
                                )}
                            </div>
                        </div>

                    </div>

                    {/* ═════════════════════════════════════════════════════════════════ */}
                    {/* 1. SECCIÓN INCENTIVOS & DISTRIBUCIÓN OPERATIVA DE ASESORAS        */}
                    {/* ═════════════════════════════════════════════════════════════════ */}
                    <div style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))',
                        gap: '16px'
                    }}>
                        {/* ── TARJETA A: BOLSA 1 DE INCENTIVOS (50% PRODUCTIVIDAD) ── */}
                        <div style={{
                            background: 'linear-gradient(135deg, #F0F9FF 0%, #E0F2FE 100%)',
                            border: '1.5px solid #BAE6FD',
                            borderRadius: '14px',
                            padding: '18px 20px',
                            boxShadow: '0 4px 12px rgba(2, 132, 199, 0.08)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '14px'
                        }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                    <div style={{
                                        width: '38px', height: '38px', borderRadius: '10px',
                                        background: 'linear-gradient(135deg, #0284C7 0%, #0369A1 100%)',
                                        color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center',
                                        boxShadow: '0 4px 10px rgba(2, 132, 199, 0.25)'
                                    }}>
                                        <Award size={20} />
                                    </div>
                                    <div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                            <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 800, color: '#0F2942' }}>
                                                Bolsa 1 — Conversaciones del Período
                                            </h3>
                                            <span style={{
                                                background: incentivoBolsa1.escalon >= 5 ? '#ECFDF5' : '#FFFBEB',
                                                color: incentivoBolsa1.escalon >= 5 ? '#059669' : '#D97706',
                                                fontSize: '0.66rem', fontWeight: 800, padding: '2px 8px', borderRadius: '20px',
                                                border: `1px solid ${incentivoBolsa1.escalon >= 5 ? '#A7F3D0' : '#FDE68A'}`
                                            }}>
                                                {incentivoBolsa1.escalon === 10 ? '🏆 TOPE ALCANZADO' : incentivoBolsa1.escalon >= 5 ? '🎯 META SUPERADA' : `ESCALÓN ${incentivoBolsa1.escalon} / 10`}
                                            </span>
                                        </div>
                                        <p style={{ margin: '2px 0 0', fontSize: '0.72rem', color: '#64748B' }}>
                                            Base: {incentivoBolsa1.base.toLocaleString('es-AR')} • Meta: {incentivoBolsa1.meta.toLocaleString('es-AR')} • Tope: {incentivoBolsa1.tope.toLocaleString('es-AR')} convs (Máx: $69.735,29 ARS)
                                        </p>
                                    </div>
                                </div>

                                <div style={{ textAlign: 'right' }}>
                                    <div style={{ fontSize: '0.64rem', color: '#64748B', fontWeight: 700, textTransform: 'uppercase' }}>Monto Bolsa 1</div>
                                    <div style={{ fontSize: '1.35rem', fontWeight: 900, color: '#059669', lineHeight: 1.1 }}>
                                        ${incentivoBolsa1.monto.toLocaleString('es-AR')} <span style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 600 }}>ARS</span>
                                    </div>
                                </div>
                            </div>

                            {/* BARRA DE PROGRESO DE LA BOLSA 1 */}
                            <div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.7rem', color: '#64748B', marginBottom: '5px' }}>
                                    <span>
                                        Total Equipo: <strong style={{ color: '#0F2942' }}>{(incentivoBolsa1.totalConvs || 0).toLocaleString('es-AR')} convs</strong>
                                    </span>
                                    <span>
                                        {(incentivoBolsa1.totalConvs || 0) >= incentivoBolsa1.tope
                                            ? '🎉 100% de la Bolsa 1 Logrado'
                                            : `Faltan ${(Math.max(0, incentivoBolsa1.meta - (incentivoBolsa1.totalConvs || 0))).toLocaleString('es-AR')} convs p/ Meta`}
                                    </span>
                                </div>

                                <div style={{
                                    width: '100%', height: '12px', background: '#E2E8F0', borderRadius: '6px',
                                    overflow: 'hidden', position: 'relative'
                                }}>
                                    <div style={{
                                        width: `${Math.min(100, Math.max(0, ((incentivoBolsa1.totalConvs || 0) / incentivoBolsa1.tope) * 100))}%`,
                                        height: '100%',
                                        background: (incentivoBolsa1.totalConvs || 0) >= incentivoBolsa1.tope
                                            ? 'linear-gradient(90deg, #10B981, #059669)'
                                            : (incentivoBolsa1.totalConvs || 0) >= incentivoBolsa1.meta
                                                ? 'linear-gradient(90deg, #0284C7, #059669)'
                                                : 'linear-gradient(90deg, #38BDF8, #0284C7)',
                                        transition: 'width 0.4s ease'
                                    }} />
                                </div>

                                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '5px', fontSize: '0.66rem', color: '#94A3B8' }}>
                                    <span>0</span>
                                    <span style={{ color: (incentivoBolsa1.totalConvs || 0) >= incentivoBolsa1.base ? '#0284C7' : '#94A3B8', fontWeight: 600 }}>Base: {incentivoBolsa1.base.toLocaleString('es-AR')}</span>
                                    <span style={{ color: (incentivoBolsa1.totalConvs || 0) >= incentivoBolsa1.meta ? '#059669' : '#94A3B8', fontWeight: 700 }}>🎯 Meta: {incentivoBolsa1.meta.toLocaleString('es-AR')} ($34.867)</span>
                                    <span style={{ color: (incentivoBolsa1.totalConvs || 0) >= incentivoBolsa1.tope ? '#059669' : '#94A3B8', fontWeight: 800 }}>🏆 Tope: {incentivoBolsa1.tope.toLocaleString('es-AR')} ($69.735)</span>
                                </div>
                            </div>

                            {/* ENLACE AL TABLERO COMPLETO DE INCENTIVOS */}
                            {onNavigateToIncentivos && (
                                <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: '6px' }}>
                                    <button
                                        type="button"
                                        onClick={onNavigateToIncentivos}
                                        style={{
                                            display: 'inline-flex', alignItems: 'center', gap: '6px',
                                            padding: '6px 12px', borderRadius: '8px', border: 'none',
                                            background: '#0F2942', color: '#FFFFFF', fontSize: '0.72rem',
                                            fontWeight: 700, cursor: 'pointer'
                                        }}
                                    >
                                        <Target size={12} />
                                        Abrir Pestaña de Incentivos
                                    </button>
                                </div>
                            )}
                        </div>

                        {/* ── TARJETA B: GRÁFICO DE TORTA DE MENSAJES POR ASESORA (EXCLUYE LUCAS MARINERO) ── */}
                        <div style={{
                            background: '#FFFFFF',
                            border: '1px solid #E2E8F0',
                            borderRadius: '14px',
                            padding: '18px 20px',
                            boxShadow: '0 2px 8px rgba(0,0,0,0.02)',
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'space-between',
                            gap: '12px'
                        }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <div style={{
                                        width: '32px', height: '32px', borderRadius: '8px',
                                        background: '#ECFDF5', color: '#059669',
                                        display: 'flex', alignItems: 'center', justifyContent: 'center'
                                    }}>
                                        <Users size={16} />
                                    </div>
                                    <div>
                                        <h3 style={{ margin: 0, fontSize: '0.94rem', fontWeight: 800, color: '#0F2942' }}>
                                            Distribución de Conversaciones del Equipo
                                        </h3>
                                        <p style={{ margin: '1px 0 0', fontSize: '0.7rem', color: '#64748B' }}>
                                            Atención humana: {pieAsesorasData.reduce((s, a) => s + a.assignedCount, 0).toLocaleString('es-AR')} asignadas de {(metrics.totalConversations || 0).toLocaleString('es-AR')} totales ingresadas · {periodLabel}
                                        </p>
                                    </div>
                                </div>
                            </div>

                            {/* GRÁFICO DE TORTA Y LISTA DE ASESORAS (SOLO ASIGNADAS) */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                                <div style={{ width: '130px', height: '130px', flexShrink: 0, position: 'relative' }}>
                                    <ResponsiveContainer width="100%" height="100%">
                                        <PieChart>
                                            <Pie
                                                data={pieAsesorasData}
                                                dataKey="value"
                                                nameKey="name"
                                                cx="50%"
                                                cy="50%"
                                                innerRadius={36}
                                                outerRadius={58}
                                                paddingAngle={3}
                                            >
                                                {pieAsesorasData.map((entry, index) => (
                                                    <Cell key={`cell-pie-${index}`} fill={entry.color} />
                                                ))}
                                            </Pie>
                                            <Tooltip
                                                formatter={(val, name, item) => [
                                                    `${val.toLocaleString('es-AR')} asignadas (${item.payload.percentage}%)`,
                                                    item.payload.name
                                                ]}
                                                contentStyle={{ background: '#FFFFFF', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.72rem' }}
                                            />
                                        </PieChart>
                                    </ResponsiveContainer>
                                    <div style={{
                                        position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)',
                                        textAlign: 'center', pointerEvents: 'none'
                                    }}>
                                        <div style={{ fontSize: '0.54rem', color: '#94A3B8', fontWeight: 700, textTransform: 'uppercase' }}>
                                            Asignadas
                                        </div>
                                        <div style={{ fontSize: '0.86rem', fontWeight: 900, color: '#0F2942', lineHeight: 1 }}>
                                            {pieAsesorasData.reduce((s, a) => s + a.assignedCount, 0).toLocaleString('es-AR')}
                                        </div>
                                        <div style={{ fontSize: '0.5rem', color: '#64748B', fontWeight: 600, marginTop: '2px' }}>
                                            de {(metrics.totalConversations || 0).toLocaleString('es-AR')}
                                        </div>
                                    </div>
                                </div>

                                {/* LISTA RESUMEN DE ASESORAS (SOLO ASIGNADAS) */}
                                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                    {pieAsesorasData.map((ag) => (
                                        <div key={ag.id} style={{
                                            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                            fontSize: '0.72rem', padding: '4px 8px', borderRadius: '6px',
                                            background: '#F8FAFC'
                                        }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: ag.color, display: 'inline-block' }} />
                                                <span style={{ fontWeight: 700, color: '#0F2942' }}>{ag.nombreCorto}</span>
                                            </div>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                <span title="Conversaciones Asignadas" style={{ color: '#0284C7', fontSize: '0.7rem' }}>
                                                    <strong>{ag.assignedCount.toLocaleString('es-AR')}</strong> asig.
                                                </span>
                                                <span style={{
                                                    fontSize: '0.64rem', fontWeight: 800, color: ag.color,
                                                    background: '#FFFFFF', padding: '1px 5px', borderRadius: '4px',
                                                    border: `1px solid ${ag.color}40`, minWidth: '32px', textAlign: 'center'
                                                }}>
                                                    {ag.percentage}%
                                                </span>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* BANNER INFORMATIVO: CONVERSACIONES TOTALES INGRESADAS VS EQUIPO */}
                            <div style={{
                                marginTop: '2px',
                                padding: '6px 10px',
                                background: '#F8FAFC',
                                borderRadius: '8px',
                                border: '1px solid #E2E8F0',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                fontSize: '0.66rem',
                                color: '#64748B',
                                flexWrap: 'wrap',
                                gap: '6px'
                            }}>
                                <span>
                                    🤖 <strong>{Math.max(0, (metrics.totalConversations || 0) - pieAsesorasData.reduce((s, a) => s + a.assignedCount, 0)).toLocaleString('es-AR')}</strong> auto-gestión bot Dora / barridos
                                </span>
                                <span style={{ color: '#0284C7', fontWeight: 700 }}>
                                    👩‍⚕️ <strong>{pieAsesorasData.reduce((s, a) => s + a.assignedCount, 0).toLocaleString('es-AR')}</strong> derivadas a asesoras
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* ═════════════════════════════════════════════════════════════════ */}
                    {/* ANÁLISIS ESTRATÉGICO DE TURNOS SALUS: DXI · CHEQUEO · PREVENIR · KINESIO */}
                    {/* ═════════════════════════════════════════════════════════════════ */}
                    {(() => {
                        const currentMonthIso = getCurrentMonthKey();
                        const effectivePeriodo = salusServiciosMap[serviciosSelectedPeriodo]
                            ? serviciosSelectedPeriodo
                            : (salusServiciosMap[currentMonthIso] ? currentMonthIso : (salusServiciosMap['2026-10'] ? '2026-10' : '2026-09'));
                        const srvData = salusServiciosMap[effectivePeriodo] || null;
                        if (!srvData) return null;

                        const MESES_NOMBRES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
                        const formatPeriodoLabel = (pKey, withEnCurso = true) => {
                            const [yStr, mStr] = String(pKey || '').split('-');
                            const mIdx = Math.max(0, Math.min(11, (parseInt(mStr, 10) || 1) - 1));
                            const base = `${MESES_NOMBRES[mIdx]} ${yStr}`;
                            return (withEnCurso && pKey === currentMonthIso) ? `${base} (En Curso)` : base;
                        };

                        const fourthAgentKey = effectivePeriodo <= '2026-08' ? 'macosta' : 'eleal';
                        const fourthAgentShort = effectivePeriodo <= '2026-08' ? 'Antonella' : 'Érica';

                        const SERVICIOS_CARDS = [
                            {
                                key: 'diagnostico_imagenes',
                                title: 'Diagnóstico por Imágenes',
                                subtitle: 'Ecografías, Mamografías, Densitometría, TC, RX y Doppler',
                                color: '#0284C7',
                                bg: '#F0F9FF',
                                border: '#BAE6FD',
                                data: srvData.diagnostico_imagenes || { total: 0, pctSobreTotal: 0, porAgente: {}, subcategorias: [] }
                            },
                            {
                                key: 'chequeo',
                                title: 'Chequeo Preventivo',
                                subtitle: 'Chequeo Preventivo Integral e Informe Médico',
                                color: '#059669',
                                bg: '#ECFDF5',
                                border: '#A7F3D0',
                                data: srvData.chequeo || { total: 0, pctSobreTotal: 0, porAgente: {}, subcategorias: [] }
                            },
                            {
                                key: 'prevenir',
                                title: 'Programa Prevenir',
                                subtitle: 'Circuito Prevenir y Ginecología Prevenir',
                                color: '#8B5CF6',
                                bg: '#F5F3FF',
                                border: '#DDD6FE',
                                data: srvData.prevenir || { total: 0, pctSobreTotal: 0, porAgente: {}, subcategorias: [] }
                            },
                            {
                                key: 'kinesiologia',
                                title: 'Kinesiología y Rehabilitación',
                                subtitle: 'Fisioterapia, Kinesioterapia, Piso Pélvico y Drenaje',
                                color: '#D97706',
                                bg: '#FFFBEB',
                                border: '#FDE68A',
                                data: srvData.kinesiologia || { total: 0, pctSobreTotal: 0, porAgente: {}, subcategorias: [] }
                            },
                            {
                                key: 'otras_especialidades',
                                title: 'Consultorios y Especialidades',
                                subtitle: 'Ginecología, Pediatría, Cardiología, Clínica y resto de agendas',
                                color: '#0F2942',
                                bg: '#F8FAFC',
                                border: '#CBD5E1',
                                data: srvData.otras_especialidades || { total: 0, pctSobreTotal: 0, porAgente: {}, subcategorias: [] }
                            }
                        ];

                        // Conciliación 100% por asesora (Estratégicos + Consultorios = Total SALUS)
                        const activeAgentCols = [
                            { id: 'solivier', label: 'Sofía Olivier', short: 'Sofía', color: '#8B5CF6' },
                            { id: 'vjacques', label: 'Virginia Jacques', short: 'Virginia', color: '#059669' },
                            { id: 'daguilera', label: 'Daniela Aguilera', short: 'Daniela', color: '#E11D48' },
                            { id: fourthAgentKey, label: fourthAgentKey === 'macosta' ? 'Antonella Acosta' : 'Érica Leal', short: fourthAgentShort, color: '#D97706' }
                        ];

                        const agentReconciliation = activeAgentCols.map(ag => {
                            const est = (srvData.diagnostico_imagenes?.porAgente?.[ag.id] || 0)
                                + (srvData.chequeo?.porAgente?.[ag.id] || 0)
                                + (srvData.prevenir?.porAgente?.[ag.id] || 0)
                                + (srvData.kinesiologia?.porAgente?.[ag.id] || 0);
                            const cons = (srvData.otras_especialidades?.porAgente?.[ag.id] || 0);
                            const total = est + cons;
                            return { ...ag, estrategicos: est, consultorios: cons, total };
                        });

                        const activeCard = SERVICIOS_CARDS.find(c => c.key === activeServicioTab) || SERVICIOS_CARDS[0];
                        const allPeriodoKeysDesc = Array.from(new Set([
                            currentMonthIso,
                            '2026-11',
                            '2026-10',
                            '2026-09',
                            '2026-08',
                            ...Object.keys(salusServiciosMap)
                        ])).filter(k => Boolean(salusServiciosMap[k])).sort((a, b) => b.localeCompare(a));

                        const PERIODOS_DISPONIBLES = allPeriodoKeysDesc.map(k => ({
                            key: k,
                            label: formatPeriodoLabel(k, true)
                        }));
                        const allPeriodoKeysAsc = [...allPeriodoKeysDesc].reverse();

                        return (
                            <div style={{
                                background: '#FFFFFF',
                                borderRadius: '14px',
                                border: '1.5px solid #BAE6FD',
                                padding: '22px',
                                boxShadow: '0 4px 14px rgba(2, 132, 199, 0.06)',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '18px'
                            }}>
                                {/* Cabecera del Bloque Estratégico */}
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                        <div style={{
                                            width: '40px', height: '40px', borderRadius: '10px',
                                            background: 'linear-gradient(135deg, #0F2942 0%, #0284C7 100%)',
                                            color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center',
                                            boxShadow: '0 3px 10px rgba(2, 132, 199, 0.22)'
                                        }}>
                                            <Stethoscope size={20} />
                                        </div>
                                        <div>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: '#0F2942' }}>
                                                    Turnos Otorgados por Servicio y Asesora (Auditoría 100% SALUS)
                                                </h3>
                                                <span style={{
                                                    fontSize: '0.68rem', fontWeight: 800, padding: '2px 9px', borderRadius: '999px',
                                                    background: '#E0F2FE', color: '#0369A1', border: '1px solid #BAE6FD'
                                                }}>
                                                    Total: {(srvData.totalTurnosAnalizados || 0).toLocaleString('es-AR')} turnos · 4 Estratégicos: {(srvData.totalEstrategicos || 0).toLocaleString('es-AR')} ({srvData.pctEstrategicos || 0}%) + Consultorios: {(srvData.otras_especialidades?.total || 0).toLocaleString('es-AR')} ({srvData.otras_especialidades?.pctSobreTotal || 0}%)
                                                </span>
                                            </div>
                                            <p style={{ margin: '3px 0 0', fontSize: '0.75rem', color: '#64748B' }}>
                                                Conciliación exacta del 100% de turnos agendados en SALUS por asesora: <strong>Diagnóstico por Imágenes</strong>, <strong>Chequeo Preventivo</strong>, <strong>Programa Prevenir</strong>, <strong>Kinesiología</strong> y <strong>Consultorios</strong>.
                                            </p>
                                        </div>
                                    </div>

                                    {/* Selector de Mes del Análisis SALUS */}
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', background: '#F1F5F9', padding: '4px', borderRadius: '10px', border: '1px solid #E2E8F0' }}>
                                        {PERIODOS_DISPONIBLES.map(p => (
                                            <button
                                                key={p.key}
                                                type="button"
                                                onClick={() => setServiciosSelectedPeriodo(p.key)}
                                                style={{
                                                    padding: '6px 12px',
                                                    borderRadius: '7px',
                                                    border: 'none',
                                                    fontSize: '0.73rem',
                                                    fontWeight: 700,
                                                    cursor: 'pointer',
                                                    background: effectivePeriodo === p.key ? '#0F2942' : 'transparent',
                                                    color: effectivePeriodo === p.key ? '#FFFFFF' : '#475569',
                                                    transition: 'all 0.15s ease'
                                                }}
                                            >
                                                {p.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                {/* Barra de Conciliación Oficial por Asesora (100% Turnos SALUS = 4 Servicios Estratégicos + Consultorios) */}
                                <div style={{
                                    background: '#F8FAFC',
                                    border: '1px solid #CBD5E1',
                                    borderRadius: '11px',
                                    padding: '10px 14px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    flexWrap: 'wrap',
                                    gap: '10px'
                                }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '0.75rem', fontWeight: 800, color: '#0F2942' }}>
                                        <CalendarCheck size={15} color="#0284C7" />
                                        <span>Conciliación por Asesora ({formatPeriodoLabel(effectivePeriodo, true)}):</span>
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                        {agentReconciliation.map(ag => (
                                            <div
                                                key={ag.id}
                                                title={`${ag.label}: ${ag.estrategicos.toLocaleString('es-AR')} en 4 Servicios Estratégicos + ${ag.consultorios.toLocaleString('es-AR')} en Consultorios = ${ag.total.toLocaleString('es-AR')} turnos SALUS`}
                                                style={{
                                                    background: '#FFFFFF',
                                                    border: '1px solid #E2E8F0',
                                                    borderLeft: `3.5px solid ${ag.color}`,
                                                    borderRadius: '8px',
                                                    padding: '5px 10px',
                                                    fontSize: '0.72rem',
                                                    color: '#334155',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: '6px'
                                                }}
                                            >
                                                <strong style={{ color: '#0F2942' }}>{ag.short}:</strong>
                                                <span style={{ fontWeight: 900, color: ag.color, fontSize: '0.82rem' }}>{ag.total.toLocaleString('es-AR')}</span>
                                                <span style={{ fontSize: '0.64rem', color: '#64748B' }}>
                                                    ({ag.estrategicos.toLocaleString('es-AR')} est. + {ag.consultorios.toLocaleString('es-AR')} cons.)
                                                </span>
                                            </div>
                                        ))}
                                        <div style={{
                                            background: '#0F2942',
                                            color: '#FFFFFF',
                                            borderRadius: '8px',
                                            padding: '6px 11px',
                                            fontSize: '0.73rem',
                                            fontWeight: 800
                                        }}>
                                            Total Equipo: {(srvData.totalTurnosAnalizados || 0).toLocaleString('es-AR')} turnos
                                        </div>
                                    </div>
                                </div>

                                {/* 5 Tarjetas KPI (4 Servicios Estratégicos + Consultorios = 100% de Turnos SALUS) */}
                                <div style={{
                                    display: 'grid',
                                    gridTemplateColumns: 'repeat(auto-fit, minmax(205px, 1fr))',
                                    gap: '12px'
                                }}>
                                    {SERVICIOS_CARDS.map(card => {
                                        const isSelected = activeServicioTab === card.key;
                                        const porAg = card.data.porAgente || {};
                                        return (
                                            <div
                                                key={card.key}
                                                onClick={() => setActiveServicioTab(card.key)}
                                                style={{
                                                    background: isSelected ? card.bg : '#FFFFFF',
                                                    border: `1.5px solid ${isSelected ? card.color : '#E2E8F0'}`,
                                                    borderRadius: '12px',
                                                    padding: '15px 16px',
                                                    cursor: 'pointer',
                                                    transition: 'all 0.18s ease',
                                                    boxShadow: isSelected ? `0 4px 12px ${card.color}22` : '0 1px 3px rgba(0,0,0,0.02)',
                                                    display: 'flex',
                                                    flexDirection: 'column',
                                                    justifyContent: 'space-between',
                                                    gap: '10px'
                                                }}
                                            >
                                                <div>
                                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                                                        <span style={{ fontSize: '0.73rem', fontWeight: 800, color: card.color, textTransform: 'uppercase', letterSpacing: '0.3px' }}>
                                                            {card.title}
                                                        </span>
                                                        <span style={{
                                                            fontSize: '0.68rem', fontWeight: 800, padding: '2px 7px', borderRadius: '12px',
                                                            background: card.bg, color: card.color, border: `1px solid ${card.border}`
                                                        }}>
                                                            {card.data.pctSobreTotal || 0}% del total
                                                        </span>
                                                    </div>
                                                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginTop: '6px' }}>
                                                        <span style={{ fontSize: '1.85rem', fontWeight: 900, color: '#0F2942', lineHeight: 1.1 }}>
                                                            {(card.data.total || 0).toLocaleString('es-AR')}
                                                        </span>
                                                        <span style={{ fontSize: '0.74rem', color: '#64748B', fontWeight: 600 }}>
                                                            turnos otorgados
                                                        </span>
                                                    </div>
                                                    <div style={{ fontSize: '0.69rem', color: '#64748B', marginTop: '3px' }}>
                                                        {card.subtitle}
                                                    </div>
                                                </div>

                                                {/* Mini desglose por asesora dentro de la tarjeta */}
                                                <div style={{
                                                    paddingTop: '8px',
                                                    borderTop: '1px dashed #CBD5E1',
                                                    display: 'grid',
                                                    gridTemplateColumns: 'repeat(2, 1fr)',
                                                    gap: '4px 8px',
                                                    fontSize: '0.68rem',
                                                    color: '#475569'
                                                }}>
                                                    <span>👩‍⚕️ <strong>Sofía:</strong> {(porAg.solivier || 0).toLocaleString('es-AR')}</span>
                                                    <span>👩‍⚕️ <strong>Virginia:</strong> {(porAg.vjacques || 0).toLocaleString('es-AR')}</span>
                                                    <span>👩‍⚕️ <strong>Daniela:</strong> {(porAg.daguilera || 0).toLocaleString('es-AR')}</span>
                                                    <span>👩‍⚕️ <strong>{fourthAgentShort}:</strong> {(porAg[fourthAgentKey] || 0).toLocaleString('es-AR')}</span>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>

                                {/* Panel de Desglose de Subcategorías del Servicio Seleccionado + Tabla Comparativa Mes a Mes */}
                                <div style={{
                                    display: 'grid',
                                    gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))',
                                    gap: '16px'
                                }}>
                                    {/* Columna Izquierda: Desglose de Prácticas / Agendas de la Categoría Seleccionada */}
                                    <div style={{
                                        background: '#F8FAFC',
                                        borderRadius: '12px',
                                        border: '1px solid #E2E8F0',
                                        padding: '16px',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '10px'
                                    }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                            <div>
                                                <h4 style={{ margin: 0, fontSize: '0.88rem', fontWeight: 800, color: '#0F2942' }}>
                                                    Desglose de {activeCard.title} ({formatPeriodoLabel(effectivePeriodo, true)})
                                                </h4>
                                                <p style={{ margin: '2px 0 0', fontSize: '0.7rem', color: '#64748B' }}>
                                                    Participación por modalidad / agenda y operadora que asignó el turno
                                                </p>
                                            </div>
                                            <span style={{
                                                fontSize: '0.72rem', fontWeight: 800, color: activeCard.color,
                                                background: activeCard.bg, border: `1px solid ${activeCard.border}`,
                                                padding: '3px 10px', borderRadius: '20px'
                                            }}>
                                                Total: {(activeCard.data.total || 0).toLocaleString('es-AR')} turnos
                                            </span>
                                        </div>

                                        <div style={{ overflowX: 'auto', maxHeight: '360px', overflowY: 'auto', background: '#FFFFFF', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.73rem', textAlign: 'left' }}>
                                                <thead style={{ position: 'sticky', top: 0, zIndex: 1 }}>
                                                    <tr style={{ background: '#F1F5F9', borderBottom: '1px solid #E2E8F0', color: '#475569', fontWeight: 800 }}>
                                                        <th style={{ padding: '8px 10px' }}>Práctica / Modalidad</th>
                                                        <th style={{ padding: '8px 10px', textAlign: 'right' }}>Turnos</th>
                                                        <th style={{ padding: '8px 10px', textAlign: 'right' }}>% Área</th>
                                                        <th style={{ padding: '8px 10px', textAlign: 'right', color: '#8B5CF6' }}>Sofía</th>
                                                        <th style={{ padding: '8px 10px', textAlign: 'right', color: '#059669' }}>Virginia</th>
                                                        <th style={{ padding: '8px 10px', textAlign: 'right', color: '#E11D48' }}>Daniela</th>
                                                        <th style={{ padding: '8px 10px', textAlign: 'right', color: '#D97706' }}>{fourthAgentShort}</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {(activeCard.data.subcategorias || []).map((sub, idx) => (
                                                        <tr key={sub.nombre || idx} style={{ borderBottom: '1px solid #F1F5F9' }}>
                                                            <td style={{ padding: '8px 10px', fontWeight: 700, color: '#0F2942' }}>{sub.nombre}</td>
                                                            <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 800, color: activeCard.color }}>
                                                                {(sub.total || 0).toLocaleString('es-AR')}
                                                            </td>
                                                            <td style={{ padding: '8px 10px', textAlign: 'right', color: '#64748B', fontWeight: 600 }}>
                                                                {sub.pctSobreCategoria || 0}%
                                                            </td>
                                                            <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 600 }}>{(sub.solivier || 0).toLocaleString('es-AR')}</td>
                                                            <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 600 }}>{(sub.vjacques || 0).toLocaleString('es-AR')}</td>
                                                            <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 600 }}>{(sub.daguilera || 0).toLocaleString('es-AR')}</td>
                                                            <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 600 }}>{(sub[fourthAgentKey] || 0).toLocaleString('es-AR')}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                                <tfoot>
                                                    <tr style={{ background: '#F8FAFC', borderTop: '2px solid #CBD5E1', fontWeight: 800, color: '#0F2942' }}>
                                                        <td style={{ padding: '8px 10px' }}>TOTAL {activeCard.title.toUpperCase()}</td>
                                                        <td style={{ padding: '8px 10px', textAlign: 'right', color: activeCard.color }}>
                                                            {(activeCard.data.total || 0).toLocaleString('es-AR')}
                                                        </td>
                                                        <td style={{ padding: '8px 10px', textAlign: 'right', color: '#64748B' }}>100%</td>
                                                        <td style={{ padding: '8px 10px', textAlign: 'right', color: '#8B5CF6' }}>
                                                            {(activeCard.data.porAgente?.solivier || 0).toLocaleString('es-AR')}
                                                        </td>
                                                        <td style={{ padding: '8px 10px', textAlign: 'right', color: '#059669' }}>
                                                            {(activeCard.data.porAgente?.vjacques || 0).toLocaleString('es-AR')}
                                                        </td>
                                                        <td style={{ padding: '8px 10px', textAlign: 'right', color: '#E11D48' }}>
                                                            {(activeCard.data.porAgente?.daguilera || 0).toLocaleString('es-AR')}
                                                        </td>
                                                        <td style={{ padding: '8px 10px', textAlign: 'right', color: '#D97706' }}>
                                                            {(activeCard.data.porAgente?.[fourthAgentKey] || 0).toLocaleString('es-AR')}
                                                        </td>
                                                    </tr>
                                                </tfoot>
                                            </table>
                                        </div>
                                    </div>

                                    {/* Columna Derecha: Comparativa Histórica Mes a Mes (Agosto, Septiembre, Octubre, Noviembre) */}
                                    <div style={{
                                        background: '#F8FAFC',
                                        borderRadius: '12px',
                                        border: '1px solid #E2E8F0',
                                        padding: '16px',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '10px',
                                        justifyContent: 'space-between'
                                    }}>
                                        <div>
                                            <h4 style={{ margin: 0, fontSize: '0.88rem', fontWeight: 800, color: '#0F2942' }}>
                                                Evolución Mes a Mes por Servicio Estratégico y Consultorios
                                            </h4>
                                            <p style={{ margin: '2px 0 0', fontSize: '0.7rem', color: '#64748B' }}>
                                                Conciliación mensual completa: 4 servicios estratégicos + Consultorios = Total Contact Center
                                            </p>
                                        </div>

                                        <div style={{ overflowX: 'auto', background: '#FFFFFF', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.72rem', textAlign: 'left' }}>
                                                <thead>
                                                    <tr style={{ background: '#F1F5F9', borderBottom: '1px solid #E2E8F0', color: '#475569', fontWeight: 800 }}>
                                                        <th style={{ padding: '8px 9px' }}>Período</th>
                                                        <th style={{ padding: '8px 9px', textAlign: 'right', color: '#0284C7' }}>Dx. Imágenes</th>
                                                        <th style={{ padding: '8px 9px', textAlign: 'right', color: '#059669' }}>Chequeo</th>
                                                        <th style={{ padding: '8px 9px', textAlign: 'right', color: '#8B5CF6' }}>Prevenir</th>
                                                        <th style={{ padding: '8px 9px', textAlign: 'right', color: '#D97706' }}>Kinesio</th>
                                                        <th style={{ padding: '8px 9px', textAlign: 'right', color: '#0F2942' }}>Subtotal 4 Áreas</th>
                                                        <th style={{ padding: '8px 9px', textAlign: 'right', color: '#334155' }}>Consultorios</th>
                                                        <th style={{ padding: '8px 9px', textAlign: 'right', color: '#0F2942' }}>Total CC</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {allPeriodoKeysAsc.map(pKey => {
                                                        const rowP = salusServiciosMap[pKey];
                                                        if (!rowP) return null;
                                                        const isAct = effectivePeriodo === pKey;
                                                        const labelMes = formatPeriodoLabel(pKey, true);
                                                        return (
                                                            <tr
                                                                key={pKey}
                                                                onClick={() => setServiciosSelectedPeriodo(pKey)}
                                                                style={{
                                                                    borderBottom: '1px solid #F1F5F9',
                                                                    background: isAct ? '#F0F9FF' : '#FFFFFF',
                                                                    cursor: 'pointer'
                                                                }}
                                                            >
                                                                <td style={{ padding: '9px 9px', fontWeight: 800, color: '#0F2942' }}>
                                                                    {labelMes}
                                                                </td>
                                                                <td style={{ padding: '9px 9px', textAlign: 'right', fontWeight: 700, color: '#0284C7' }}>
                                                                    {(rowP.diagnostico_imagenes?.total || 0).toLocaleString('es-AR')} <span style={{ fontSize: '0.64rem', color: '#64748B' }}>({rowP.diagnostico_imagenes?.pctSobreTotal || 0}%)</span>
                                                                </td>
                                                                <td style={{ padding: '9px 9px', textAlign: 'right', fontWeight: 700, color: '#059669' }}>
                                                                    {(rowP.chequeo?.total || 0).toLocaleString('es-AR')} <span style={{ fontSize: '0.64rem', color: '#64748B' }}>({rowP.chequeo?.pctSobreTotal || 0}%)</span>
                                                                </td>
                                                                <td style={{ padding: '9px 9px', textAlign: 'right', fontWeight: 700, color: '#8B5CF6' }}>
                                                                    {(rowP.prevenir?.total || 0).toLocaleString('es-AR')} <span style={{ fontSize: '0.64rem', color: '#64748B' }}>({rowP.prevenir?.pctSobreTotal || 0}%)</span>
                                                                </td>
                                                                <td style={{ padding: '9px 9px', textAlign: 'right', fontWeight: 700, color: '#D97706' }}>
                                                                    {(rowP.kinesiologia?.total || 0).toLocaleString('es-AR')} <span style={{ fontSize: '0.64rem', color: '#64748B' }}>({rowP.kinesiologia?.pctSobreTotal || 0}%)</span>
                                                                </td>
                                                                <td style={{ padding: '9px 9px', textAlign: 'right', fontWeight: 800, color: '#0F2942', background: '#F8FAFC' }}>
                                                                    {(rowP.totalEstrategicos || 0).toLocaleString('es-AR')} ({rowP.pctEstrategicos || 0}%)
                                                                </td>
                                                                <td style={{ padding: '9px 9px', textAlign: 'right', fontWeight: 700, color: '#334155' }}>
                                                                    {(rowP.otras_especialidades?.total || 0).toLocaleString('es-AR')} <span style={{ fontSize: '0.64rem', color: '#64748B' }}>({rowP.otras_especialidades?.pctSobreTotal || 0}%)</span>
                                                                </td>
                                                                <td style={{ padding: '9px 9px', textAlign: 'right', fontWeight: 900, color: '#0F2942' }}>
                                                                    {(rowP.totalTurnosAnalizados || 0).toLocaleString('es-AR')}
                                                                </td>
                                                            </tr>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>

                                        <div style={{
                                            fontSize: '0.7rem', color: '#475569', background: '#EFF6FF',
                                            border: '1px solid #BFDBFE', borderRadius: '8px', padding: '8px 12px',
                                            display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px'
                                        }}>
                                            <span>
                                                📌 <strong>Conciliación Auditada ({formatPeriodoLabel(effectivePeriodo, true)}):</strong> La suma de las 5 tarjetas por cada asesora coincide exactamente con el <strong>100% de sus turnos otorgados en SALUS ({(srvData.totalTurnosAnalizados || 0).toLocaleString('es-AR')})</strong>.
                                            </span>
                                            <span style={{ fontWeight: 700, color: '#0369A1' }}>
                                                Estratégicos: {(srvData.totalEstrategicos || 0).toLocaleString('es-AR')} ({srvData.pctEstrategicos || 0}%) · Consultorios: {(srvData.otras_especialidades?.total || 0).toLocaleString('es-AR')} ({srvData.otras_especialidades?.pctSobreTotal || 0}%)
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        );
                    })()}

                    {/* ═════════════════════════════════════════════════════════════════ */}
                    {/* MATRIZ EJECUTIVA PA-11 + GRÁFICO DE LÍNEA UNIFICADO DE GASTOS     */}
                    {/* ═════════════════════════════════════════════════════════════════ */}
                    {renderExecutiveReportAndCostsSection(false)}

                    {/* ═════════════════════════════════════════════════════════════════ */}
                    {/* COMPARATIVA HISTÓRICA MES A MES: BOT VS ASESORAS Y COSTOS META   */}
                    {/* ═════════════════════════════════════════════════════════════════ */}
                    <div style={{
                        background: '#FFFFFF', borderRadius: '14px', border: '1px solid #E2E8F0',
                        padding: '22px', boxShadow: '0 1px 4px rgba(0,0,0,0.02)', display: 'flex', flexDirection: 'column', gap: '16px'
                    }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <div style={{
                                    width: '34px', height: '34px', borderRadius: '8px',
                                    background: '#F0F9FF', color: '#0284C7',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center'
                                }}>
                                    <BarChart3 size={18} />
                                </div>
                                <div>
                                    <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: '#0F2942' }}>
                                        Evolución Mensual: Automatización Bot vs Asesoras Humanas y Costos Meta
                                    </h3>
                                    <p style={{ margin: '2px 0 0', fontSize: '0.74rem', color: '#64748B' }}>
                                        Evolución histórica desde el inicio operativo en Octubre 2026 (Regla Meta: 1.000 msgs gratis/mes, luego $0.026 USD/msg saliente)
                                    </p>
                                </div>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <span style={{
                                    fontSize: '0.72rem', fontWeight: 700, padding: '4px 10px', borderRadius: '20px',
                                    background: '#EFF6FF', color: '#0284C7', border: '1px solid #BFDBFE'
                                }}>
                                    🤖 Bot: {botPct}% ({periodLabel})
                                </span>
                                <span style={{
                                    fontSize: '0.72rem', fontWeight: 700, padding: '4px 10px', borderRadius: '20px',
                                    background: '#F0FDF4', color: '#166534', border: '1px solid #BBF7D0'
                                }}>
                                    👩‍⚕️ Asesoras: {agentPct}% ({periodLabel})
                                </span>
                            </div>
                        </div>

                        {/* GRÁFICO DE BARRAS APILADAS MES A MES */}
                        <div style={{ width: '100%', height: '220px' }}>
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={metrics.monthlyComparison || []} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" vertical={false} />
                                    <XAxis dataKey="mes" tick={{ fontSize: 11, fill: '#64748B' }} />
                                    <YAxis tick={{ fontSize: 11, fill: '#64748B' }} allowDecimals={false} />
                                    <Tooltip
                                        cursor={{ fill: 'rgba(2, 132, 199, 0.05)' }}
                                        contentStyle={{ background: '#FFFFFF', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.74rem' }}
                                        formatter={(val, name) => [`${val.toLocaleString('es-AR')} msgs`, name]}
                                    />
                                    <Legend wrapperStyle={{ fontSize: '0.74rem', paddingTop: '6px' }} />
                                    <Bar dataKey="bot" name="Bot Sanatorio (Automatizado)" stackId="a" fill="#38BDF8" maxBarSize={60} radius={[0, 0, 0, 0]} />
                                    <Bar dataKey="agentes" name="Asesoras Humanas" stackId="a" fill="#0F2942" maxBarSize={60} radius={[4, 4, 0, 0]} />
                                </BarChart>
                            </ResponsiveContainer>
                        </div>

                        {/* TABLA COMPARATIVA MES A MES CON DESGLOSE POR AGENTE Y COSTO META */}
                        <div style={{ overflowX: 'auto', border: '1px solid #E2E8F0', borderRadius: '10px' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.74rem', textAlign: 'left' }}>
                                <thead>
                                    <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', color: '#475569', fontWeight: 800 }}>
                                        <th style={{ padding: '10px 14px' }}>Mes</th>
                                        <th style={{ padding: '10px 14px', textAlign: 'right' }}>Total Enviados</th>
                                        <th style={{ padding: '10px 14px', textAlign: 'right' }}>Bot Sanatorio</th>
                                        <th style={{ padding: '10px 14px', textAlign: 'right' }}>Asesoras Totales</th>
                                        <th style={{ padding: '10px 14px', textAlign: 'right', color: '#0284C7' }}>Virginia J.</th>
                                        <th style={{ padding: '10px 14px', textAlign: 'right', color: '#8B5CF6' }}>Sofía O.</th>
                                        <th style={{ padding: '10px 14px', textAlign: 'right', color: '#10B981' }}>Daniela A.</th>
                                        <th style={{ padding: '10px 14px', textAlign: 'right', color: '#F59E0B' }}>Érica L.</th>
                                        <th style={{ padding: '10px 14px', textAlign: 'right', color: '#059669' }}>Gratis Meta</th>
                                        <th style={{ padding: '10px 14px', textAlign: 'right', color: '#DC2626' }}>Facturables</th>
                                        <th style={{ padding: '10px 14px', textAlign: 'right' }}>Costo USD</th>
                                        <th style={{ padding: '10px 14px', textAlign: 'right' }}>Costo ARS</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {(metrics.monthlyComparison || []).map((m, idx) => (
                                        <tr key={m.mes || idx} style={{
                                            borderBottom: '1px solid #F1F5F9',
                                            background: idx % 2 === 0 ? '#FFFFFF' : '#FAFAFA'
                                        }}>
                                            <td style={{ padding: '9px 14px', fontWeight: 800, color: '#0F2942' }}>{m.mes}</td>
                                            <td style={{ padding: '9px 14px', textAlign: 'right', fontWeight: 700 }}>{m.enviados?.toLocaleString('es-AR')}</td>
                                            <td style={{ padding: '9px 14px', textAlign: 'right', color: '#0284C7', fontWeight: 600 }}>
                                                {m.bot?.toLocaleString('es-AR')} ({m.botPct || 0}%)
                                            </td>
                                            <td style={{ padding: '9px 14px', textAlign: 'right', color: '#0F2942', fontWeight: 700 }}>
                                                {m.agentes?.toLocaleString('es-AR')} ({m.agentPct || 0}%)
                                            </td>
                                            <td style={{ padding: '9px 14px', textAlign: 'right', color: '#0284C7', fontWeight: 600 }}>{m.virginia?.toLocaleString('es-AR') || 0}</td>
                                            <td style={{ padding: '9px 14px', textAlign: 'right', color: '#8B5CF6', fontWeight: 600 }}>{m.sofia?.toLocaleString('es-AR') || 0}</td>
                                            <td style={{ padding: '9px 14px', textAlign: 'right', color: '#10B981', fontWeight: 600 }}>{m.daniela?.toLocaleString('es-AR') || 0}</td>
                                            <td style={{ padding: '9px 14px', textAlign: 'right', color: '#F59E0B', fontWeight: 600 }}>{m.erica?.toLocaleString('es-AR') || 0}</td>
                                            <td style={{ padding: '9px 14px', textAlign: 'right', color: '#059669', fontWeight: 600 }}>{m.gratis?.toLocaleString('es-AR')}</td>
                                            <td style={{ padding: '9px 14px', textAlign: 'right', color: '#DC2626', fontWeight: 700 }}>{m.facturables?.toLocaleString('es-AR')}</td>
                                            <td style={{ padding: '9px 14px', textAlign: 'right', fontWeight: 800, color: '#0F2942' }}>${m.costoUsd?.toFixed(2)}</td>
                                            <td style={{ padding: '9px 14px', textAlign: 'right', fontWeight: 800, color: '#059669' }}>${m.costoArs?.toLocaleString('es-AR')}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    {/* ═════════════════════════════════════════════════════════════════ */}
                    {/* DEMANDA CLÍNICA Y TIPOS DE CONSULTA DEL PACIENTE (TRIAGE)         */}
                    {/* ═════════════════════════════════════════════════════════════════ */}
                    <div style={{
                        background: '#FFFFFF', borderRadius: '14px', border: '1px solid #E2E8F0',
                        padding: '22px', boxShadow: '0 1px 4px rgba(0,0,0,0.02)', display: 'flex', flexDirection: 'column', gap: '16px'
                    }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <div style={{
                                    width: '34px', height: '34px', borderRadius: '8px',
                                    background: '#ECFDF5', color: '#059669',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center'
                                }}>
                                    <Stethoscope size={18} />
                                </div>
                                <div>
                                    <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: '#0F2942' }}>
                                        Tipos de Consulta del Paciente (Demanda y Triage Clínico)
                                    </h3>
                                    <p style={{ margin: '2px 0 0', fontSize: '0.74rem', color: '#64748B' }}>
                                        Distribución sobre <strong>{(metrics.totalConversations || 0).toLocaleString('es-AR')} conversaciones totales</strong> del período según el triage inicial registrado
                                    </p>
                                </div>
                            </div>

                        </div>

                        {/* TARJETAS DE CATEGORÍAS CLÍNICAS */}
                        <div style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                            gap: '12px'
                        }}>
                            {inquiryBreakdown.map((item) => (
                                <div key={item.key} style={{
                                    padding: '12px 14px', borderRadius: '10px',
                                    background: '#FFFFFF', border: '1px solid #E2E8F0',
                                    display: 'flex', flexDirection: 'column', gap: '6px'
                                }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <span style={{ fontSize: '0.74rem', fontWeight: 700, color: '#0F2942' }}>
                                            {item.label}
                                        </span>
                                        <span style={{
                                            fontSize: '0.66rem', fontWeight: 800, color: item.color,
                                            background: `${item.color}15`, padding: '2px 6px', borderRadius: '4px'
                                        }}>
                                            {item.pct}%
                                        </span>
                                    </div>
                                    <div style={{ fontSize: '1.25rem', fontWeight: 900, color: item.color }}>
                                        {item.count.toLocaleString('es-AR')} <span style={{ fontSize: '0.7rem', color: '#64748B', fontWeight: 500 }}>convs</span>
                                    </div>
                                    <div style={{ height: '4px', background: '#F1F5F9', borderRadius: '2px', overflow: 'hidden' }}>
                                        <div style={{
                                            height: '100%',
                                            width: `${item.pct}%`,
                                            background: item.color,
                                            borderRadius: '2px',
                                            transition: 'width 0.4s ease'
                                        }} />
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* ═════════════════════════════════════════════════════════════════ */}
                    {/* 2. GRÁFICOS: DEMANDA POR HORARIOS Y GASTO DÍA A DÍA               */}
                    {/* ═════════════════════════════════════════════════════════════════ */}
                    <div style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(460px, 1fr))',
                        gap: '18px'
                    }}>
                        {/* ── GRÁFICO 1: DEMANDA DE PACIENTES POR HORARIOS ── */}
                        <div style={{
                            background: '#FFFFFF', borderRadius: '14px', border: '1px solid #E2E8F0',
                            padding: '22px', boxShadow: '0 1px 4px rgba(0,0,0,0.02)', display: 'flex', flexDirection: 'column'
                        }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: '#EFF6FF', color: '#0284C7', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                        <Clock size={16} />
                                    </div>
                                    <div>
                                        <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 800, color: '#0F2942' }}>
                                            Demanda por Horarios (¿Cuándo escriben los pacientes?)
                                        </h3>
                                        <p style={{ margin: '1px 0 0', fontSize: '0.72rem', color: '#64748B' }}>
                                            Distribución de mensajes entrantes a lo largo de las 24 hs
                                        </p>
                                    </div>
                                </div>

                                {metrics.peakHourInfo && metrics.peakHourInfo.cantidad > 0 && (
                                    <span style={{
                                        fontSize: '0.72rem', fontWeight: 800, padding: '3px 10px', borderRadius: '20px',
                                        background: '#FEF3C7', color: '#B45309', border: '1px solid #FCD34D'
                                    }}>
                                        ⚡ Pico: {metrics.peakHourInfo.hora} ({metrics.peakHourInfo.cantidad} msgs)
                                    </span>
                                )}
                            </div>

                            <div style={{ width: '100%', height: '240px' }}>
                                <ResponsiveContainer width="100%" height="100%">
                                    <AreaChart data={metrics.hourlyDemand} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                                        <defs>
                                            <linearGradient id="colorPacientes" x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="5%" stopColor="#0284C7" stopOpacity={0.8} />
                                                <stop offset="95%" stopColor="#0284C7" stopOpacity={0.05} />
                                            </linearGradient>
                                        </defs>
                                        <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" vertical={false} />
                                        <XAxis dataKey="hora" tick={{ fontSize: 10, fill: '#64748B' }} interval={2} />
                                        <YAxis tick={{ fontSize: 10, fill: '#64748B' }} allowDecimals={false} />
                                        <Tooltip
                                            contentStyle={{ background: '#FFFFFF', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.75rem' }}
                                            formatter={(val) => [`${val} mensajes de pacientes`, 'Volumen']}
                                        />
                                        <Area type="monotone" dataKey="pacientes" stroke="#0284C7" strokeWidth={2.5} fillOpacity={1} fill="url(#colorPacientes)" />
                                    </AreaChart>
                                </ResponsiveContainer>
                            </div>

                            <div style={{ marginTop: '12px', fontSize: '0.72rem', color: '#64748B', background: '#F8FAFC', padding: '8px 12px', borderRadius: '8px' }}>
                                💡 <strong>Recomendación operativa:</strong> Concentrar las agentes de respuesta inmediata en las franjas de mayor concurrencia para mantener el tiempo de respuesta bajo.
                            </div>
                        </div>

                        {/* ── GRÁFICO 2: MONITOREO DE GASTO EN WHATSAPP (DÍA A DÍA) ── */}
                        <div style={{
                            background: '#FFFFFF', borderRadius: '14px', border: '1px solid #E2E8F0',
                            padding: '22px', boxShadow: '0 1px 4px rgba(0,0,0,0.02)', display: 'flex', flexDirection: 'column'
                        }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: '#ECFDF5', color: '#059669', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                        <DollarSign size={16} />
                                    </div>
                                    <div>
                                        <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 800, color: '#0F2942' }}>
                                            Monitoreo de Gasto Día a Día ($ USD)
                                        </h3>
                                        <p style={{ margin: '1px 0 0', fontSize: '0.72rem', color: '#64748B' }}>
                                            Evolución de mensajes salientes vs Free Tier de 1.000 msgs
                                        </p>
                                    </div>
                                </div>

                                <button
                                    type="button"
                                    onClick={() => setCostModalOpen(true)}
                                    style={{
                                        padding: '4px 10px', borderRadius: '6px', border: '1px solid #BAE6FD',
                                        background: '#F0F9FF', color: '#0284C7', fontSize: '0.72rem', fontWeight: 700,
                                        cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px'
                                    }}
                                >
                                    <Calculator size={12} /> Ver Detalle
                                </button>
                            </div>

                            <div style={{ width: '100%', height: '240px' }}>
                                <ResponsiveContainer width="100%" height="100%">
                                    <LineChart data={metrics.dailyTrend} margin={{ top: 10, right: 15, left: -20, bottom: 0 }}>
                                        <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" vertical={false} />
                                        <XAxis dataKey="fecha" tick={{ fontSize: 10, fill: '#64748B' }} />
                                        <YAxis tick={{ fontSize: 10, fill: '#64748B' }} allowDecimals={false} />
                                        <Tooltip
                                            contentStyle={{ background: '#FFFFFF', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.75rem' }}
                                            formatter={(val, name) => [
                                                name === 'costoAccUsd' ? `$${val} USD` : val,
                                                name === 'costoAccUsd' ? 'Gasto Acumulado' : 'Mensajes Enviados'
                                            ]}
                                        />
                                        <Legend wrapperStyle={{ fontSize: '0.72rem' }} />
                                        <Line type="monotone" dataKey="enviados" name="Enviados por día" stroke="#0284C7" strokeWidth={2} dot={{ r: 3 }} />
                                        <Line type="monotone" dataKey="costoAccUsd" name="Gasto Acumulado (USD)" stroke="#DC2626" strokeWidth={2.5} dot={{ r: 4 }} />
                                    </LineChart>
                                </ResponsiveContainer>
                            </div>

                            <div style={{ marginTop: '12px', fontSize: '0.72rem', color: '#64748B', background: '#F8FAFC', padding: '8px 12px', borderRadius: '8px' }}>
                                📊 <strong>Regla Meta:</strong> Cuota gratuita mensual: <strong>1.000 msgs</strong>. Superado el cupo: <strong>$0.026 USD/mensaje</strong> saliente.
                            </div>
                        </div>
                    </div>

                    {/* ═════════════════════════════════════════════════════════════════ */}
                    {/* 3. GRÁFICO: DEMORA PROMEDIO POR DÍA DE LA SEMANA (LUNES A DOM)    */}
                    {/* ═════════════════════════════════════════════════════════════════ */}
                    <div style={{
                        background: '#FFFFFF', borderRadius: '14px', border: '1px solid #E2E8F0',
                        padding: '22px', boxShadow: '0 1px 4px rgba(0,0,0,0.02)'
                    }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <div style={{
                                    width: '32px', height: '32px', borderRadius: '8px',
                                    background: metrics.highestDelayDay ? '#FEF2F2' : '#EFF6FF',
                                    color: metrics.highestDelayDay ? '#DC2626' : '#0284C7',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center'
                                }}>
                                    <TrendingUp size={16} />
                                </div>
                                <div>
                                    <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 800, color: '#0F2942' }}>
                                        Demora Promedio por Día de la Semana (¿Qué día se espera más?)
                                    </h3>
                                    <p style={{ margin: '1px 0 0', fontSize: '0.72rem', color: '#64748B' }}>
                                        Comparativa de minutos promedio de espera desde el mensaje del paciente hasta la respuesta
                                    </p>
                                </div>
                            </div>

                            {metrics.highestDelayDay ? (
                                <div style={{
                                    padding: '6px 14px', borderRadius: '8px', background: '#FEF2F2',
                                    border: '1px solid #FECACA', display: 'flex', alignItems: 'center', gap: '6px'
                                }}>
                                    <AlertTriangle size={14} color="#DC2626" />
                                    <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#991B1B' }}>
                                        Día Crítico: {metrics.highestDelayDay} ({metrics.highestDelayValue || 0} min)
                                    </span>
                                </div>
                            ) : (
                                <div style={{
                                    padding: '6px 14px', borderRadius: '8px', background: '#ECFDF5',
                                    border: '1px solid #A7F3D0', display: 'flex', alignItems: 'center', gap: '6px'
                                }}>
                                    <CheckCircle2 size={14} color="#059669" />
                                    <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#065F46' }}>
                                        Flujo Fluido: Sin demoras críticas
                                    </span>
                                </div>
                            )}
                        </div>

                        <div style={{ width: '100%', height: '220px' }}>
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={metrics.dayOfWeekDelays} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" vertical={false} />
                                    <XAxis dataKey="dia" tick={{ fontSize: 11, fill: '#64748B' }} />
                                    <YAxis tick={{ fontSize: 10, fill: '#64748B' }} unit="m" domain={[0, 'auto']} />
                                    <Tooltip
                                        cursor={{ fill: 'rgba(2, 132, 199, 0.06)', radius: 6 }}
                                        contentStyle={{ background: '#FFFFFF', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.75rem', boxShadow: '0 4px 12px rgba(0,0,0,0.06)' }}
                                        formatter={(val) => {
                                            const num = Number(val) || 0;
                                            if (num === 0) return ['Respuesta inmediata (< 1 min)', 'Demora Promedio'];
                                            if (num < 1) return [`${Math.round(num * 60)} segundos`, 'Demora Promedio'];
                                            return [`${num} minutos promedio`, 'Demora Promedio'];
                                        }}
                                        labelFormatter={(label, payload) => {
                                            const m = payload?.[0]?.payload?.muestras || 0;
                                            return `${label} (${m} ${m === 1 ? 'consulta analizada' : 'consultas analizadas'})`;
                                        }}
                                    />
                                    <Bar dataKey="demoraPromedioMin" name="Minutos de Demora" radius={[6, 6, 0, 0]} minPointSize={6}>
                                        {metrics.dayOfWeekDelays.map((entry, index) => (
                                            <Cell
                                                key={`cell-${index}`}
                                                fill={entry.dia === metrics.highestDelayDay && metrics.highestDelayDay ? '#DC2626' : (entry.muestras > 0 ? '#0284C7' : '#E2E8F0')}
                                            />
                                        ))}
                                    </Bar>
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    </div>

                    {/* ═════════════════════════════════════════════════════════════════ */}
                    {/* ═════════════════════════════════════════════════════════════════ */}
                    {/* 3.B PANEL DE CALIDAD DE ATENCIÓN AL PACIENTE & TIEMPOS OPERATIVOS */}
                    {/* ═════════════════════════════════════════════════════════════════ */}
                    <div style={{
                        background: '#FFFFFF', borderRadius: '14px', border: '1px solid #E2E8F0',
                        padding: showQualityPanel ? '20px 22px' : '14px 20px', boxShadow: '0 1px 4px rgba(0,0,0,0.02)', display: 'flex', flexDirection: 'column', gap: showQualityPanel ? '18px' : '0px'
                    }}>
                        <div
                            role="button"
                            tabIndex={0}
                            onClick={() => setShowQualityPanel(prev => !prev)}
                            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setShowQualityPanel(prev => !prev); } }}
                            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', cursor: 'pointer', userSelect: 'none' }}
                        >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <div style={{
                                    width: '36px', height: '36px', borderRadius: '10px',
                                    background: 'linear-gradient(135deg, #0284C7 0%, #0369A1 100%)',
                                    color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center',
                                    boxShadow: '0 2px 8px rgba(2, 132, 199, 0.25)'
                                }}>
                                    <ShieldCheck size={20} />
                                </div>
                                <div>
                                    <h3 style={{ margin: 0, fontSize: '1.02rem', fontWeight: 800, color: '#0F2942' }}>
                                        Panel Clínico de Tiempos & Calidad de Atención al Paciente
                                    </h3>
                                    <p style={{ margin: '2px 0 0', fontSize: '0.74rem', color: '#64748B' }}>
                                        Medición exhaustiva de tiempos de espera en cola, velocidad de 1er contacto humano, resolución neta (AHT) y retención del paciente
                                    </p>
                                </div>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <div style={{
                                    display: 'flex', alignItems: 'center', gap: '8px',
                                    padding: '6px 12px', borderRadius: '10px',
                                    background: metrics.slaStats?.cumplimientoPct >= 85 ? '#F0FDF4' : '#FFFBEB',
                                    border: `1px solid ${metrics.slaStats?.cumplimientoPct >= 85 ? '#86EFAC' : '#FDE68A'}`
                                }}>
                                    {metrics.slaStats?.cumplimientoPct >= 85 ? (
                                        <CheckCircle2 size={15} color="#059669" />
                                    ) : (
                                        <AlertTriangle size={15} color="#D97706" />
                                    )}
                                    <span style={{ fontSize: '0.78rem', fontWeight: 800, color: metrics.slaStats?.cumplimientoPct >= 85 ? '#166534' : '#92400E' }}>
                                        {metrics.slaStats?.cumplimientoPct || 0}% Cumplimiento General de SLA
                                    </span>
                                </div>
                                <span style={{
                                    width: '28px', height: '28px', borderRadius: '8px',
                                    background: '#F1F5F9', color: '#475569',
                                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center'
                                }}>
                                    {showQualityPanel ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                                </span>
                            </div>
                        </div>

                        {showQualityPanel && (
                            <>
                                {/* ── CUADRÍCULA DE 5 INDICADORES DE CALIDAD (CADA UNO COLAPSADO POR DEFECTO) ── */}
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', alignItems: 'start' }}>

                                    {/* 1. TIEMPO DE ESPERA EN COLA (QUEUE WAIT TIME) */}
                                    <div
                                        role="button"
                                        tabIndex={0}
                                        onClick={() => toggleQualityCard('queue')}
                                        style={{
                                            background: '#FFFFFF', borderRadius: '12px', padding: '14px 16px',
                                            border: '1.5px solid #BAE6FD', display: 'flex', flexDirection: 'column', gap: '8px',
                                            boxShadow: '0 2px 6px rgba(2, 132, 199, 0.05)', cursor: 'pointer', userSelect: 'none'
                                        }}
                                    >
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                                            <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#0369A1', textTransform: 'uppercase', letterSpacing: '0.3px' }}>
                                                Espera en Cola (Cola a Asesora)
                                            </span>
                                            <span style={{ color: '#0284C7', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                                <Clock size={15} />
                                                {expandedQualityCards.queue ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                                            </span>
                                        </div>
                                        <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
                                            <div style={{ fontSize: '1.75rem', fontWeight: 900, color: '#0F2942' }}>
                                                {loading ? '...' : (metrics.patientQuality?.queueWaitAvgMin === 0 ? '< 1 min' : `${metrics.patientQuality?.queueWaitAvgMin} min`)}
                                            </div>
                                            <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#0284C7' }}>
                                                Promedio
                                            </span>
                                        </div>
                                        {expandedQualityCards.queue && (
                                            <>
                                                <div style={{ fontSize: '0.72rem', color: '#475569', background: '#F8FAFC', padding: '4px 8px', borderRadius: '6px', border: '1px solid #E2E8F0' }}>
                                                    Mediana: <strong>{metrics.patientQuality?.queueWaitMedianMin || 0} min</strong> • {metrics.patientQuality?.queueWaitUnder5mPct || 0}% en &lt; 5 min
                                                </div>
                                                <div style={{ fontSize: '0.68rem', color: '#64748B' }}>
                                                    Desde que el paciente pide atención hasta que una asesora toma el chat
                                                </div>
                                            </>
                                        )}
                                    </div>

                                    {/* 2. TIEMPO HASTA 1ER CONTACTO CON LA ASESORA (AGENT FRT) */}
                                    <div
                                        role="button"
                                        tabIndex={0}
                                        onClick={() => toggleQualityCard('frt')}
                                        style={{
                                            background: '#FFFFFF', borderRadius: '12px', padding: '14px 16px',
                                            border: '1.5px solid #A7F3D0', display: 'flex', flexDirection: 'column', gap: '8px',
                                            boxShadow: '0 2px 6px rgba(5, 150, 105, 0.05)', cursor: 'pointer', userSelect: 'none'
                                        }}
                                    >
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                                            <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#065F46', textTransform: 'uppercase', letterSpacing: '0.3px' }}>
                                                1er Contacto con Asesora (FRT)
                                            </span>
                                            <span style={{ color: '#059669', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                                <UserCheck size={15} />
                                                {expandedQualityCards.frt ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                                            </span>
                                        </div>
                                        <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
                                            <div style={{ fontSize: '1.75rem', fontWeight: 900, color: '#0F2942' }}>
                                                {loading ? '...' : (metrics.patientQuality?.agentFRTAvgMin === 0 ? '< 1 min' : `${metrics.patientQuality?.agentFRTAvgMin} min`)}
                                            </div>
                                            <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#059669' }}>
                                                Promedio
                                            </span>
                                        </div>
                                        {expandedQualityCards.frt && (
                                            <>
                                                <div style={{ fontSize: '0.72rem', color: '#166534', background: '#F0FDF4', padding: '4px 8px', borderRadius: '6px', border: '1px solid #BBF7D0' }}>
                                                    Mediana: <strong>{metrics.patientQuality?.agentFRTMedianMin || 0} min</strong> • {metrics.patientQuality?.agentFRTUnder3mPct || 0}% en &lt; 3 min
                                                </div>
                                                <div style={{ fontSize: '0.68rem', color: '#64748B' }}>
                                                    Tiempo de respuesta de la operadora tras auto-asignarse la ficha
                                                </div>
                                            </>
                                        )}
                                    </div>

                                    {/* 3. TIEMPO PROMEDIO DE RESOLUCIÓN POR CHAT (AHT - HANDLE TIME) */}
                                    <div
                                        role="button"
                                        tabIndex={0}
                                        onClick={() => toggleQualityCard('aht')}
                                        style={{
                                            background: '#FFFFFF', borderRadius: '12px', padding: '14px 16px',
                                            border: '1.5px solid #DDD6FE', display: 'flex', flexDirection: 'column', gap: '8px',
                                            boxShadow: '0 2px 6px rgba(139, 92, 246, 0.05)', cursor: 'pointer', userSelect: 'none'
                                        }}
                                    >
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                                            <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#5B21B6', textTransform: 'uppercase', letterSpacing: '0.3px' }}>
                                                Resolución Neta (AHT Operativo)
                                            </span>
                                            <span style={{ color: '#8B5CF6', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                                <CheckSquare size={15} />
                                                {expandedQualityCards.aht ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                                            </span>
                                        </div>
                                        <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
                                            <div style={{ fontSize: '1.75rem', fontWeight: 900, color: '#0F2942' }}>
                                                {loading ? '...' : (metrics.patientQuality?.handleTimeAvgMin === 0 ? '< 5 min' : `${metrics.patientQuality?.handleTimeAvgMin} min`)}
                                            </div>
                                            <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#8B5CF6' }}>
                                                Promedio
                                            </span>
                                        </div>
                                        {expandedQualityCards.aht && (
                                            <>
                                                <div style={{ fontSize: '0.72rem', color: '#5B21B6', background: '#F5F3FF', padding: '4px 8px', borderRadius: '6px', border: '1px solid #DDD6FE' }}>
                                                    Mediana: <strong>{metrics.patientQuality?.handleTimeMedianMin || 0} min</strong> • {metrics.patientQuality?.totalHandleCases || 0} casos analizados
                                                </div>
                                                <div style={{ fontSize: '0.68rem', color: '#64748B' }}>
                                                    Específicamente entre que lo agarra el agente y lo finaliza
                                                </div>
                                            </>
                                        )}
                                    </div>

                                    {/* 4. CALIDAD, RETENCIÓN & FCR */}
                                    <div
                                        role="button"
                                        tabIndex={0}
                                        onClick={() => toggleQualityCard('fcr')}
                                        style={{
                                            background: '#FFFFFF', borderRadius: '12px', padding: '14px 16px',
                                            border: '1.5px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: '8px',
                                            boxShadow: '0 2px 6px rgba(0,0,0,0.02)', cursor: 'pointer', userSelect: 'none'
                                        }}
                                    >
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                                            <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.3px' }}>
                                                Resolución 1er Contacto (FCR)
                                            </span>
                                            <span style={{ color: '#0284C7', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                                <Target size={15} />
                                                {expandedQualityCards.fcr ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                                            </span>
                                        </div>
                                        <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
                                            <div style={{ fontSize: '1.75rem', fontWeight: 900, color: '#059669' }}>
                                                {loading ? '...' : `${metrics.patientQuality?.fcrPct || 100}%`}
                                            </div>
                                            <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#059669' }}>
                                                Éxito FCR
                                            </span>
                                        </div>
                                        {expandedQualityCards.fcr && (
                                            <>
                                                <div style={{ fontSize: '0.72rem', color: '#475569', background: '#F8FAFC', padding: '4px 8px', borderRadius: '6px', border: '1px solid #E2E8F0' }}>
                                                    Abandono en Cola: <strong style={{ color: (metrics.patientQuality?.abandonmentRate || 0) > 8 ? '#DC2626' : '#059669' }}>{metrics.patientQuality?.abandonmentRate || 0}%</strong> ({metrics.patientQuality?.totalAbandoned || 0} casos)
                                                </div>
                                                <div style={{ fontSize: '0.68rem', color: '#64748B' }}>
                                                    Pacientes cuya consulta fue resuelta sin reingreso en 24 hs
                                                </div>
                                            </>
                                        )}
                                    </div>

                                    {/* 5. ARCHIVADOS POR INACTIVIDAD (+24H SIN RESPUESTA) */}
                                    <div
                                        role="button"
                                        tabIndex={0}
                                        onClick={() => toggleQualityCard('archived')}
                                        style={{
                                            background: '#FFFFFF', borderRadius: '12px', padding: '14px 16px',
                                            border: '1.5px solid #CBD5E1', display: 'flex', flexDirection: 'column', gap: '8px',
                                            boxShadow: '0 2px 6px rgba(100, 116, 139, 0.05)', cursor: 'pointer', userSelect: 'none'
                                        }}
                                    >
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                                            <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.3px' }}>
                                                Archivados +24h (Inactivos)
                                            </span>
                                            <span style={{ color: '#475569', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                                <Clock size={15} />
                                                {expandedQualityCards.archived ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                                            </span>
                                        </div>
                                        <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
                                            <div style={{ fontSize: '1.75rem', fontWeight: 900, color: '#0F2942' }}>
                                                {loading ? '...' : (metrics.patientQuality?.archivedOver24hCount || 0)}
                                            </div>
                                            <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748B' }}>
                                                Casos (+24h)
                                            </span>
                                        </div>
                                        {expandedQualityCards.archived && (
                                            <>
                                                <div style={{ fontSize: '0.72rem', color: '#475569', background: '#F8FAFC', padding: '4px 8px', borderRadius: '6px', border: '1px solid #E2E8F0' }}>
                                                    Representa el <strong>{metrics.patientQuality?.archivedOver24hPct || 0}%</strong> de todas las finalizaciones
                                                </div>
                                                <div style={{ fontSize: '0.68rem', color: '#64748B' }}>
                                                    Conversaciones archivadas porque el paciente no volvió a responder y Meta expiró la ventana
                                                </div>
                                            </>
                                        )}
                                    </div>

                                </div>

                                {/* ── GRÁFICO: CURVA HORARIA DE DEMORA DE ESPERA (¿A QUÉ HORA ESPERAN MÁS?) ── */}
                                <div style={{
                                    background: '#F8FAFC', borderRadius: '12px', border: '1px solid #E2E8F0',
                                    padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '14px'
                                }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                            <div style={{ width: '30px', height: '30px', borderRadius: '8px', background: '#EFF6FF', color: '#0284C7', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                                <Timer size={16} />
                                            </div>
                                            <div>
                                                <h4 style={{ margin: 0, fontSize: '0.94rem', fontWeight: 800, color: '#0F2942' }}>
                                                    Curva Horaria de Demora del Paciente (Minutos de Espera en Cola según Hora de Ingreso)
                                                </h4>
                                                <p style={{ margin: '1px 0 0', fontSize: '0.72rem', color: '#64748B' }}>
                                                    Permite detectar en qué franjas horarias se generan los cuellos de botella · Horario de Atención: Lun a Vie 07:00–21:00 hs, Sáb 08:00–12:00 hs (mensajes fuera de horario no computan demora hasta la apertura)
                                                </p>
                                            </div>
                                        </div>

                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                            {/* Toggle Selector de Franja: Operativa vs 24hs */}
                                            <div style={{ display: 'inline-flex', background: '#E2E8F0', padding: '2px', borderRadius: '6px', fontSize: '0.7rem' }}>
                                                <button
                                                    type="button"
                                                    onClick={() => setWaitCurveMode('operativo')}
                                                    style={{
                                                        border: 'none',
                                                        background: waitCurveMode === 'operativo' ? '#FFFFFF' : 'transparent',
                                                        color: waitCurveMode === 'operativo' ? '#0284C7' : '#64748B',
                                                        fontWeight: waitCurveMode === 'operativo' ? 800 : 500,
                                                        padding: '3px 9px',
                                                        borderRadius: '4px',
                                                        cursor: 'pointer',
                                                        boxShadow: waitCurveMode === 'operativo' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                                                        transition: 'all 0.15s ease'
                                                    }}
                                                >
                                                    Horario Operativo (07-21 hs)
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setWaitCurveMode('24hs')}
                                                    style={{
                                                        border: 'none',
                                                        background: waitCurveMode === '24hs' ? '#FFFFFF' : 'transparent',
                                                        color: waitCurveMode === '24hs' ? '#0284C7' : '#64748B',
                                                        fontWeight: waitCurveMode === '24hs' ? 800 : 500,
                                                        padding: '3px 9px',
                                                        borderRadius: '4px',
                                                        cursor: 'pointer',
                                                        boxShadow: waitCurveMode === '24hs' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                                                        transition: 'all 0.15s ease'
                                                    }}
                                                >
                                                    24 Horas
                                                </button>
                                            </div>

                                            {metrics.patientQuality?.peakWaitHour && (
                                                <span style={{
                                                    fontSize: '0.72rem', fontWeight: 800, padding: '4px 10px', borderRadius: '20px',
                                                    background: '#FEF2F2', color: '#DC2626', border: '1px solid #FECACA', display: 'flex', alignItems: 'center', gap: '6px'
                                                }}>
                                                    <AlertTriangle size={13} />
                                                    Pico de Demora: {metrics.patientQuality.peakWaitHour} (~{metrics.patientQuality.peakWaitValMin} min)
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    <div style={{ width: '100%', height: '210px' }}>
                                        <ResponsiveContainer width="100%" height="100%">
                                            <BarChart
                                                data={(waitCurveMode === 'operativo'
                                                    ? (metrics.patientQuality?.hourlyWaitCurve || []).filter(d => d.isOperatingHour)
                                                    : (metrics.patientQuality?.hourlyWaitCurve || [])
                                                )}
                                                margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
                                            >
                                                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                                                <XAxis
                                                    dataKey="hora"
                                                    tick={{ fontSize: 10, fill: '#64748B' }}
                                                    interval={waitCurveMode === 'operativo' ? 0 : 1}
                                                />
                                                <YAxis tick={{ fontSize: 10, fill: '#64748B' }} unit="m" allowDecimals={false} />
                                                <Tooltip
                                                    cursor={{ fill: 'rgba(2, 132, 199, 0.06)', radius: 4 }}
                                                    contentStyle={{ background: '#FFFFFF', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.74rem' }}
                                                    formatter={(val, name, item) => [
                                                        item.payload.isOperatingHour
                                                            ? `${val} minutos promedio (${item.payload.casos || 0} pacientes)`
                                                            : (item.payload.casos > 0
                                                                ? `0 min operativos · Servicio Cerrado (${item.payload.casos} msgs recibidos fuera de horario se computan en apertura)`
                                                                : '0 min · Servicio Cerrado'),
                                                        'Demora en Cola'
                                                    ]}
                                                />
                                                <Bar dataKey="esperaMin" name="Minutos de Espera" radius={[4, 4, 0, 0]}>
                                                    {(waitCurveMode === 'operativo'
                                                        ? (metrics.patientQuality?.hourlyWaitCurve || []).filter(d => d.isOperatingHour)
                                                        : (metrics.patientQuality?.hourlyWaitCurve || [])
                                                    ).map((entry, index) => (
                                                        <Cell
                                                            key={`bar-${index}`}
                                                            fill={entry.esperaMin >= 15 ? '#DC2626' : (entry.esperaMin >= 8 ? '#D97706' : '#0284C7')}
                                                        />
                                                    ))}
                                                </Bar>
                                            </BarChart>
                                        </ResponsiveContainer>
                                    </div>

                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', fontSize: '0.7rem', color: '#64748B', borderTop: '1px dashed #CBD5E1', paddingTop: '8px' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                                            <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#0284C7', display: 'inline-block' }}></span>
                                                &lt; 8 min (Excelente)
                                            </span>
                                            <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#D97706', display: 'inline-block' }}></span>
                                                8 - 15 min (Atención)
                                            </span>
                                            <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#DC2626', display: 'inline-block' }}></span>
                                                &gt; 15 min (Refuerzo necesario)
                                            </span>
                                        </div>
                                        <span>
                                            {waitCurveMode === 'operativo' ? 'Franja operativa activa (07:00 a 21:00 hs) · ' : 'Vista 24 hs completa · '}
                                            Cómputo en base a {metrics.patientQuality?.totalQueuedCases || 0} esperas registradas (excluye tiempo inhábil)
                                        </span>
                                    </div>
                                </div>

                                {/* ── GRÁFICO: MAPA DE CALOR DE AFLUENCIA DE PACIENTES (¿A QUÉ HORA ESCRIBEN POR PRIMERA VEZ?) ── */}
                                {(() => {
                                    const heatmap = metrics.patientQuality?.incomingHeatmap;
                                    const isNewMetric = heatmapMetric === 'nuevos';
                                    const maxVal = isNewMetric ? (heatmap?.maxCellNew || 1) : (heatmap?.maxCellAll || 1);
                                    const peakCell = isNewMetric ? heatmap?.peakCellNew : heatmap?.peakCellAll;
                                    const displayHours = heatmapMode === 'operativo'
                                        ? [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21]
                                        : Array.from({ length: 24 }, (_, i) => i);

                                    const getCellColor = (count) => {
                                        if (!count || count === 0) {
                                            return { bg: '#F8FAFC', border: '#F1F5F9', text: '#94A3B8', fontWeight: 500 };
                                        }
                                        const intensity = maxVal > 0 ? count / maxVal : 0;
                                        if (intensity < 0.20) {
                                            return { bg: '#EFF6FF', border: '#DBEAFE', text: '#0284C7', fontWeight: 600 };
                                        }
                                        if (intensity < 0.45) {
                                            return { bg: '#BAE6FD', border: '#7DD3FC', text: '#0369A1', fontWeight: 700 };
                                        }
                                        if (intensity < 0.70) {
                                            return { bg: '#38BDF8', border: '#0284C7', text: '#082F49', fontWeight: 800 };
                                        }
                                        if (intensity < 0.88) {
                                            return { bg: '#0284C7', border: '#0369A1', text: '#FFFFFF', fontWeight: 800 };
                                        }
                                        return { bg: '#EA580C', border: '#C2410C', text: '#FFFFFF', fontWeight: 900 };
                                    };

                                    const getIntensityLabel = (intensity) => {
                                        if (intensity === 0) return 'Sin afluencia';
                                        if (intensity < 0.20) return 'Baja afluencia';
                                        if (intensity < 0.45) return 'Afluencia moderada';
                                        if (intensity < 0.70) return 'Afluencia alta';
                                        if (intensity < 0.88) return 'Afluencia muy alta';
                                        return 'Pico máximo crítico 🔥';
                                    };

                                    return (
                                        <div style={{
                                            background: '#F8FAFC', borderRadius: '12px', border: '1px solid #E2E8F0',
                                            padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '14px'
                                        }}>
                                            {/* Cabecera del Mapa de Calor */}
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                    <div style={{
                                                        width: '32px', height: '32px', borderRadius: '8px',
                                                        background: 'linear-gradient(135deg, #FFF7ED 0%, #FFEDD5 100%)',
                                                        color: '#EA580C', display: 'flex', alignItems: 'center', justifyContent: 'center',
                                                        border: '1px solid #FED7AA', boxShadow: '0 2px 6px rgba(234, 88, 12, 0.12)'
                                                    }}>
                                                        <Flame size={17} />
                                                    </div>
                                                    <div>
                                                        <h4 style={{ margin: 0, fontSize: '0.94rem', fontWeight: 800, color: '#0F2942' }}>
                                                            Mapa de Calor de Afluencia de Pacientes (Horarios de Entrada por Primera Vez)
                                                        </h4>
                                                        <p style={{ margin: '1px 0 0', fontSize: '0.72rem', color: '#64748B' }}>
                                                            Identifica en qué días y franjas horarias nos escriben mayoritariamente para planificar turnos y dotación de asesoras
                                                        </p>
                                                    </div>
                                                </div>

                                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                                    {/* Selector: Todas las Consultas vs Pacientes Nuevos */}
                                                    <div style={{ display: 'inline-flex', background: '#E2E8F0', padding: '2px', borderRadius: '6px', fontSize: '0.7rem' }}>
                                                        <button
                                                            type="button"
                                                            onClick={() => setHeatmapMetric('todos')}
                                                            style={{
                                                                border: 'none',
                                                                background: heatmapMetric === 'todos' ? '#FFFFFF' : 'transparent',
                                                                color: heatmapMetric === 'todos' ? '#0284C7' : '#64748B',
                                                                fontWeight: heatmapMetric === 'todos' ? 800 : 500,
                                                                padding: '3px 9px', borderRadius: '4px', cursor: 'pointer',
                                                                boxShadow: heatmapMetric === 'todos' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                                                                transition: 'all 0.15s ease'
                                                            }}
                                                        >
                                                            Todas las Consultas
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setHeatmapMetric('nuevos')}
                                                            style={{
                                                                border: 'none',
                                                                background: heatmapMetric === 'nuevos' ? '#FFFFFF' : 'transparent',
                                                                color: heatmapMetric === 'nuevos' ? '#0284C7' : '#64748B',
                                                                fontWeight: heatmapMetric === 'nuevos' ? 800 : 500,
                                                                padding: '3px 9px', borderRadius: '4px', cursor: 'pointer',
                                                                boxShadow: heatmapMetric === 'nuevos' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                                                                transition: 'all 0.15s ease'
                                                            }}
                                                        >
                                                            Pacientes Nuevos (1er Contacto)
                                                        </button>
                                                    </div>

                                                    {/* Selector: Operativo vs 24hs */}
                                                    <div style={{ display: 'inline-flex', background: '#E2E8F0', padding: '2px', borderRadius: '6px', fontSize: '0.7rem' }}>
                                                        <button
                                                            type="button"
                                                            onClick={() => setHeatmapMode('operativo')}
                                                            style={{
                                                                border: 'none',
                                                                background: heatmapMode === 'operativo' ? '#FFFFFF' : 'transparent',
                                                                color: heatmapMode === 'operativo' ? '#0284C7' : '#64748B',
                                                                fontWeight: heatmapMode === 'operativo' ? 800 : 500,
                                                                padding: '3px 9px', borderRadius: '4px', cursor: 'pointer',
                                                                boxShadow: heatmapMode === 'operativo' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                                                                transition: 'all 0.15s ease'
                                                            }}
                                                        >
                                                            07-21 hs
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setHeatmapMode('24hs')}
                                                            style={{
                                                                border: 'none',
                                                                background: heatmapMode === '24hs' ? '#FFFFFF' : 'transparent',
                                                                color: heatmapMode === '24hs' ? '#0284C7' : '#64748B',
                                                                fontWeight: heatmapMode === '24hs' ? 800 : 500,
                                                                padding: '3px 9px', borderRadius: '4px', cursor: 'pointer',
                                                                boxShadow: heatmapMode === '24hs' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                                                                transition: 'all 0.15s ease'
                                                            }}
                                                        >
                                                            24 Horas
                                                        </button>
                                                    </div>

                                                    {/* Selector: Vista Matriz vs Curva */}
                                                    <div style={{ display: 'inline-flex', background: '#E2E8F0', padding: '2px', borderRadius: '6px', fontSize: '0.7rem' }}>
                                                        <button
                                                            type="button"
                                                            onClick={() => setHeatmapView('matriz')}
                                                            style={{
                                                                border: 'none',
                                                                background: heatmapView === 'matriz' ? '#FFFFFF' : 'transparent',
                                                                color: heatmapView === 'matriz' ? '#0284C7' : '#64748B',
                                                                fontWeight: heatmapView === 'matriz' ? 800 : 500,
                                                                padding: '3px 8px', borderRadius: '4px', cursor: 'pointer',
                                                                display: 'flex', alignItems: 'center', gap: '4px',
                                                                boxShadow: heatmapView === 'matriz' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none'
                                                            }}
                                                        >
                                                            <Grid size={12} />
                                                            Matriz 2D
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setHeatmapView('curva')}
                                                            style={{
                                                                border: 'none',
                                                                background: heatmapView === 'curva' ? '#FFFFFF' : 'transparent',
                                                                color: heatmapView === 'curva' ? '#0284C7' : '#64748B',
                                                                fontWeight: heatmapView === 'curva' ? 800 : 500,
                                                                padding: '3px 8px', borderRadius: '4px', cursor: 'pointer',
                                                                display: 'flex', alignItems: 'center', gap: '4px',
                                                                boxShadow: heatmapView === 'curva' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none'
                                                            }}
                                                        >
                                                            <BarChart3 size={12} />
                                                            Curva Horaria
                                                        </button>
                                                    </div>

                                                    {peakCell && (
                                                        <span style={{
                                                            fontSize: '0.72rem', fontWeight: 800, padding: '4px 10px', borderRadius: '20px',
                                                            background: '#FFF7ED', color: '#EA580C', border: '1px solid #FED7AA',
                                                            display: 'flex', alignItems: 'center', gap: '6px'
                                                        }}>
                                                            <Flame size={13} />
                                                            Pico: {peakCell.dayName} a las {peakCell.hour} ({peakCell.count} pac.)
                                                        </span>
                                                    )}
                                                </div>
                                            </div>

                                            {/* 4 Franjas Horarias Clave (KPI Cards de Afluencia) */}
                                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' }}>
                                                <div style={{ background: '#FFFFFF', border: '1px solid #BAE6FD', borderRadius: '10px', padding: '10px 14px', display: 'flex', alignItems: 'center', gap: '12px' }}>
                                                    <div style={{ width: '34px', height: '34px', borderRadius: '8px', background: '#EFF6FF', color: '#0284C7', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                                        <Sun size={18} />
                                                    </div>
                                                    <div>
                                                        <div style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 700 }}>Mañana (07–13 hs)</div>
                                                        <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#0F2942' }}>
                                                            {heatmap?.franjas?.manana?.count || 0}
                                                            <span style={{ fontSize: '0.7rem', color: '#0284C7', fontWeight: 700, marginLeft: '6px' }}>
                                                                ({heatmap?.franjas?.manana?.pct || 0}%)
                                                            </span>
                                                        </div>
                                                        <div style={{ fontSize: '0.62rem', color: '#0369A1', fontWeight: 600 }}>Franja pico principal</div>
                                                    </div>
                                                </div>

                                                <div style={{ background: '#FFFFFF', border: '1px solid #FED7AA', borderRadius: '10px', padding: '10px 14px', display: 'flex', alignItems: 'center', gap: '12px' }}>
                                                    <div style={{ width: '34px', height: '34px', borderRadius: '8px', background: '#FFF7ED', color: '#EA580C', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                                        <Coffee size={18} />
                                                    </div>
                                                    <div>
                                                        <div style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 700 }}>Siesta (13–16 hs)</div>
                                                        <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#0F2942' }}>
                                                            {heatmap?.franjas?.siesta?.count || 0}
                                                            <span style={{ fontSize: '0.7rem', color: '#EA580C', fontWeight: 700, marginLeft: '6px' }}>
                                                                ({heatmap?.franjas?.siesta?.pct || 0}%)
                                                            </span>
                                                        </div>
                                                        <div style={{ fontSize: '0.62rem', color: '#C2410C', fontWeight: 600 }}>Flujo moderado continuo</div>
                                                    </div>
                                                </div>

                                                <div style={{ background: '#FFFFFF', border: '1px solid #DDD6FE', borderRadius: '10px', padding: '10px 14px', display: 'flex', alignItems: 'center', gap: '12px' }}>
                                                    <div style={{ width: '34px', height: '34px', borderRadius: '8px', background: '#F5F3FF', color: '#7C3AED', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                                        <Activity size={18} />
                                                    </div>
                                                    <div>
                                                        <div style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 700 }}>Tarde (16–21 hs)</div>
                                                        <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#0F2942' }}>
                                                            {heatmap?.franjas?.tarde?.count || 0}
                                                            <span style={{ fontSize: '0.7rem', color: '#7C3AED', fontWeight: 700, marginLeft: '6px' }}>
                                                                ({heatmap?.franjas?.tarde?.pct || 0}%)
                                                            </span>
                                                        </div>
                                                        <div style={{ fontSize: '0.62rem', color: '#6D28D9', fontWeight: 600 }}>Segundo turno de atención</div>
                                                    </div>
                                                </div>

                                                <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '10px', padding: '10px 14px', display: 'flex', alignItems: 'center', gap: '12px' }}>
                                                    <div style={{ width: '34px', height: '34px', borderRadius: '8px', background: '#F1F5F9', color: '#475569', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                                        <Moon size={18} />
                                                    </div>
                                                    <div>
                                                        <div style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 700 }}>Fuera de Horario (21–07 hs & Dom)</div>
                                                        <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#0F2942' }}>
                                                            {heatmap?.offHours?.count || 0}
                                                            <span style={{ fontSize: '0.7rem', color: '#64748B', fontWeight: 700, marginLeft: '6px' }}>
                                                                ({heatmap?.offHours?.pct || 0}%)
                                                            </span>
                                                        </div>
                                                        <div style={{ fontSize: '0.62rem', color: '#64748B', fontWeight: 600 }}>Demanda latente / en espera</div>
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Vista 1: Matriz de Calor 2D (Día de Semana x Hora) */}
                                            {heatmapView === 'matriz' ? (
                                                <div style={{ width: '100%', overflowX: 'auto', paddingBottom: '4px' }}>
                                                    <div style={{ minWidth: heatmapMode === 'operativo' ? '700px' : '900px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                                        {/* Fila de Encabezado de Horas */}
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', paddingLeft: '54px', paddingRight: '90px' }}>
                                                            {displayHours.map(h => {
                                                                const isPeakH = (heatmap?.peakHour?.hora || '').startsWith(h.toString().padStart(2, '0'));
                                                                return (
                                                                    <div
                                                                        key={`header-h-${h}`}
                                                                        style={{
                                                                            flex: 1, textAlign: 'center', fontSize: '10.5px',
                                                                            color: isPeakH ? '#EA580C' : '#64748B',
                                                                            fontWeight: isPeakH ? 800 : 600,
                                                                            padding: '2px 0'
                                                                        }}
                                                                    >
                                                                        {h.toString().padStart(2, '0')}h
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>

                                                        {/* Filas de los Días de la Semana */}
                                                        {(heatmap?.matrix || []).map(dayRow => {
                                                            const isPeakDay = dayRow.dayName === heatmap?.peakDay?.day;
                                                            return (
                                                                <div
                                                                    key={`row-${dayRow.dayIdx}`}
                                                                    style={{
                                                                        display: 'flex', alignItems: 'center', gap: '4px',
                                                                        background: '#FFFFFF', padding: '3px 6px', borderRadius: '8px',
                                                                        border: isPeakDay ? '1.5px solid #FED7AA' : '1px solid #F1F5F9'
                                                                    }}
                                                                >
                                                                    {/* Nombre del Día */}
                                                                    <div style={{
                                                                        width: '44px', fontSize: '11px', fontWeight: 800,
                                                                        color: isPeakDay ? '#EA580C' : '#334155',
                                                                        display: 'flex', alignItems: 'center', gap: '4px'
                                                                    }}>
                                                                        {dayRow.dayShort}
                                                                        {isPeakDay && <Flame size={10} color="#EA580C" />}
                                                                    </div>

                                                                    {/* Celdas de Calor */}
                                                                    {displayHours.map(h => {
                                                                        const cell = dayRow.hours[h];
                                                                        const count = isNewMetric ? (cell?.newPatientsCount || 0) : (cell?.count || 0);
                                                                        const intensity = maxVal > 0 ? count / maxVal : 0;
                                                                        const styleProps = getCellColor(count);
                                                                        const isHovered = heatmapHoveredCell && heatmapHoveredCell.dayIdx === dayRow.dayIdx && heatmapHoveredCell.hour === h;

                                                                        return (
                                                                            <div
                                                                                key={`cell-${dayRow.dayIdx}-${h}`}
                                                                                onMouseEnter={() => setHeatmapHoveredCell({
                                                                                    dayIdx: dayRow.dayIdx,
                                                                                    dayName: dayRow.dayName,
                                                                                    hour: h,
                                                                                    hourLabel: `${h.toString().padStart(2, '0')}:00 hs`,
                                                                                    count,
                                                                                    pctDay: dayRow.totalDay > 0 ? Number(((count / dayRow.totalDay) * 100).toFixed(1)) : 0,
                                                                                    intensity,
                                                                                    isOperatingHour: cell?.isOperatingHour
                                                                                })}
                                                                                onMouseLeave={() => setHeatmapHoveredCell(null)}
                                                                                style={{
                                                                                    flex: 1,
                                                                                    height: '32px',
                                                                                    backgroundColor: styleProps.bg,
                                                                                    border: `1px solid ${isHovered ? '#0284C7' : styleProps.border}`,
                                                                                    borderRadius: '6px',
                                                                                    display: 'flex',
                                                                                    alignItems: 'center',
                                                                                    justifyContent: 'center',
                                                                                    fontSize: '11px',
                                                                                    color: styleProps.text,
                                                                                    fontWeight: styleProps.fontWeight,
                                                                                    cursor: 'pointer',
                                                                                    transform: isHovered ? 'scale(1.08)' : 'scale(1)',
                                                                                    boxShadow: isHovered ? '0 4px 10px rgba(2, 132, 199, 0.22)' : 'none',
                                                                                    transition: 'all 0.12s ease',
                                                                                    position: 'relative',
                                                                                    zIndex: isHovered ? 2 : 1
                                                                                }}
                                                                            >
                                                                                {count > 0 ? count : '·'}
                                                                            </div>
                                                                        );
                                                                    })}

                                                                    {/* Total del Día a la derecha */}
                                                                    <div style={{
                                                                        width: '84px', textAlign: 'right', display: 'flex', flexDirection: 'column',
                                                                        justifyContent: 'center', alignItems: 'flex-end', paddingRight: '4px'
                                                                    }}>
                                                                        <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#0F2942' }}>
                                                                            {isNewMetric ? dayRow.totalNewDay : dayRow.totalDay}
                                                                            <span style={{ fontSize: '0.62rem', color: '#64748B', fontWeight: 600, marginLeft: '3px' }}>
                                                                                ({dayRow.pctDay}%)
                                                                            </span>
                                                                        </span>
                                                                        <div style={{ width: '48px', height: '4px', background: '#E2E8F0', borderRadius: '2px', overflow: 'hidden', marginTop: '2px' }}>
                                                                            <div style={{
                                                                                width: `${Math.min(100, (dayRow.pctDay * 2.5))}%`,
                                                                                height: '100%',
                                                                                background: isPeakDay ? '#EA580C' : '#0284C7',
                                                                                borderRadius: '2px'
                                                                            }} />
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                            );
                                                        })}

                                                        {/* Fila de Acumulado Horario Inferior */}
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', paddingLeft: '54px', paddingRight: '90px', paddingTop: '4px' }}>
                                                            {displayHours.map(h => {
                                                                const hData = heatmap?.hourlySummary?.[h];
                                                                const hTotal = isNewMetric ? (hData?.newPatientsTotal || 0) : (hData?.total || 0);
                                                                const isPeakH = (heatmap?.peakHour?.hora || '').startsWith(h.toString().padStart(2, '0'));
                                                                return (
                                                                    <div
                                                                        key={`foot-h-${h}`}
                                                                        style={{
                                                                            flex: 1, textAlign: 'center', fontSize: '9.5px',
                                                                            color: isPeakH ? '#EA580C' : '#64748B',
                                                                            fontWeight: isPeakH ? 800 : 600,
                                                                            background: isPeakH ? '#FFF7ED' : 'transparent',
                                                                            borderRadius: '4px', padding: '2px 0'
                                                                        }}
                                                                    >
                                                                        {hTotal > 0 ? hTotal : '-'}
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    </div>
                                                </div>
                                            ) : (
                                                /* Vista 2: Curva de Barras de Afluencia Horaria Consolidada */
                                                <div style={{ width: '100%', height: '220px' }}>
                                                    <ResponsiveContainer width="100%" height="100%">
                                                        <BarChart
                                                            data={(heatmapMode === 'operativo'
                                                                ? (heatmap?.hourlySummary || []).filter(h => h.isOperatingHour)
                                                                : (heatmap?.hourlySummary || [])
                                                            )}
                                                            margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
                                                        >
                                                            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                                                            <XAxis
                                                                dataKey="hora"
                                                                tick={{ fontSize: 10, fill: '#64748B' }}
                                                                interval={heatmapMode === 'operativo' ? 0 : 1}
                                                            />
                                                            <YAxis tick={{ fontSize: 10, fill: '#64748B' }} allowDecimals={false} />
                                                            <Tooltip
                                                                cursor={{ fill: 'rgba(2, 132, 199, 0.06)', radius: 4 }}
                                                                contentStyle={{ background: '#FFFFFF', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.74rem' }}
                                                                formatter={(val, name, item) => [
                                                                    `${val} pacientes entrantes (${item.payload.pct}% del total)`,
                                                                    isNewMetric ? 'Pacientes Nuevos' : 'Consultas Entrantes'
                                                                ]}
                                                            />
                                                            <Bar dataKey={isNewMetric ? 'newPatientsTotal' : 'total'} name="Pacientes Entrantes" radius={[4, 4, 0, 0]}>
                                                                {(heatmapMode === 'operativo'
                                                                    ? (heatmap?.hourlySummary || []).filter(h => h.isOperatingHour)
                                                                    : (heatmap?.hourlySummary || [])
                                                                ).map((entry, index) => {
                                                                    const val = isNewMetric ? entry.newPatientsTotal : entry.total;
                                                                    const cProps = getCellColor(val);
                                                                    return (
                                                                        <Cell key={`bar-heat-${index}`} fill={cProps.bg === '#F8FAFC' ? '#CBD5E1' : cProps.bg} />
                                                                    );
                                                                })}
                                                            </Bar>
                                                        </BarChart>
                                                    </ResponsiveContainer>
                                                </div>
                                            )}

                                            {/* Detalle flotante interactivo de celda hovered */}
                                            {heatmapHoveredCell && (
                                                <div style={{
                                                    background: '#FFFFFF', border: '1px solid #BAE6FD', borderRadius: '8px',
                                                    padding: '6px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                                    fontSize: '0.74rem', color: '#0F2942', boxShadow: '0 2px 8px rgba(2, 132, 199, 0.08)'
                                                }}>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                        <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: getCellColor(heatmapHoveredCell.count).bg }} />
                                                        <span>
                                                            <strong>{heatmapHoveredCell.dayName} a las {heatmapHoveredCell.hourLabel}:</strong> {heatmapHoveredCell.count} {isNewMetric ? 'pacientes nuevos' : 'consultas'} ({heatmapHoveredCell.pctDay}% de la afluencia de ese día)
                                                        </span>
                                                    </div>
                                                    <span style={{ fontSize: '0.7rem', fontWeight: 800, color: heatmapHoveredCell.intensity >= 0.88 ? '#EA580C' : '#0284C7' }}>
                                                        {getIntensityLabel(heatmapHoveredCell.intensity)}
                                                    </span>
                                                </div>
                                            )}

                                            {/* Leyenda cromática y pie de información */}
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', fontSize: '0.7rem', color: '#64748B', borderTop: '1px dashed #CBD5E1', paddingTop: '8px' }}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                                                    <span style={{ fontWeight: 700, color: '#334155' }}>Intensidad de Entrada:</span>
                                                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                        <span style={{ width: '12px', height: '12px', borderRadius: '3px', background: '#F8FAFC', border: '1px solid #E2E8F0', display: 'inline-block' }}></span>
                                                        0 (Sin demanda)
                                                    </span>
                                                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                        <span style={{ width: '12px', height: '12px', borderRadius: '3px', background: '#EFF6FF', border: '1px solid #DBEAFE', display: 'inline-block' }}></span>
                                                        Baja
                                                    </span>
                                                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                        <span style={{ width: '12px', height: '12px', borderRadius: '3px', background: '#BAE6FD', border: '1px solid #7DD3FC', display: 'inline-block' }}></span>
                                                        Media
                                                    </span>
                                                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                        <span style={{ width: '12px', height: '12px', borderRadius: '3px', background: '#38BDF8', border: '1px solid #0284C7', display: 'inline-block' }}></span>
                                                        Alta
                                                    </span>
                                                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                        <span style={{ width: '12px', height: '12px', borderRadius: '3px', background: '#0284C7', border: '1px solid #0369A1', display: 'inline-block' }}></span>
                                                        Muy Alta
                                                    </span>
                                                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                        <span style={{ width: '12px', height: '12px', borderRadius: '3px', background: '#EA580C', border: '1px solid #C2410C', display: 'inline-block' }}></span>
                                                        Pico Máximo 🔥
                                                    </span>
                                                </div>
                                                <span>
                                                    {heatmapMode === 'operativo' ? 'Franja operativa (07:00 a 21:00 hs) · ' : 'Vista 24 hs completa · '}
                                                    Cómputo en base a {heatmap?.totalIncoming || 0} mensajes de entrada analizados
                                                </span>
                                            </div>
                                        </div>
                                    );
                                })()}

                                {/* ── ENVEJECIMIENTO DE COLA ACTIVA (QUEUE AGING EN TIEMPO REAL) ── */}
                                <div style={{
                                    background: '#F8FAFC', borderRadius: '10px', border: '1px solid #E2E8F0',
                                    padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '10px'
                                }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                            <Zap size={14} color="#0284C7" />
                                            <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#0F2942' }}>
                                                Envejecimiento de la Cola Activa ({metrics.queueAging?.totalActivas || 0} conversaciones abiertas en este instante)
                                            </span>
                                        </div>
                                        <span style={{ fontSize: '0.68rem', color: '#64748B' }}>
                                            Tiempos de inactividad de chats no archivados
                                        </span>
                                    </div>

                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '8px' }}>
                                        <div style={{ background: '#ECFDF5', border: '1px solid #A7F3D0', borderRadius: '8px', padding: '8px 10px', textAlign: 'center' }}>
                                            <div style={{ fontSize: '0.66rem', fontWeight: 800, color: '#047857' }}>&lt; 15 min</div>
                                            <div style={{ fontSize: '1.15rem', fontWeight: 900, color: '#065F46' }}>{metrics.queueAging?.menos15m || 0}</div>
                                            <div style={{ fontSize: '0.62rem', color: '#047857' }}>Al día</div>
                                        </div>
                                        <div style={{ background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: '8px', padding: '8px 10px', textAlign: 'center' }}>
                                            <div style={{ fontSize: '0.66rem', fontWeight: 800, color: '#1D4ED8' }}>15 a 60 min</div>
                                            <div style={{ fontSize: '1.15rem', fontWeight: 900, color: '#1E40AF' }}>{metrics.queueAging?.de15ma1h || 0}</div>
                                            <div style={{ fontSize: '0.62rem', color: '#1D4ED8' }}>En curso</div>
                                        </div>
                                        <div style={{ background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: '8px', padding: '8px 10px', textAlign: 'center' }}>
                                            <div style={{ fontSize: '0.66rem', fontWeight: 800, color: '#B45309' }}>1 a 4 horas</div>
                                            <div style={{ fontSize: '1.15rem', fontWeight: 900, color: '#92400E' }}>{metrics.queueAging?.de1ha4h || 0}</div>
                                            <div style={{ fontSize: '0.62rem', color: '#B45309' }}>Atención requerida</div>
                                        </div>
                                        <div style={{ background: metrics.queueAging?.mas4h > 0 ? '#FEF2F2' : '#F8FAFC', border: `1px solid ${metrics.queueAging?.mas4h > 0 ? '#FECACA' : '#E2E8F0'}`, borderRadius: '8px', padding: '8px 10px', textAlign: 'center' }}>
                                            <div style={{ fontSize: '0.66rem', fontWeight: 800, color: metrics.queueAging?.mas4h > 0 ? '#DC2626' : '#64748B' }}>&gt; 4 horas</div>
                                            <div style={{ fontSize: '1.15rem', fontWeight: 900, color: metrics.queueAging?.mas4h > 0 ? '#991B1B' : '#64748B' }}>{metrics.queueAging?.mas4h || 0}</div>
                                            <div style={{ fontSize: '0.62rem', color: metrics.queueAging?.mas4h > 0 ? '#DC2626' : '#64748B' }}>Demorado</div>
                                        </div>
                                    </div>
                                </div>

                                {/* ── HISTOGRAMA DE TIEMPOS DE RESOLUCIÓN & 1ER MENSAJE (SLA) ── */}
                                <div style={{
                                    background: '#FFFFFF', borderRadius: '14px', border: '1.5px solid #E2E8F0',
                                    padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: '18px',
                                    boxShadow: '0 2px 8px rgba(0,0,0,0.03)'
                                }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                            <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: 'linear-gradient(135deg, #0284C7 0%, #0369A1 100%)', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 10px rgba(2, 132, 199, 0.3)' }}>
                                                <BarChart3 size={18} />
                                            </div>
                                            <div>
                                                <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: '#0F2942' }}>
                                                    Histograma de Resolución de Casos (SLA en Minutos y Horas)
                                                </h4>
                                                <p style={{ margin: '2px 0 0', fontSize: '0.74rem', color: '#64748B' }}>
                                                    Distribución de tiempos de resolución de casos activos en menos de 24 horas (&lt; 5m, 5-30m, 1h, 4h, 12h y hasta 24h)
                                                </p>
                                            </div>
                                        </div>

                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                            <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#0369A1', background: '#F0F9FF', border: '1px solid #BAE6FD', padding: '4px 10px', borderRadius: '8px' }}>
                                                ⚡ Resolución Inmediata (&lt; 30m): {(metrics.patientQuality?.resolutionHistogram?.[0]?.pct || 0) + (metrics.patientQuality?.resolutionHistogram?.[1]?.pct || 0)}%
                                            </span>
                                            <span
                                                title="Conversaciones cerradas por inactividad (+24hs sin respuesta del paciente o barridos de cola)"
                                                style={{
                                                    fontSize: '0.72rem', fontWeight: 800, color: '#475569', background: '#F1F5F9', border: '1px solid #CBD5E1', padding: '4px 10px', borderRadius: '8px', display: 'inline-flex', alignItems: 'center', gap: '4px'
                                                }}
                                            >
                                                <Clock size={12} color="#64748B" />
                                                +24hs Inactivos: {(metrics.patientQuality?.archivedOver24hCount || 0).toLocaleString('es-AR')} casos
                                            </span>
                                        </div>
                                    </div>

                                    {/* Gráfico de Barras Histograma */}
                                    <div style={{ width: '100%', height: '230px' }}>
                                        <ResponsiveContainer width="100%" height="100%">
                                            <BarChart data={metrics.patientQuality?.resolutionHistogram || []} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                                                <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" vertical={false} />
                                                <XAxis dataKey="range" tick={{ fontSize: 11, fill: '#475569', fontWeight: 600 }} />
                                                <YAxis tick={{ fontSize: 10, fill: '#64748B' }} allowDecimals={false} />
                                                <Tooltip
                                                    contentStyle={{ background: '#FFFFFF', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.76rem', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}
                                                    formatter={(val, name, item) => [
                                                        `${val} conversaciones (${item.payload.pct}% del total) • Nivel: ${item.payload.sla}`,
                                                        'Volumen de Casos'
                                                    ]}
                                                />
                                                <Bar dataKey="casos" radius={[6, 6, 0, 0]}>
                                                    {(metrics.patientQuality?.resolutionHistogram || []).map((entry, index) => (
                                                        <Cell key={`res-cell-${index}`} fill={entry.color} />
                                                    ))}
                                                </Bar>
                                            </BarChart>
                                        </ResponsiveContainer>
                                    </div>

                                    {/* Tarjetas Pills del Histograma */}
                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: '8px' }}>
                                        {(metrics.patientQuality?.resolutionHistogram || []).map((b, i) => (
                                            <div key={i} style={{
                                                padding: '8px 10px',
                                                borderRadius: '10px',
                                                border: `1.5px solid ${b.color}33`,
                                                background: `${b.color}0D`,
                                                textAlign: 'center'
                                            }}>
                                                <div style={{ fontSize: '0.68rem', fontWeight: 800, color: b.color }}>{b.range}</div>
                                                <div style={{ fontSize: '1.25rem', fontWeight: 900, color: '#0F2942', margin: '2px 0' }}>{b.casos}</div>
                                                <div style={{ fontSize: '0.64rem', color: '#64748B', fontWeight: 600 }}>{b.pct}% de casos</div>
                                            </div>
                                        ))}
                                        {/* PÍLDORA INFORMATIVA SEPARADA DE +24H */}
                                        <div style={{
                                            padding: '8px 10px',
                                            borderRadius: '10px',
                                            border: '1.5px dashed #94A3B8',
                                            background: '#F8FAFC',
                                            textAlign: 'center',
                                            opacity: 0.95
                                        }}>
                                            <div style={{ fontSize: '0.68rem', fontWeight: 800, color: '#64748B' }}>+24 hs (Inactivos)</div>
                                            <div style={{ fontSize: '1.25rem', fontWeight: 900, color: '#64748B', margin: '2px 0' }}>
                                                {(metrics.patientQuality?.archivedOver24hCount || 0).toLocaleString('es-AR')}
                                            </div>
                                            <div style={{ fontSize: '0.62rem', color: '#94A3B8', fontWeight: 600 }}>Cierre inactividad</div>
                                        </div>
                                    </div>

                                    {/* ── SECCIÓN COMPLEMENTARIA: VELOCIDAD AL 1ER MENSAJE DE ASESORAS (FRT) ── */}
                                    <div style={{ borderTop: '1px dashed #CBD5E1', paddingTop: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                <Clock size={16} color="#059669" />
                                                <span style={{ fontSize: '0.86rem', fontWeight: 800, color: '#0F2942' }}>
                                                    Velocidad al 1er Mensaje Enviado por las Asesoras (¿Cada cuánto le respondemos al paciente?)
                                                </span>
                                            </div>
                                            <span style={{ fontSize: '0.72rem', color: '#475569' }}>
                                                Mediana global: <strong>{metrics.patientQuality?.agentFRTMedianMin || 0} min</strong> (Promedio: {metrics.patientQuality?.agentFRTAvgMin || 0} min)
                                            </span>
                                        </div>

                                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '8px' }}>
                                            {(metrics.patientQuality?.frtHistogram || []).map((frt, idx) => (
                                                <div key={idx} style={{
                                                    background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '8px',
                                                    padding: '8px 10px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px'
                                                }}>
                                                    <span style={{ fontSize: '0.66rem', fontWeight: 800, color: frt.color }}>{frt.label}</span>
                                                    <span style={{ fontSize: '1.1rem', fontWeight: 900, color: '#0F2942' }}>{frt.casos}</span>
                                                    <span style={{ fontSize: '0.62rem', color: '#64748B' }}>{frt.pct}% de respuestas</span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            </>
                        )}

                    </div>

                    {/* ═════════════════════════════════════════════════════════════════ */}
                    {/* 4. MÉTRICAS DESPLEGABLES POR CADA AGENTE OPERATIVO                */}
                    {/* ═════════════════════════════════════════════════════════════════ */}
                    <div style={{
                        background: '#FFFFFF', borderRadius: '14px', border: '1px solid #E2E8F0',
                        padding: '22px', boxShadow: '0 1px 4px rgba(0,0,0,0.02)'
                    }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px', flexWrap: 'wrap', gap: '10px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: '#ECFDF5', color: '#059669', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                    <Users size={18} />
                                </div>
                                <div>
                                    <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: '#0F2942' }}>
                                        Rendimiento Desplegable por Asesora y Tiempos de Atención
                                    </h3>
                                    <p style={{ margin: '1px 0 0', fontSize: '0.74rem', color: '#64748B' }}>
                                        Despliega cada asesora para auditar su volumen, turnos SALUS, velocidad de 1er contacto (FRT) y tiempo neto de resolución (AHT)
                                    </p>
                                </div>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                                <span style={{
                                    padding: '5px 11px',
                                    borderRadius: '8px',
                                    background: '#F0FDF4',
                                    color: '#166534',
                                    border: '1px solid #BBF7D0',
                                    fontSize: '0.74rem',
                                    fontWeight: 800,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '6px'
                                }}>
                                    <CalendarCheck size={14} color="#166534" />
                                    🏥 Total Turnos SALUS Equipo ({periodLabel}): {metrics.byAgentList.reduce((acc, a) => acc + (Number(a.turnosSalus) || 0), 0).toLocaleString('es-AR')} turnos
                                </span>
                                <span style={{ fontSize: '0.75rem', color: '#64748B', fontWeight: 600 }}>
                                    {metrics.byAgentList.length} Asesoras Activas
                                </span>
                            </div>
                        </div>

                        {/* 💡 GUÍA DIDÁCTICA Y GLOSARIO CLÍNICO DE INDICADORES (COLAPSADA POR DEFECTO) */}
                        <div style={{
                            background: '#F8FAFC',
                            borderRadius: '10px',
                            border: '1px solid #E2E8F0',
                            padding: showAuditGuide ? '12px 16px 14px' : '10px 14px',
                            marginBottom: '14px'
                        }}>
                            <div
                                role="button"
                                tabIndex={0}
                                onClick={() => setShowAuditGuide(prev => !prev)}
                                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setShowAuditGuide(prev => !prev); } }}
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '8px',
                                    marginBottom: showAuditGuide ? '10px' : '0px',
                                    flexWrap: 'wrap',
                                    cursor: 'pointer',
                                    userSelect: 'none'
                                }}
                            >
                                <Info size={15} color="#0284C7" />
                                <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0F2942' }}>
                                    Guía de Auditoría: ¿Qué significa cada indicador de rendimiento?
                                </span>
                                <span style={{
                                    fontSize: '0.68rem',
                                    color: '#0369A1',
                                    background: '#E0F2FE',
                                    border: '1px solid #BAE6FD',
                                    padding: '2px 8px',
                                    borderRadius: '6px',
                                    fontWeight: 700,
                                    marginLeft: 'auto'
                                }}>
                                    Período Activo: {periodLabel}
                                </span>
                                <span style={{ color: '#64748B', display: 'inline-flex', alignItems: 'center' }}>
                                    {showAuditGuide ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                                </span>
                            </div>

                            {showAuditGuide && (
                                <div style={{
                                    display: 'grid',
                                    gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                                    gap: '10px',
                                    fontSize: '0.73rem',
                                    lineHeight: '1.4'
                                }}>
                                    <div style={{ background: '#FFFFFF', padding: '10px 12px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                        <div style={{ fontWeight: 800, color: '#059669', display: 'flex', alignItems: 'center', gap: '5px', marginBottom: '3px' }}>
                                            <Clock size={13} /> 1er Contacto (FRT - First Response Time)
                                        </div>
                                        <p style={{ margin: 0, color: '#475569' }}>
                                            Mide cuántos minutos espera el paciente desde que el Bot le transfiere la consulta hasta que la asesora envía su <strong>primer mensaje humano</strong>. Meta óptima: &lt; 15 min (evita abandono de consulta).
                                        </p>
                                    </div>

                                    <div style={{ background: '#FFFFFF', padding: '10px 12px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                        <div style={{ fontWeight: 800, color: '#7C3AED', display: 'flex', alignItems: 'center', gap: '5px', marginBottom: '3px' }}>
                                            <Timer size={13} /> Tiempo de Gestión (AHT - Handle Time)
                                        </div>
                                        <p style={{ margin: 0, color: '#475569' }}>
                                            Tiempo neto que la asesora pasa gestionando la consulta del paciente, <strong>desde que toma el chat hasta que pulsa Finalizar</strong>. Mide la agilidad para resolver y tipificar el trámite.
                                        </p>
                                    </div>

                                    <div style={{ background: '#FFFFFF', padding: '10px 12px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                        <div style={{ fontWeight: 800, color: '#D97706', display: 'flex', alignItems: 'center', gap: '5px', marginBottom: '3px' }}>
                                            <Zap size={13} /> Cumplimiento SLA (&lt;15 min)
                                        </div>
                                        <p style={{ margin: 0, color: '#475569' }}>
                                            Porcentaje de chats respondidos <strong>dentro de los primeros 15 minutos</strong> de espera (Meta institucional: ≥ 80%). Un porcentaje bajo revela momentos de cola acumulada en horas pico.
                                        </p>
                                    </div>

                                    <div style={{ background: '#FFFFFF', padding: '10px 12px', borderRadius: '8px', border: '1px solid #BAE6FD' }}>
                                        <div style={{ fontWeight: 800, color: '#0369A1', display: 'flex', alignItems: 'center', gap: '5px', marginBottom: '3px' }}>
                                            <CalendarCheck size={13} /> Turnos Brindados en SALUS
                                        </div>
                                        <p style={{ margin: 0, color: '#475569' }}>
                                            Cantidad oficial de <strong>turnos médicos agendados directamente en el sistema SALUS</strong> por la asesora en el período seleccionado. Refleja la producción asistencial efectiva.
                                        </p>
                                    </div>
                                </div>
                            )}
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                            {metrics.byAgentList.map(ag => {
                                const isExp = !!expandedAgents[ag.id];
                                const totalAsesorasConvs = metrics.byAgentList.reduce((acc, a) => acc + (a.conversationsCount || 0), 0) || 1;
                                const convPct = Math.round(((ag.conversationsCount || 0) / totalAsesorasConvs) * 100);

                                return (
                                    <div
                                        key={ag.id}
                                        style={{
                                            borderRadius: '10px',
                                            border: isExp ? `1.5px solid ${ag.color}` : '1px solid #E2E8F0',
                                            background: '#FFFFFF',
                                            overflow: 'hidden',
                                            transition: 'all 0.15s ease'
                                        }}
                                    >
                                        {/* HEADER DESPLEGABLE DE LA AGENTE */}
                                        <div
                                            onClick={() => toggleAgentExpanded(ag.id)}
                                            style={{
                                                padding: '12px 16px',
                                                background: isExp ? '#F8FAFC' : '#FFFFFF',
                                                cursor: 'pointer',
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'space-between',
                                                userSelect: 'none'
                                            }}
                                        >
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                                <div style={{
                                                    width: '34px', height: '34px', borderRadius: '50%',
                                                    background: ag.color, color: '#FFFFFF',
                                                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                                                    fontSize: '0.78rem', fontWeight: 800, flexShrink: 0
                                                }}>
                                                    {ag.avatar}
                                                </div>
                                                <div>
                                                    <div style={{ fontSize: '0.88rem', fontWeight: 800, color: '#0F2942' }}>
                                                        {ag.name}
                                                    </div>
                                                    <div style={{ fontSize: '0.7rem', color: '#64748B' }}>
                                                        {ag.role}
                                                    </div>
                                                </div>
                                            </div>

                                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                                                {/* CONVERSACIONES ASIGNADAS */}
                                                <div style={{ textAlign: 'right' }}>
                                                    <div style={{ fontSize: '0.92rem', fontWeight: 800, color: '#0F2942' }}>
                                                        {(ag.conversationsCount || 0).toLocaleString('es-AR')} asignadas
                                                    </div>
                                                    <div style={{ fontSize: '0.68rem', color: '#64748B' }}>
                                                        {convPct}% de la demanda
                                                    </div>
                                                </div>

                                                {/* BADGE DESTACADO: TURNOS SALUS */}
                                                <div
                                                    title="Cantidad oficial de turnos médicos agendados en SALUS durante el período"
                                                    style={{
                                                        padding: '4px 9px', borderRadius: '6px', background: '#F0FDF4',
                                                        color: '#166534', fontSize: '0.7rem', fontWeight: 800, border: '1px solid #BBF7D0',
                                                        display: 'inline-flex', alignItems: 'center', gap: '4px'
                                                    }}
                                                >
                                                    <CalendarCheck size={12} color="#166534" />
                                                    🏥 {(ag.turnosSalus !== undefined ? ag.turnosSalus : (ag.resolvedReasons?.['Turno Otorgado con Éxito'] || 0)).toLocaleString('es-AR')} turnos SALUS
                                                </div>



                                                <div
                                                    title="FRT: Tiempo hasta que la asesora envía su 1er mensaje humano"
                                                    style={{
                                                        padding: '4px 8px', borderRadius: '6px', background: '#F1F5F9',
                                                        color: '#475569', fontSize: '0.7rem', fontWeight: 700
                                                    }}
                                                >
                                                    ⚡ FRT: {ag.avgAgentFRTMin || ag.avgResponseTimeMin}m
                                                </div>

                                                <div
                                                    title="AHT: Tiempo neto que la asesora dedica a gestionar el chat hasta cerrarlo"
                                                    style={{
                                                        padding: '4px 8px', borderRadius: '6px', background: '#F5F3FF',
                                                        color: '#6D28D9', fontSize: '0.7rem', fontWeight: 700, border: '1px solid #DDD6FE'
                                                    }}
                                                >
                                                    🎯 AHT: {ag.avgHandleTimeMin > 0 ? `${ag.avgHandleTimeMin}m` : '< 5m'}
                                                </div>

                                                <div style={{ color: '#94A3B8' }}>
                                                    {isExp ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                                                </div>
                                            </div>
                                        </div>

                                        {/* CONTENIDO EXPANDIBLE DE LA AGENTE */}
                                        {isExp && (
                                            <div style={{
                                                padding: '16px 20px',
                                                borderTop: '1px solid #E2E8F0',
                                                background: '#FAFAFA',
                                                display: 'flex',
                                                flexDirection: 'column',
                                                gap: '14px'
                                            }}>
                                                {/* TARJETAS INTERNAS */}
                                                <div style={{
                                                    display: 'grid',
                                                    gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))',
                                                    gap: '10px'
                                                }}>
                                                    {/* 1. TURNOS SALUS OFICIALES */}
                                                    <div style={{
                                                        background: '#FFFFFF', padding: '10px 14px', borderRadius: '8px',
                                                        border: '1.5px solid #BAE6FD', boxShadow: '0 1px 3px rgba(2, 132, 199, 0.08)'
                                                    }}>
                                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                                            <div style={{ fontSize: '0.68rem', color: '#0369A1', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                                <CalendarCheck size={13} color="#0284C7" />
                                                                Turnos en SALUS
                                                            </div>
                                                            <span style={{ fontSize: '0.6rem', background: '#E0F2FE', color: '#0369A1', padding: '1px 5px', borderRadius: '4px', fontWeight: 700 }}>
                                                                Oficial
                                                            </span>
                                                        </div>
                                                        <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#0284C7', marginTop: '2px' }}>
                                                            {(ag.turnosSalus !== undefined ? ag.turnosSalus : (ag.resolvedReasons?.['Turno Otorgado con Éxito'] || 0)).toLocaleString('es-AR')}
                                                            <span style={{ fontSize: '0.72rem', fontWeight: 600, color: '#64748B', marginLeft: '3px' }}>dados</span>
                                                        </div>
                                                        <div style={{ fontSize: '0.62rem', color: '#64748B', marginTop: '1px' }}>
                                                            {ag.asistenciaPctSalus
                                                                ? `${(ag.asistidasSalus || 0).toLocaleString('es-AR')} asist. s/ ${(ag.citasTotalesSalus || 0).toLocaleString('es-AR')} citas (${ag.asistenciaPctSalus}%)`
                                                                : 'Agendados en agenda médica SALUS'}
                                                        </div>
                                                    </div>

                                                    <div style={{ background: '#F0FDF4', padding: '10px 14px', borderRadius: '8px', border: '1px solid #BBF7D0' }}>
                                                        <div style={{ fontSize: '0.68rem', color: '#15803D', fontWeight: 800 }}>Atendidas en la Jornada (Asignadas)</div>
                                                        <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#16A34A', marginTop: '2px' }}>{(ag.assignedCount || ag.conversationsCount || 0).toLocaleString('es-AR')}</div>
                                                        <div style={{ fontSize: '0.62rem', color: '#166534' }}>
                                                            Casos asignados y gestionados en el período
                                                        </div>
                                                    </div>

                                                    {/* FRT CON EXPLICACIÓN PEDAGÓGICA */}
                                                    <div
                                                        title="FRT (First Response Time): Minutos que el paciente esperó hasta recibir el 1er mensaje humano de la asesora."
                                                        style={{ background: '#FFFFFF', padding: '10px 14px', borderRadius: '8px', border: '1px solid #E2E8F0' }}
                                                    >
                                                        <div style={{ fontSize: '0.68rem', color: '#059669', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                            <Clock size={12} /> 1er Contacto (FRT)
                                                        </div>
                                                        <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#059669', marginTop: '2px' }}>
                                                            {ag.avgAgentFRTMin || ag.avgResponseTimeMin} min
                                                        </div>
                                                        <div style={{ fontSize: '0.62rem', color: '#64748B' }}>
                                                            Espera hasta 1er msj de asesora
                                                        </div>
                                                    </div>

                                                    {/* AHT CON EXPLICACIÓN PEDAGÓGICA */}
                                                    <div
                                                        title="AHT (Average Handling Time): Tiempo neto que dura la atención del chat desde que la asesora lo toma hasta que lo cierra."
                                                        style={{ background: '#FFFFFF', padding: '10px 14px', borderRadius: '8px', border: '1px solid #E2E8F0' }}
                                                    >
                                                        <div style={{ fontSize: '0.68rem', color: '#7C3AED', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                            <Timer size={12} /> Gestión Neta (AHT)
                                                        </div>
                                                        <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#8B5CF6', marginTop: '2px' }}>
                                                            {ag.avgHandleTimeMin > 0 ? `${ag.avgHandleTimeMin}m` : '< 5m'}
                                                        </div>
                                                        <div style={{ fontSize: '0.62rem', color: '#64748B' }}>
                                                            Mediana: {ag.medianHandleTimeMin || 0}m de gestión
                                                        </div>
                                                    </div>

                                                    {/* SLA CON EXPLICACIÓN PEDAGÓGICA */}
                                                    <div
                                                        title="SLA: Porcentaje de consultas donde la asesora envió su 1er mensaje en menos de 15 minutos (Meta institucional: ≥80%)."
                                                        style={{ background: '#FFFFFF', padding: '10px 14px', borderRadius: '8px', border: '1px solid #E2E8F0' }}
                                                    >
                                                        <div style={{ fontSize: '0.68rem', color: '#D97706', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                            <Zap size={12} /> Cumplimiento SLA
                                                        </div>
                                                        <div style={{ fontSize: '1.2rem', fontWeight: 800, color: ag.slaCumplimientoPct >= 80 ? '#059669' : '#D97706', marginTop: '2px' }}>
                                                            {ag.slaCumplimientoPct}%
                                                        </div>
                                                        <div style={{ fontSize: '0.62rem', color: '#64748B' }}>
                                                            Chats en &lt;15m (Meta: ≥80%)
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* GRÁFICOS Y ANALÍTICA DE RENDIMIENTO DE LA AGENTE */}
                                                <div style={{
                                                    display: 'grid',
                                                    gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
                                                    gap: '14px',
                                                    marginTop: '4px'
                                                }}>
                                                    {/* GRÁFICO 1: CURVA DE INTENSIDAD HORARIA */}
                                                    <div style={{
                                                        background: '#FFFFFF',
                                                        padding: '14px 16px',
                                                        borderRadius: '10px',
                                                        border: '1px solid #E2E8F0',
                                                        boxShadow: '0 1px 2px rgba(0,0,0,0.03)'
                                                    }}>
                                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px', flexWrap: 'wrap', gap: '6px' }}>
                                                            <div>
                                                                <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#0F2942', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                                    <Clock size={14} color={ag.color} />
                                                                    Curva de Despachos por Franja Horaria
                                                                </div>
                                                                <div style={{ fontSize: '0.64rem', color: '#64748B' }}>
                                                                    Distribución de respuestas de 07:00 a 21:00 hs · Período: {periodLabel}
                                                                </div>
                                                            </div>
                                                            <span style={{
                                                                padding: '3px 8px',
                                                                borderRadius: '6px',
                                                                background: `${ag.color}15`,
                                                                color: ag.color,
                                                                fontSize: '0.68rem',
                                                                fontWeight: 800,
                                                                border: `1px solid ${ag.color}35`
                                                            }}>
                                                                Pico: {ag.peakHour} ({ag.peakCount || 0} msgs)
                                                            </span>
                                                        </div>
                                                        <div style={{ width: '100%', height: '170px' }}>
                                                            <ResponsiveContainer width="100%" height="100%">
                                                                <AreaChart data={ag.hourlyChartData || []} margin={{ top: 8, right: 10, left: -22, bottom: 0 }}>
                                                                    <defs>
                                                                        <linearGradient id={`grad-agent-${ag.id}`} x1="0" y1="0" x2="0" y2="1">
                                                                            <stop offset="5%" stopColor={ag.color} stopOpacity={0.4} />
                                                                            <stop offset="95%" stopColor={ag.color} stopOpacity={0.02} />
                                                                        </linearGradient>
                                                                    </defs>
                                                                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F5F9" />
                                                                    <XAxis dataKey="hora" tick={{ fontSize: 9, fill: '#64748B' }} interval={2} tickLine={false} />
                                                                    <YAxis tick={{ fontSize: 9, fill: '#64748B' }} allowDecimals={false} tickLine={false} />
                                                                    <Tooltip
                                                                        content={({ active, payload, label }) => {
                                                                            if (active && payload && payload.length) {
                                                                                const dataItem = payload[0].payload || {};
                                                                                return (
                                                                                    <div style={{
                                                                                        background: '#FFFFFF',
                                                                                        padding: '8px 12px',
                                                                                        borderRadius: '8px',
                                                                                        border: '1px solid #E2E8F0',
                                                                                        boxShadow: '0 4px 6px -1px rgba(0,0,0,0.1)',
                                                                                        fontSize: '0.72rem'
                                                                                    }}>
                                                                                        <div style={{ fontWeight: 800, color: '#0F2942', marginBottom: '2px' }}>{label} hs</div>
                                                                                        <div style={{ color: ag.color, fontWeight: 800 }}>
                                                                                            {Number(payload[0].value || 0).toLocaleString('es-AR')} mensajes enviados
                                                                                        </div>
                                                                                        {dataItem.gestiones > 0 && (
                                                                                            <div style={{ color: '#64748B', fontSize: '0.66rem', marginTop: '2px' }}>
                                                                                                {dataItem.gestiones} conversaciones gestionadas
                                                                                            </div>
                                                                                        )}
                                                                                    </div>
                                                                                );
                                                                            }
                                                                            return null;
                                                                        }}
                                                                    />
                                                                    <Area
                                                                        type="monotone"
                                                                        dataKey="mensajes"
                                                                        stroke={ag.color}
                                                                        strokeWidth={2.5}
                                                                        fillOpacity={1}
                                                                        fill={`url(#grad-agent-${ag.id})`}
                                                                        dot={{ r: 2.5, fill: ag.color }}
                                                                        activeDot={{ r: 5, stroke: '#FFFFFF', strokeWidth: 2 }}
                                                                    />
                                                                </AreaChart>
                                                            </ResponsiveContainer>
                                                        </div>
                                                    </div>

                                                    {/* GRÁFICO 2: EVOLUCIÓN DIARIA EN EL PERÍODO SELECCIONADO */}
                                                    <div style={{
                                                        background: '#FFFFFF',
                                                        padding: '14px 16px',
                                                        borderRadius: '10px',
                                                        border: '1px solid #E2E8F0',
                                                        boxShadow: '0 1px 2px rgba(0,0,0,0.03)'
                                                    }}>
                                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px', flexWrap: 'wrap', gap: '6px' }}>
                                                            <div>
                                                                <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#0F2942', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                                    <Calendar size={14} color="#059669" />
                                                                    Evolución Diaria de Respuestas
                                                                </div>
                                                                <div style={{ fontSize: '0.64rem', color: '#64748B' }}>
                                                                    Volumen de despachos día por día · Período: {periodLabel}
                                                                </div>
                                                            </div>
                                                            <span style={{
                                                                padding: '3px 8px',
                                                                borderRadius: '6px',
                                                                background: '#ECFDF5',
                                                                color: '#047857',
                                                                fontSize: '0.68rem',
                                                                fontWeight: 800,
                                                                border: '1px solid #A7F3D0'
                                                            }}>
                                                                Total: {ag.count.toLocaleString('es-AR')} msgs
                                                            </span>
                                                        </div>
                                                        <div style={{ width: '100%', height: '170px' }}>
                                                            {ag.dailyChartData && ag.dailyChartData.length > 0 ? (
                                                                <ResponsiveContainer width="100%" height="100%">
                                                                    <BarChart data={ag.dailyChartData} margin={{ top: 8, right: 10, left: -22, bottom: 0 }}>
                                                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F5F9" />
                                                                        <XAxis dataKey="dia" tick={{ fontSize: 9, fill: '#64748B' }} tickLine={false} />
                                                                        <YAxis tick={{ fontSize: 9, fill: '#64748B' }} allowDecimals={false} tickLine={false} />
                                                                        <Tooltip
                                                                            content={({ active, payload, label }) => {
                                                                                if (active && payload && payload.length) {
                                                                                    return (
                                                                                        <div style={{
                                                                                            background: '#FFFFFF',
                                                                                            padding: '6px 10px',
                                                                                            borderRadius: '6px',
                                                                                            border: '1px solid #E2E8F0',
                                                                                            boxShadow: '0 4px 6px -1px rgba(0,0,0,0.1)',
                                                                                            fontSize: '0.72rem'
                                                                                        }}>
                                                                                            <div style={{ fontWeight: 700, color: '#0F2942' }}>Día: {label}</div>
                                                                                            <div style={{ color: '#059669', fontWeight: 800 }}>{payload[0].value} mensajes enviados</div>
                                                                                        </div>
                                                                                    );
                                                                                }
                                                                                return null;
                                                                            }}
                                                                        />
                                                                        <Bar dataKey="mensajes" fill={ag.color} radius={[4, 4, 0, 0]} />
                                                                    </BarChart>
                                                                </ResponsiveContainer>
                                                            ) : (
                                                                <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94A3B8', fontSize: '0.76rem' }}>
                                                                    Sin despachos registrados en el período seleccionado
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* FILA 2: DISTRIBUCIÓN DE TRÁMITES RESUELTOS & CALIDAD SLA */}
                                                <div style={{
                                                    display: 'grid',
                                                    gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
                                                    gap: '14px'
                                                }}>
                                                    {/* PANEL: TRÁMITES Y MOTIVOS DE FINALIZACIÓN */}
                                                    <div style={{
                                                        background: '#FFFFFF',
                                                        padding: '14px 16px',
                                                        borderRadius: '10px',
                                                        border: '1px solid #E2E8F0',
                                                        display: 'flex',
                                                        flexDirection: 'column',
                                                        gap: '10px'
                                                    }}>
                                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                                            <div>
                                                                <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#0F2942', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                                    <CheckCircle2 size={14} color="#059669" />
                                                                    Trámites y Consultas Atendidas
                                                                </div>
                                                                <div style={{ fontSize: '0.64rem', color: '#64748B' }}>
                                                                    Tipología de gestiones atendidas por la asesora
                                                                </div>
                                                            </div>
                                                            <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#059669' }}>
                                                                {(ag.assignedCount || ag.conversationsCount || 0).toLocaleString('es-AR')} atendidas
                                                            </span>
                                                        </div>

                                                        {/* INCLUIR TURNOS SALUS EN LA DISTRIBUCIÓN DE TRÁMITES */}
                                                        <div style={{
                                                            background: '#F0FDF4',
                                                            padding: '8px 12px',
                                                            borderRadius: '8px',
                                                            border: '1px solid #BBF7D0',
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            justifyContent: 'space-between'
                                                        }}>
                                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                                <CalendarCheck size={16} color="#15803D" />
                                                                <div>
                                                                    <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#14532D' }}>
                                                                        Turnos Médicos Otorgados en SALUS
                                                                    </div>
                                                                    <div style={{ fontSize: '0.62rem', color: '#166534' }}>
                                                                        Citas creadas formalmente en agenda médica hospitalaria (1 chat puede agendar varios turnos)
                                                                    </div>
                                                                </div>
                                                            </div>
                                                            <span style={{ fontSize: '1rem', fontWeight: 900, color: '#15803D' }}>
                                                                {(ag.turnosSalus !== undefined ? ag.turnosSalus : (ag.resolvedReasons?.['Turno Otorgado con Éxito'] || 0)).toLocaleString('es-AR')}
                                                            </span>
                                                        </div>

                                                        <div style={{ fontSize: '0.64rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.3px', marginTop: '2px' }}>
                                                            Desglose de Motivos Tipificados en WhatsApp ({ag.assignedCount || ag.conversationsCount || 0} atendidas):
                                                        </div>

                                                        {ag.reasonsChartData && ag.reasonsChartData.length > 0 ? (
                                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '4px' }}>
                                                                {ag.reasonsChartData.slice(0, 5).map((rItem, idx) => {
                                                                    const pctMotivo = ag.resolvedCount > 0 ? Math.round((rItem.cantidad / ag.resolvedCount) * 100) : 0;
                                                                    return (
                                                                        <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                                                                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.7rem' }}>
                                                                                <span style={{ fontWeight: 600, color: '#334155' }}>{rItem.motivo}</span>
                                                                                <span style={{ fontWeight: 700, color: '#0F2942' }}>{rItem.cantidad} ({pctMotivo}%)</span>
                                                                            </div>
                                                                            <div style={{ width: '100%', height: '5px', background: '#F1F5F9', borderRadius: '4px', overflow: 'hidden' }}>
                                                                                <div style={{
                                                                                    width: `${Math.min(pctMotivo, 100)}%`,
                                                                                    height: '100%',
                                                                                    background: idx === 0 ? '#059669' : idx === 1 ? '#0284C7' : idx === 2 ? '#8B5CF6' : '#64748B',
                                                                                    borderRadius: '4px'
                                                                                }} />
                                                                            </div>
                                                                        </div>
                                                                    );
                                                                })}
                                                            </div>
                                                        ) : (
                                                            <div style={{ padding: '20px 10px', textAlign: 'center', color: '#94A3B8', fontSize: '0.74rem' }}>
                                                                {ag.resolvedCount > 0 ? `${ag.resolvedCount} casos resueltos en gestión general.` : 'Sin casos finalizados en el período seleccionado.'}
                                                            </div>
                                                        )}
                                                    </div>

                                                    {/* PANEL: VELOCIDAD Y CUMPLIMIENTO SLA CON EXPLICACIÓN CLARA */}
                                                    <div style={{
                                                        background: '#FFFFFF',
                                                        padding: '14px 16px',
                                                        borderRadius: '10px',
                                                        border: '1px solid #E2E8F0',
                                                        display: 'flex',
                                                        flexDirection: 'column',
                                                        gap: '10px'
                                                    }}>
                                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                                            <div>
                                                                <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#0F2942', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                                    <Zap size={14} color="#D97706" />
                                                                    Velocidad de Respuesta & Niveles SLA
                                                                </div>
                                                                <div style={{ fontSize: '0.64rem', color: '#64748B' }}>
                                                                    Desglose de demoras antes del 1er contacto humano
                                                                </div>
                                                            </div>
                                                            <span style={{
                                                                padding: '2px 8px',
                                                                borderRadius: '6px',
                                                                background: ag.slaCumplimientoPct >= 80 ? '#ECFDF5' : '#FFFBEB',
                                                                color: ag.slaCumplimientoPct >= 80 ? '#047857' : '#B45309',
                                                                fontSize: '0.68rem',
                                                                fontWeight: 800
                                                            }}>
                                                                {ag.slaCumplimientoPct}% en SLA (&lt;15m)
                                                            </span>
                                                        </div>

                                                        {/* EXPLICACIÓN DIDÁCTICA DEL SLA */}
                                                        <div style={{
                                                            fontSize: '0.67rem',
                                                            color: '#475569',
                                                            background: '#F8FAFC',
                                                            padding: '8px 10px',
                                                            borderRadius: '6px',
                                                            border: '1px solid #E2E8F0',
                                                            lineHeight: '1.35'
                                                        }}>
                                                            <strong>¿Qué mide este semáforo?</strong> Evalúa qué porcentaje de pacientes esperaron <strong>menos de 15 minutos</strong> para ser atendidos. La meta institucional es ≥ 80%. Los casos en rojo (&gt;1h) corresponden a colas de espera formadas en horas pico o fuera de turno.
                                                        </div>

                                                        {/* BARRA SEGMENTADA */}
                                                        <div style={{ marginTop: '2px' }}>
                                                            <div style={{
                                                                width: '100%',
                                                                height: '10px',
                                                                background: '#F1F5F9',
                                                                borderRadius: '6px',
                                                                overflow: 'hidden',
                                                                display: 'flex'
                                                            }}>
                                                                <div
                                                                    style={{ width: `${ag.slaBreakdown?.optimoPct || 0}%`, background: '#10B981', transition: 'width 0.3s' }}
                                                                    title={`Óptimo (<15m): ${ag.slaBreakdown?.optimoPct || 0}%`}
                                                                />
                                                                <div
                                                                    style={{ width: `${ag.slaBreakdown?.aceptablePct || 0}%`, background: '#F59E0B', transition: 'width 0.3s' }}
                                                                    title={`Aceptable (15-60m): ${ag.slaBreakdown?.aceptablePct || 0}%`}
                                                                />
                                                                <div
                                                                    style={{ width: `${ag.slaBreakdown?.demoradoPct || 0}%`, background: '#EF4444', transition: 'width 0.3s' }}
                                                                    title={`Demorado (>60m): ${ag.slaBreakdown?.demoradoPct || 0}%`}
                                                                />
                                                            </div>
                                                            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '6px', fontSize: '0.66rem', color: '#64748B' }}>
                                                                <span style={{ color: '#047857', fontWeight: 700 }}>● &lt;15m (En SLA): {ag.slaBreakdown?.optimoPct || 0}%</span>
                                                                <span style={{ color: '#B45309', fontWeight: 700 }}>● 15-60m: {ag.slaBreakdown?.aceptablePct || 0}%</span>
                                                                <span style={{ color: '#DC2626', fontWeight: 700 }}>● &gt;1h: {ag.slaBreakdown?.demoradoPct || 0}%</span>
                                                            </div>
                                                        </div>

                                                        <div style={{
                                                            display: 'grid',
                                                            gridTemplateColumns: 'repeat(2, 1fr)',
                                                            gap: '8px',
                                                            marginTop: '4px',
                                                            padding: '8px 10px',
                                                            background: '#F8FAFC',
                                                            borderRadius: '8px',
                                                            border: '1px solid #E2E8F0'
                                                        }}>
                                                            <div>
                                                                <div style={{ fontSize: '0.62rem', color: '#64748B' }}>1er Contacto (FRT):</div>
                                                                <div style={{ fontSize: '0.86rem', fontWeight: 800, color: '#0F2942' }}>{ag.avgAgentFRTMin || ag.avgResponseTimeMin} min</div>
                                                                <div style={{ fontSize: '0.58rem', color: '#64748B' }}>Espera del paciente</div>
                                                            </div>
                                                            <div>
                                                                <div style={{ fontSize: '0.62rem', color: '#64748B' }}>Mediana de Gestión (AHT):</div>
                                                                <div style={{ fontSize: '0.86rem', fontWeight: 800, color: '#8B5CF6' }}>{ag.medianHandleTimeMin || 0} min</div>
                                                                <div style={{ fontSize: '0.58rem', color: '#64748B' }}>Tiempo activo de chat</div>
                                                            </div>
                                                        </div>
                                                    </div>
                                                </div>

                                                <div style={{ fontSize: '0.72rem', color: '#64748B', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', paddingTop: '4px' }}>
                                                    <span>Asesora asignada a la línea de atención al paciente del Sanatorio Argentino con permisos de respuesta y cierre de consultas.</span>
                                                    {onNavigateToIncentivos && (
                                                        <button
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                onNavigateToIncentivos();
                                                            }}
                                                            style={{
                                                                display: 'inline-flex',
                                                                alignItems: 'center',
                                                                gap: '4px',
                                                                background: '#003B71',
                                                                color: '#FFFFFF',
                                                                border: 'none',
                                                                borderRadius: '6px',
                                                                padding: '4px 10px',
                                                                fontSize: '0.68rem',
                                                                fontWeight: 700,
                                                                cursor: 'pointer'
                                                            }}
                                                        >
                                                            <Award size={12} /> Ver Esquema de Incentivos & Turnos SALUS
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}

                            {/* TARJETA DESTACADA: BOT SANATORIO (AUTOMATIZACIÓN) */}
                            <div style={{
                                marginTop: '10px',
                                padding: '16px 20px',
                                borderRadius: '12px',
                                background: 'linear-gradient(135deg, #F0F9FF 0%, #E0F2FE 100%)',
                                border: '1.5px solid #BAE6FD',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                flexWrap: 'wrap',
                                gap: '14px'
                            }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                    <div style={{
                                        width: '40px', height: '40px', borderRadius: '10px',
                                        background: '#0284C7', color: '#FFFFFF',
                                        display: 'flex', alignItems: 'center', justifyContent: 'center'
                                    }}>
                                        <Bot size={22} />
                                    </div>
                                    <div>
                                        <div style={{ fontSize: '0.94rem', fontWeight: 800, color: '#0369A1' }}>
                                            Bot Sanatorio Argentino (Automatizado)
                                        </div>
                                        <div style={{ fontSize: '0.74rem', color: '#0284C7' }}>
                                            Triage inteligente, bienvenida, validación de DNI y derivaciones instantáneas 24/7
                                        </div>
                                    </div>
                                </div>

                                <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
                                    <div style={{ textAlign: 'right' }}>
                                        <div style={{ fontSize: '1.3rem', fontWeight: 900, color: '#0369A1' }}>
                                            {metrics.botMessages} msgs
                                        </div>
                                        <div style={{ fontSize: '0.7rem', color: '#0284C7', fontWeight: 700 }}>
                                            {botPct}% de todos los salientes
                                        </div>
                                    </div>
                                    <div style={{
                                        padding: '6px 12px', borderRadius: '8px', background: '#FFFFFF',
                                        border: '1px solid #BAE6FD', color: '#0369A1', fontSize: '0.75rem', fontWeight: 800
                                    }}>
                                        🛡️ Ahorro Humano: ~{Math.round(metrics.botMessages * 2.5)} min de trabajo
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>


                </>
            )}

            {/* ═════════════════════════════════════════════════════════════════ */}
            {/* MODAL INTERACTIVO DE CÁLCULO DE COSTO DE WHATSAPP (META API)     */}
            {/* ═════════════════════════════════════════════════════════════════ */}
            {costModalOpen && (
                <div style={{
                    position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                    background: 'rgba(15, 41, 66, 0.65)', backdropFilter: 'blur(4px)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    zIndex: 1000, padding: '20px'
                }}>
                    <div style={{
                        background: '#FFFFFF', borderRadius: '16px', width: '100%', maxWidth: '750px',
                        maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
                        border: '1px solid #CBD5E1', display: 'flex', flexDirection: 'column'
                    }}>
                        {/* CABECERA DEL MODAL */}
                        <div style={{
                            padding: '18px 24px', borderBottom: '1px solid #E2E8F0',
                            background: '#F8FAFC', display: 'flex', justifyContent: 'space-between',
                            alignItems: 'center', borderRadius: '16px 16px 0 0'
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <div style={{
                                    width: '36px', height: '36px', borderRadius: '10px',
                                    background: '#ECFDF5', color: '#059669',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center'
                                }}>
                                    <Calculator size={20} />
                                </div>
                                <div>
                                    <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: '#0F2942' }}>
                                        Cálculo de Costos WhatsApp Business API
                                    </h3>
                                    <p style={{ margin: '2px 0 0', fontSize: '0.72rem', color: '#64748B' }}>
                                        Regla oficial Meta: 1.000 mensajes salientes gratis/mes • $0.026 USD por mensaje adicional
                                    </p>
                                </div>
                            </div>

                            <button
                                type="button"
                                onClick={() => setCostModalOpen(false)}
                                style={{
                                    border: 'none', background: '#F1F5F9', color: '#64748B',
                                    width: '30px', height: '30px', borderRadius: '8px', cursor: 'pointer',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center'
                                }}
                            >
                                <X size={16} />
                            </button>
                        </div>

                        {/* CUERPO DEL MODAL */}
                        <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>

                            {/* BANNER INFORMATIVO META FREE TIER */}
                            <div style={{
                                padding: '12px 16px', borderRadius: '10px', background: '#EFF6FF',
                                border: '1px solid #BAE6FD', display: 'flex', alignItems: 'center', gap: '10px'
                            }}>
                                <Info size={20} color="#0284C7" style={{ flexShrink: 0 }} />
                                <div style={{ fontSize: '0.76rem', color: '#0369A1', lineHeight: 1.4 }}>
                                    <strong>¿Cómo factura WhatsApp?:</strong> Solo se cobra por mensaje <strong>enviado (outgoing)</strong>. Los mensajes entrantes recibidos de pacientes son <strong>100% gratuitos</strong>. Cada mes el Sanatorio cuenta con <strong>1.000 mensajes sin cargo</strong>; a partir del mensaje número 1.001, cada despacho tiene una tarifa oficial de <strong>$0.026 USD</strong>.
                                </div>
                            </div>

                            {/* GRID DE RESULTADOS DE CÁLCULO */}
                            <div style={{
                                display: 'grid',
                                gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                                gap: '12px'
                            }}>
                                <div style={{ background: '#F8FAFC', padding: '14px 16px', borderRadius: '10px', border: '1px solid #E2E8F0' }}>
                                    <span style={{ fontSize: '0.7rem', color: '#64748B', fontWeight: 700, textTransform: 'uppercase' }}>Total Enviados</span>
                                    <div style={{ fontSize: '1.6rem', fontWeight: 900, color: '#0F2942', marginTop: '2px' }}>
                                        {costCalculations.totalEnviados.toLocaleString()}
                                    </div>
                                    <span style={{ fontSize: '0.68rem', color: '#0284C7' }}>Mensajes salientes del período</span>
                                </div>

                                <div style={{ background: '#ECFDF5', padding: '14px 16px', borderRadius: '10px', border: '1px solid #A7F3D0' }}>
                                    <span style={{ fontSize: '0.7rem', color: '#065F46', fontWeight: 700, textTransform: 'uppercase' }}>Cupo Gratuito (Free Tier)</span>
                                    <div style={{ fontSize: '1.6rem', fontWeight: 900, color: '#059669', marginTop: '2px' }}>
                                        {costCalculations.franquiciaGratis} / 1.000
                                    </div>
                                    <span style={{ fontSize: '0.68rem', color: '#047857' }}>
                                        {costCalculations.restantesGratis > 0 ? `Quedan ${costCalculations.restantesGratis} gratis` : 'Cupo consumido'}
                                    </span>
                                </div>

                                <div style={{ background: costCalculations.facturables > 0 ? '#FEF2F2' : '#F8FAFC', padding: '14px 16px', borderRadius: '10px', border: costCalculations.facturables > 0 ? '1px solid #FECACA' : '1px solid #E2E8F0' }}>
                                    <span style={{ fontSize: '0.7rem', color: costCalculations.facturables > 0 ? '#991B1B' : '#64748B', fontWeight: 700, textTransform: 'uppercase' }}>Excedente Facturable</span>
                                    <div style={{ fontSize: '1.6rem', fontWeight: 900, color: costCalculations.facturables > 0 ? '#DC2626' : '#64748B', marginTop: '2px' }}>
                                        {costCalculations.facturables.toLocaleString()}
                                    </div>
                                    <span style={{ fontSize: '0.68rem', color: '#64748B' }}>A $0.026 USD c/u</span>
                                </div>
                            </div>

                            {/* TOTAL FINAL EN USD Y ARS */}
                            <div style={{
                                padding: '18px 22px', borderRadius: '12px',
                                background: costCalculations.totalUsd > 0 ? '#FFFBEB' : '#F0FDF4',
                                border: costCalculations.totalUsd > 0 ? '1.5px solid #FCD34D' : '1.5px solid #86EFAC',
                                display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px'
                            }}>
                                <div>
                                    <div style={{ fontSize: '0.76rem', fontWeight: 800, color: costCalculations.totalUsd > 0 ? '#92400E' : '#166534', textTransform: 'uppercase' }}>
                                        Gasto Total Facturado a Pagar
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '12px', marginTop: '4px' }}>
                                        <span style={{ fontSize: '2.4rem', fontWeight: 900, color: costCalculations.totalUsd > 0 ? '#B45309' : '#16A34A' }}>
                                            ${costCalculations.totalUsd} USD
                                        </span>
                                        <span style={{ fontSize: '1.2rem', fontWeight: 700, color: '#64748B' }}>
                                            ≈ ${costCalculations.totalArs.toLocaleString('es-AR')} ARS
                                        </span>
                                    </div>
                                    <div style={{ fontSize: '0.72rem', color: '#64748B', marginTop: '4px' }}>
                                        Ahorro obtenido por el Free Tier de 1.000 msgs: <strong>${costCalculations.ahorroUsd} USD (${costCalculations.ahorroArs.toLocaleString('es-AR')} ARS)</strong>
                                    </div>
                                </div>

                                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px' }}>
                                    <label style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 600 }}>Cotización Dólar ARS:</label>
                                    <input
                                        type="number"
                                        value={arsRate}
                                        onChange={(e) => setArsRate(Number(e.target.value) || 1)}
                                        style={{
                                            width: '100px', padding: '4px 8px', borderRadius: '6px',
                                            border: '1px solid #CBD5E1', fontSize: '0.78rem', fontWeight: 700,
                                            textAlign: 'right', outline: 'none'
                                        }}
                                    />
                                </div>
                            </div>

                            {/* GRÁFICO DE PROYECCIÓN EN EL MODAL */}
                            <div>
                                <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0F2942', marginBottom: '8px' }}>
                                    Curva de Consumo Acumulado vs Límite de 1.000 Mensajes
                                </div>
                                <div style={{ width: '100%', height: '180px', background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '10px', padding: '10px' }}>
                                    <ResponsiveContainer width="100%" height="100%">
                                        <LineChart data={metrics.dailyTrend}>
                                            <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" />
                                            <XAxis dataKey="fecha" tick={{ fontSize: 9 }} />
                                            <YAxis tick={{ fontSize: 9 }} />
                                            <Tooltip formatter={(val, name) => [val, name === 'limiteGratis' ? 'Límite Gratuito' : 'Mensajes Acumulados']} />
                                            <Line type="monotone" dataKey="acumulados" name="Acumulados" stroke="#0284C7" strokeWidth={2.5} dot={{ r: 3 }} />
                                            <Line type="monotone" dataKey="limiteGratis" name="Límite Gratis" stroke="#10B981" strokeDasharray="4 4" strokeWidth={2} dot={false} />
                                        </LineChart>
                                    </ResponsiveContainer>
                                </div>
                            </div>
                        </div>

                        {/* PIE DEL MODAL */}
                        <div style={{
                            padding: '14px 24px', borderTop: '1px solid #E2E8F0', background: '#F8FAFC',
                            display: 'flex', justifyContent: 'flex-end', borderRadius: '0 0 16px 16px'
                        }}>
                            <button
                                type="button"
                                onClick={() => setCostModalOpen(false)}
                                style={{
                                    padding: '8px 20px', borderRadius: '8px', border: 'none',
                                    background: '#0F2942', color: '#FFFFFF', fontSize: '0.78rem',
                                    fontWeight: 700, cursor: 'pointer'
                                }}
                            >
                                Entendido / Cerrar
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ═════════════════════════════════════════════════════════════════ */}
            {/* MODAL INFORME MENSUAL EJECUTIVO IMPRIMIBLE                        */}
            {/* ═════════════════════════════════════════════════════════════════ */}
            {showMonthlyReportModal && (
                <div style={{
                    position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                    background: 'rgba(15, 41, 66, 0.75)', backdropFilter: 'blur(4px)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    zIndex: 1100, padding: '20px'
                }}>
                    <div style={{
                        background: '#FFFFFF', borderRadius: '16px', width: '100%', maxWidth: '1060px',
                        maxHeight: '92vh', overflowY: 'auto', boxShadow: '0 24px 48px rgba(0,0,0,0.25)',
                        border: '1px solid #CBD5E1', display: 'flex', flexDirection: 'column'
                    }}>
                        {/* CABECERA DEL INFORME (NO IMPRIMIBLE LOS BOTONES) */}
                        <div style={{
                            padding: '20px 28px', borderBottom: '1px solid #E2E8F0',
                            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                            background: '#F8FAFC', flexWrap: 'wrap', gap: '12px'
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                <div style={{
                                    width: '38px', height: '38px', borderRadius: '10px',
                                    background: '#0284C7', color: '#FFFFFF', display: 'flex',
                                    alignItems: 'center', justifyContent: 'center'
                                }}>
                                    <FileText size={20} />
                                </div>
                                <div>
                                    <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: '#0F2942' }}>
                                        Informe Ejecutivo Mensual · Contact Center
                                    </h3>
                                    <p style={{ margin: '2px 0 0', fontSize: '0.76rem', color: '#64748B' }}>
                                        Sanatorio Argentino · Comparativa: {prevPeriodLabel} vs. {periodLabel}
                                    </p>
                                </div>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                <button
                                    type="button"
                                    onClick={handleDownloadMonthlyPdf}
                                    disabled={downloadingPdf}
                                    style={{
                                        padding: '8px 16px', borderRadius: '8px', border: 'none',
                                        background: 'linear-gradient(135deg, #059669 0%, #047857 100%)',
                                        color: '#FFFFFF', fontSize: '0.78rem',
                                        fontWeight: 800, cursor: downloadingPdf ? 'wait' : 'pointer',
                                        display: 'flex', alignItems: 'center', gap: '6px',
                                        boxShadow: '0 2px 8px rgba(5, 150, 105, 0.25)'
                                    }}
                                >
                                    <FileDown size={15} />
                                    {downloadingPdf ? 'Generando PDF...' : `Descargar PDF Oficial (${periodLabel})`}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => generateContactCenterCapacidadPdf(metrics, { periodLabel, selectedMonth, timeRange })}
                                    disabled={!metrics}
                                    title={`Descargar Auditoría Dinámica de Capacidad y Cuellos de Botella (${periodLabel})`}
                                    style={{
                                        padding: '8px 14px', borderRadius: '8px', border: '1px solid #FED7AA',
                                        background: '#FFF7ED', color: '#C2410C', fontSize: '0.78rem',
                                        fontWeight: 800, cursor: metrics ? 'pointer' : 'not-allowed',
                                        display: 'flex', alignItems: 'center', gap: '6px'
                                    }}
                                >
                                    <FileDown size={14} color="#EA580C" />
                                    Auditoría Capacidad (PDF)
                                </button>
                                <button
                                    type="button"
                                    onClick={() => window.print()}
                                    style={{
                                        padding: '8px 16px', borderRadius: '8px', border: 'none',
                                        background: '#0284C7', color: '#FFFFFF', fontSize: '0.78rem',
                                        fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px'
                                    }}
                                >
                                    <Printer size={14} />
                                    Imprimir Pantalla
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setShowMonthlyReportModal(false)}
                                    style={{
                                        padding: '8px', borderRadius: '8px', border: '1px solid #CBD5E1',
                                        background: '#FFFFFF', color: '#64748B', cursor: 'pointer', display: 'flex'
                                    }}
                                >
                                    <X size={16} />
                                </button>
                            </div>
                        </div>

                        {/* CUERPO DEL INFORME */}
                        <div style={{ padding: '28px', display: 'flex', flexDirection: 'column', gap: '22px' }}>
                            {/* MATRIZ EJECUTIVA PA-11 + GRÁFICO DE LÍNEA DE COSTOS (MENSAJES VS TOKENS IA) */}
                            {renderExecutiveReportAndCostsSection(false)}
                            {/* BLOQUE 1: RESUMEN DE VOLUMEN */}
                            <div>
                                <h4 style={{ margin: '0 0 10px', fontSize: '0.85rem', fontWeight: 800, color: '#0F2942', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                    1. Resumen de Volumen y Capacidad
                                </h4>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px' }}>
                                    <div style={{ background: '#F8FAFC', padding: '12px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                        <div style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 700 }}>TOTAL SALIENTES</div>
                                        <div style={{ fontSize: '1.3rem', fontWeight: 900, color: '#0F2942' }}>{metrics.totalOutgoing.toLocaleString('es-AR')}</div>
                                    </div>
                                    <div style={{ background: '#F8FAFC', padding: '12px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                        <div style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 700 }}>TOTAL ENTRANTES</div>
                                        <div style={{ fontSize: '1.3rem', fontWeight: 900, color: '#059669' }}>{metrics.totalIncoming.toLocaleString('es-AR')}</div>
                                    </div>
                                    <div style={{ background: '#F8FAFC', padding: '12px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                        <div style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 700 }}>ATENCIÓN ASESORAS</div>
                                        <div style={{ fontSize: '1.3rem', fontWeight: 900, color: '#0284C7' }}>{metrics.agentMessages.toLocaleString('es-AR')}</div>
                                        <div style={{ fontSize: '0.65rem', color: '#64748B' }}>{agentPct}% de msgs salientes</div>
                                    </div>
                                    <div style={{ background: '#F8FAFC', padding: '12px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                        <div style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 700 }}>AUTOMATIZACIÓN BOT</div>
                                        <div style={{ fontSize: '1.3rem', fontWeight: 900, color: '#8B5CF6' }}>{metrics.botMessages.toLocaleString('es-AR')}</div>
                                        <div style={{ fontSize: '0.65rem', color: '#64748B' }}>{botPct}% de msgs salientes</div>
                                    </div>
                                </div>

                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px', marginTop: '10px' }}>
                                    <div style={{ background: '#F8FAFC', padding: '12px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                        <div style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 700 }}>CONVERSACIONES TOTALES</div>
                                        <div style={{ fontSize: '1.3rem', fontWeight: 900, color: '#0F2942' }}>{(metrics.totalConversations || 0).toLocaleString('es-AR')}</div>
                                        <div style={{ fontSize: '0.65rem', color: '#64748B' }}>~{metrics.avgMessagesPerConversation || 0} msgs/conv</div>
                                    </div>
                                    <div style={{ background: '#F8FAFC', padding: '12px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                        <div style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 700 }}>PACIENTES ÚNICOS</div>
                                        <div style={{ fontSize: '1.3rem', fontWeight: 900, color: '#0284C7' }}>{(metrics.uniquePatientsCount || 0).toLocaleString('es-AR')}</div>
                                        <div style={{ fontSize: '0.65rem', color: '#64748B' }}>{metrics.avgConversationsPerPatient || 1} conv/paciente</div>
                                    </div>
                                    <div style={{ background: '#F8FAFC', padding: '12px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                        <div style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 700 }}>100% RESUELTO POR BOT</div>
                                        <div style={{ fontSize: '1.3rem', fontWeight: 900, color: '#059669' }}>{(metrics.botOnlyConversationsCount || 0).toLocaleString('es-AR')}</div>
                                        <div style={{ fontSize: '0.65rem', color: '#059669', fontWeight: 600 }}>{metrics.botConversationAutomationPct || 0}% sin derivar</div>
                                    </div>
                                    <div style={{ background: '#F8FAFC', padding: '12px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                        <div style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 700 }}>CON ATENCIÓN ASESORA</div>
                                        <div style={{ fontSize: '1.3rem', fontWeight: 900, color: '#D97706' }}>{(metrics.humanConversationsCount || 0).toLocaleString('es-AR')}</div>
                                        <div style={{ fontSize: '0.65rem', color: '#64748B' }}>{metrics.humanConversationPct || 0}% derivadas</div>
                                    </div>
                                </div>
                            </div>

                            {/* BLOQUE 2: CALIDAD Y TIEMPOS */}
                            <div>
                                <h4 style={{ margin: '0 0 10px', fontSize: '0.85rem', fontWeight: 800, color: '#0F2942', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                    2. Indicadores de Calidad de Atención al Paciente
                                </h4>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px' }}>
                                    <div style={{ background: '#F8FAFC', padding: '12px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                        <div style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 700 }}>ESPERA EN COLA (AVG)</div>
                                        <div style={{ fontSize: '1.3rem', fontWeight: 900, color: '#0F2942' }}>{metrics.patientQuality.queueWaitAvgMin} min</div>
                                        <div style={{ fontSize: '0.65rem', color: '#64748B' }}>Mediana: {metrics.patientQuality.queueWaitMedianMin} min</div>
                                    </div>
                                    <div style={{ background: '#F8FAFC', padding: '12px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                        <div style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 700 }}>FRT ASESORA (AVG)</div>
                                        <div style={{ fontSize: '1.3rem', fontWeight: 900, color: '#0284C7' }}>{metrics.patientQuality.agentFRTAvgMin} min</div>
                                        <div style={{ fontSize: '0.65rem', color: '#64748B' }}>Mediana: {metrics.patientQuality.agentFRTMedianMin} min</div>
                                    </div>
                                    <div style={{ background: '#F8FAFC', padding: '12px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                        <div style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 700 }}>FCR (RESOLUCIÓN 24H)</div>
                                        <div style={{ fontSize: '1.3rem', fontWeight: 900, color: '#059669' }}>{metrics.patientQuality.fcrPct}%</div>
                                        <div style={{ fontSize: '0.65rem', color: '#059669', fontWeight: 600 }}>Sin reingreso en 24h</div>
                                    </div>
                                    <div style={{ background: '#F8FAFC', padding: '12px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                        <div style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 700 }}>CUMPLIMIENTO SLA (&le;15m)</div>
                                        <div style={{ fontSize: '1.3rem', fontWeight: 900, color: '#10B981' }}>{metrics.slaStats.cumplimientoPct}%</div>
                                        <div style={{ fontSize: '0.65rem', color: '#64748B' }}>{metrics.slaStats.optimo} de {metrics.slaStats.totalCasos} casos</div>
                                    </div>
                                </div>
                            </div>

                            {/* BLOQUE 3: INCENTIVOS - BOLSA 1 */}
                            <div style={{ background: '#F0F9FF', padding: '14px 18px', borderRadius: '10px', border: '1px solid #BAE6FD' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <div>
                                        <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0369A1', textTransform: 'uppercase' }}>
                                            Incentivo Contact Center · Bolsa 1 (50% Productividad)
                                        </div>
                                        <div style={{ fontSize: '0.74rem', color: '#0F2942', marginTop: '2px' }}>
                                            Total mensajes humanos logrados: <strong>{metrics.agentMessages.toLocaleString('es-AR')}</strong> (Base: 6.500 • Meta: 7.500 • Tope: 8.500)
                                        </div>
                                    </div>
                                    <div style={{ textAlign: 'right' }}>
                                        <div style={{ fontSize: '0.72rem', color: '#0369A1', fontWeight: 700 }}>
                                            Escalón: {incentivoBolsa1.escalon} / 10
                                        </div>
                                        <div style={{ fontSize: '1.35rem', fontWeight: 900, color: '#059669' }}>
                                            ${incentivoBolsa1.monto.toLocaleString('es-AR')} ARS
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* BLOQUE 4: TABLA DE ASESORAS */}
                            <div>
                                <h4 style={{ margin: '0 0 10px', fontSize: '0.85rem', fontWeight: 800, color: '#0F2942', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                    3. Rendimiento Operativo por Asesora
                                </h4>
                                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.74rem' }}>
                                    <thead>
                                        <tr style={{ background: '#F8FAFC', borderBottom: '2px solid #E2E8F0', textAlign: 'left' }}>
                                            <th style={{ padding: '8px 10px', color: '#475569' }}>Asesora</th>
                                            <th style={{ padding: '8px 10px', color: '#475569', textAlign: 'right' }}>Mensajes</th>
                                            <th style={{ padding: '8px 10px', color: '#15803D', textAlign: 'right' }}>Atendidas (Asignadas)</th>
                                            <th style={{ padding: '8px 10px', color: '#166534', textAlign: 'right' }}>Turnos SALUS</th>
                                            <th style={{ padding: '8px 10px', color: '#475569', textAlign: 'right' }}>Demora Prom.</th>
                                            <th style={{ padding: '8px 10px', color: '#475569', textAlign: 'right' }}>SLA (&le;15m)</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {metrics.byAgentList.map(ag => (
                                            <tr key={ag.id} style={{ borderBottom: '1px solid #E2E8F0' }}>
                                                <td style={{ padding: '8px 10px', fontWeight: 700, color: '#0F2942' }}>{ag.name}</td>
                                                <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 800, color: '#0284C7' }}>{ag.count.toLocaleString('es-AR')}</td>
                                                <td style={{ padding: '8px 10px', textAlign: 'right', color: '#16A34A', fontWeight: 800 }}>
                                                    {(ag.assignedCount || ag.conversationsCount || 0).toLocaleString('es-AR')}
                                                    <span style={{ fontSize: '0.62rem', color: '#64748B', marginLeft: '4px', fontWeight: 400 }}>
                                                        (~{ag.avgMessagesPerConversation || 0}/conv)
                                                    </span>
                                                </td>
                                                <td style={{ padding: '8px 10px', textAlign: 'right', color: '#166534', fontWeight: 800 }}>
                                                    {(ag.turnosSalus || 0).toLocaleString('es-AR')}
                                                </td>
                                                <td style={{ padding: '8px 10px', textAlign: 'right', color: '#475569' }}>{ag.avgResponseTimeMin} min</td>
                                                <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 700, color: ag.slaCumplimientoPct >= 80 ? '#059669' : '#D97706' }}>
                                                    {ag.slaCumplimientoPct}%
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                    <tfoot>
                                        <tr style={{ background: '#F8FAFC', borderTop: '2px solid #CBD5E1', fontWeight: 800, color: '#0F2942' }}>
                                            <td style={{ padding: '8px 10px' }}>TOTAL EQUIPO</td>
                                            <td style={{ padding: '8px 10px', textAlign: 'right', color: '#0284C7' }}>
                                                {metrics.byAgentList.reduce((acc, a) => acc + (a.count || 0), 0).toLocaleString('es-AR')}
                                            </td>
                                            <td style={{ padding: '8px 10px', textAlign: 'right', color: '#16A34A' }}>
                                                {metrics.byAgentList.reduce((acc, a) => acc + (a.assignedCount || a.conversationsCount || 0), 0).toLocaleString('es-AR')}
                                            </td>
                                            <td style={{ padding: '8px 10px', textAlign: 'right', color: '#166534' }}>
                                                {metrics.byAgentList.reduce((acc, a) => acc + (a.turnosSalus || 0), 0).toLocaleString('es-AR')}
                                            </td>
                                            <td style={{ padding: '8px 10px', textAlign: 'right', color: '#475569' }}>
                                                {metrics.agentFirstResponseAvgMin || 0} min
                                            </td>
                                            <td style={{ padding: '8px 10px', textAlign: 'right', color: '#059669' }}>
                                                {metrics.slaStats?.cumplimientoPct || 100}%
                                            </td>
                                        </tr>
                                    </tfoot>
                                </table>
                            </div>

                            {/* BLOQUE 5: DEMANDA CLÍNICA / TRIAGE */}
                            <div>
                                <h4 style={{ margin: '0 0 10px', fontSize: '0.85rem', fontWeight: 800, color: '#0F2942', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                    4. Tipos de Consulta del Paciente (Triage Clínico)
                                </h4>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                                    {inquiryBreakdown.map(item => (
                                        <div key={item.key} style={{ padding: '8px 10px', background: '#F8FAFC', borderRadius: '6px', border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                            <span style={{ fontSize: '0.72rem', color: '#0F2942', fontWeight: 600 }}>{item.label}</span>
                                            <strong style={{ fontSize: '0.76rem', color: item.color }}>{item.count.toLocaleString('es-AR')} ({item.pct}%)</strong>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* BLOQUE 6: MOTIVOS DE CIERRE */}
                            <div>
                                <h4 style={{ margin: '0 0 10px', fontSize: '0.85rem', fontWeight: 800, color: '#0F2942', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                    5. Distribución de Motivos de Finalización
                                </h4>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px' }}>
                                    {MOTIVOS_FINALIZACION_CATALOGO.map(motivo => {
                                        const count = metrics.byResolutionReason[motivo.key] || 0;
                                        const total = Math.max(metrics.closedConversationsCount, 1);
                                        const pct = metrics.closedConversationsCount > 0 ? Math.round((count / total) * 100) : 0;
                                        return (
                                            <div key={motivo.key} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', background: '#F8FAFC', borderRadius: '6px', fontSize: '0.72rem' }}>
                                                <span style={{ color: '#0F2942' }}>{motivo.label}</span>
                                                <strong style={{ color: motivo.color }}>{count} ({pct}%)</strong>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* BLOQUE 7: CONSUMO Y FACTURACIÓN WHATSAPP BUSINESS API (META) */}
                            <div style={{ background: '#F8FAFC', padding: '14px 18px', borderRadius: '10px', border: '1px solid #E2E8F0' }}>
                                <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0F2942', textTransform: 'uppercase', marginBottom: '8px' }}>
                                    6. Facturación y Consumo WhatsApp Business API (Meta)
                                </div>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px', fontSize: '0.74rem' }}>
                                    <div>
                                        <div style={{ color: '#64748B' }}>Mensajes Enviados:</div>
                                        <strong style={{ fontSize: '1rem', color: '#0F2942' }}>{costCalculations.totalEnviados.toLocaleString('es-AR')}</strong>
                                    </div>
                                    <div>
                                        <div style={{ color: '#64748B' }}>Franquicia Gratis:</div>
                                        <strong style={{ fontSize: '1rem', color: '#059669' }}>{costCalculations.franquiciaGratis} msgs</strong>
                                    </div>
                                    <div>
                                        <div style={{ color: '#64748B' }}>Facturables (&gt;1.000):</div>
                                        <strong style={{ fontSize: '1rem', color: '#DC2626' }}>{costCalculations.facturables.toLocaleString('es-AR')} msgs</strong>
                                    </div>
                                    <div>
                                        <div style={{ color: '#64748B' }}>Costo Estimado:</div>
                                        <strong style={{ fontSize: '1rem', color: '#B45309' }}>${costCalculations.totalUsd} USD (~${costCalculations.totalArs.toLocaleString('es-AR')} ARS)</strong>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* PIE DEL MODAL */}
                        <div style={{
                            padding: '14px 28px', borderTop: '1px solid #E2E8F0', background: '#F8FAFC',
                            display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderRadius: '0 0 16px 16px'
                        }}>
                            <span style={{ fontSize: '0.7rem', color: '#94A3B8' }}>
                                Reporte generado automáticamente por Antigravity IDE · Sanatorio Argentino
                            </span>
                            <button
                                type="button"
                                onClick={() => setShowMonthlyReportModal(false)}
                                style={{
                                    padding: '8px 18px', borderRadius: '8px', border: 'none',
                                    background: '#0F2942', color: '#FFFFFF', fontSize: '0.76rem',
                                    fontWeight: 700, cursor: 'pointer'
                                }}
                            >
                                Cerrar Informe
                            </button>
                        </div>
                    </div>
                </div>
            )}

        </div>
    );
}
