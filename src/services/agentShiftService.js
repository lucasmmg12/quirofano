/**
 * agentShiftService.js
 * Servicio de métricas de Final de Turno e Insights Diarios para las operadoras
 * del Contact Center de Sanatorio Argentino.
 * 
 * Extrae:
 *  1. Mensajes enviados en el día (whatsapp_messages)
 *  2. Conversaciones finalizadas en el día (contact_center_conversations)
 *  3. Tipos de consultas recibidas y gestionadas
 *  4. Turnos agendados en SALUS en tiempo real
 *  5. Insights inteligentes de desempeño, franja horaria pico y diagnóstico de turno
 */

import { supabase } from '../lib/supabase';
import { getSalusSyncBaseUrl, getAdmQuiHeaders } from './salusSync';

/**
 * Normaliza nombres de agente para matching flexible
 */
function normalizeAgentName(name) {
    if (!name) return '';
    return name
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();
}

export const getLocalDateString = (d = new Date()) => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

export const getUtcRangeForLocalDate = (dateStr) => {
    const cleanStr = dateStr || getLocalDateString();
    const [y, m, d] = cleanStr.split('-').map(Number);
    // San Juan / Argentina es UTC-3 (00:00:00 local = 03:00:00 UTC)
    const startDate = new Date(Date.UTC(y, m - 1, d, 3, 0, 0, 0));
    const nextD = new Date(Date.UTC(y, m - 1, d + 1, 2, 59, 59, 999));
    return {
        startIso: startDate.toISOString(),
        endIso: nextD.toISOString()
    };
};

async function fetchAllRows(buildQueryFn, pageSize = 1000, maxTotal = 6000) {
    let allRows = [];
    let from = 0;
    while (allRows.length < maxTotal) {
        const query = buildQueryFn().range(from, from + pageSize - 1);
        const { data, error } = await query;
        if (error) {
            console.warn('[agentShiftService] Error en fetchAllRows:', error);
            break;
        }
        if (!data || data.length === 0) break;
        allRows.push(...data);
        if (data.length < pageSize) break;
        from += pageSize;
    }
    return allRows;
}

/**
 * Obtiene los turnos creados hoy por agente en SALUS
 * 1. Si forceRefresh es true (o la caché de Supabase tiene >40s para hoy), consulta en vivo al sync-server
 * 2. Fallback rápido a Supabase app_config (cc_turnos_contact_center_${fecha} / cc_turnos_contact_center_hoy / cc_turnos_hoy)
 */
export async function fetchTurnosSalusHoy(dateStr = null, { forceRefresh = false } = {}) {
    const currentToday = getLocalDateString();
    const targetDate = dateStr || currentToday;
    const isToday = targetDate === currentToday;

    const tryLiveSyncServer = async () => {
        const base = getSalusSyncBaseUrl();
        if (!base) return null;
        try {
            const url = `${base}/api/salus/turnos-agentes-hoy?fecha=${targetDate}`;
            const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
            const timeoutId = controller ? setTimeout(() => controller.abort(), 3500) : null;
            const res = await fetch(url, { headers: getAdmQuiHeaders(), signal: controller ? controller.signal : undefined });
            if (timeoutId) clearTimeout(timeoutId);
            if (res.ok) {
                const json = await res.json();
                if (json.success && json.data) {
                    return json.data;
                }
            }
        } catch (_) { }
        return null;
    };

    // Si el usuario pidió refresco forzado, intentar primero lectura directa en vivo desde SALUS
    if (forceRefresh) {
        const liveData = await tryLiveSyncServer();
        if (liveData) return liveData;
    }

    // 1. Consulta optimizada en batch a Supabase (claves hoy, específica de fecha y fallback general)
    let cachedData = null;
    let cachedAgeMs = Infinity;
    try {
        const keysToTry = [
            `cc_turnos_contact_center_${targetDate}`,
            'cc_turnos_contact_center_hoy',
            'cc_turnos_hoy'
        ];

        const { data: rows, error } = await supabase
            .from('app_config')
            .select('key, value, updated_at')
            .in('key', keysToTry);

        if (!error && Array.isArray(rows) && rows.length > 0) {
            const sortedRows = [...rows].sort((a, b) => new Date(b.updated_at || 0) - new Date(a.updated_at || 0));

            for (const row of sortedRows) {
                if (row?.value) {
                    const parsed = typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
                    if (parsed && Array.isArray(parsed.agentes)) {
                        if (!parsed.fecha || parsed.fecha === targetDate || (isToday && parsed.fecha === currentToday)) {
                            cachedData = parsed;
                            const ts = parsed.synced_at || row.updated_at;
                            cachedAgeMs = ts ? Math.max(0, Date.now() - new Date(ts).getTime()) : Infinity;
                            break;
                        }
                    }
                }
            }
        }
    } catch (err) {
        console.warn(`[agentShiftService] Error leyendo turnos de Supabase app_config (${targetDate}):`, err);
    }

    // Si es hoy y la caché tiene más de 40 segundos (o no hay caché), intentar refresco en vivo desde sync-server
    if (!cachedData || (isToday && cachedAgeMs > 40 * 1000)) {
        const liveData = await tryLiveSyncServer();
        if (liveData) return liveData;
    }

    if (cachedData) return cachedData;

    return { fecha: targetDate, total: 0, agentes: [] };
}

function resolveCanonicalAgentId(rawNameOrId, rawPayload = null) {
    const fromPayload = String(rawPayload?.agent || '').toLowerCase().trim().split('@')[0];
    const fromName = normalizeAgentName(rawNameOrId).split('@')[0];
    const probe = `${fromPayload} ${fromName}`;
    if (probe.includes('daguilera') || probe.includes('daniela') || probe.includes('aguilera')) return 'daguilera';
    if (probe.includes('vjacques') || probe.includes('virginia') || probe.includes('jacques')) return 'vjacques';
    if (probe.includes('eleal') || probe.includes('erica') || probe.includes('leal')) return 'eleal';
    if (probe.includes('solivier') || probe.includes('sofia') || probe.includes('olivier') || probe.includes('olivieri')) return 'solivier';
    if (probe.includes('macosta') || probe.includes('antonella') || probe.includes('acosta')) return 'macosta';
    return null;
}

/**
 * Obtiene el resumen consolidado de Final de Turno de una operadora
 */
export async function getAgentDailyShiftMetrics({
    agentId,
    agentName,
    dateStr = null,
    forceRefresh = false
}) {
    const targetDate = dateStr || getLocalDateString();
    const { startIso, endIso } = getUtcRangeForLocalDate(targetDate);

    const isTeamOverview = agentId === 'todos' || agentId === 'equipo' || agentId === 'all';
    const cleanFirstName = isTeamOverview ? 'Equipo' : (agentName || '').split(' ')[0].trim();
    const normalizedAgentName = normalizeAgentName(agentName);
    const targetCanonicalId = isTeamOverview ? null : (resolveCanonicalAgentId(agentId || agentName) || (agentId || '').toLowerCase());

    // Ejecución en paralelo de consultas clave con paginación y RPC oficial (paridad 1:1 con pestaña Métricas)
    const [
        turnosSalusData,
        agentSessionsRpcRes,
        outgoingMessages,
        incomingMessages,
        closedConversations,
        attendedConversations,
        createdConversations
    ] = await Promise.all([
        fetchTurnosSalusHoy(targetDate, { forceRefresh }),

        // 0. RPC oficial de sesiones reales atendidas por agente (misma fuente exacta que ContactCenterMetricsTab)
        supabase.rpc('get_contact_center_agent_sessions', {
            p_start: startIso,
            p_end: endIso,
            p_gap_hours: 1
        }).then(r => r).catch(() => ({ data: null })),

        // 1. Mensajes salientes del Contact Center en la jornada (filtrado estricto a line_id='contact_center')
        fetchAllRows(() => {
            return supabase
                .from('whatsapp_messages')
                .select('id, created_at, content, sender_name, phone, line_id, raw_payload')
                .eq('line_id', 'contact_center')
                .gte('created_at', startIso)
                .lte('created_at', endIso)
                .eq('direction', 'outgoing');
        }),

        // 2. Mensajes entrantes recibidos en la jornada (filtrado estricto a line_id='contact_center')
        fetchAllRows(() => {
            return supabase
                .from('whatsapp_messages')
                .select('id, created_at, phone, line_id')
                .eq('line_id', 'contact_center')
                .gte('created_at', startIso)
                .lte('created_at', endIso)
                .eq('direction', 'incoming');
        }),

        // 3. Conversaciones cerradas/finalizadas en la jornada
        fetchAllRows(() => {
            return supabase
                .from('contact_center_conversations')
                .select('phone, nombre_completo, dni, closed_at, closed_by_agent_id, closed_by_agent_name, resolution_reason, motivo_consulta, ai_summary, tags, created_at, updated_at')
                .gte('closed_at', startIso)
                .lte('closed_at', endIso);
        }),

        // 4. Conversaciones asignadas o actualizadas donde intervino en la jornada
        fetchAllRows(() => {
            return supabase
                .from('contact_center_conversations')
                .select('phone, nombre_completo, dni, status, assigned_agent_id, assigned_agent_name, closed_by_agent_name, motivo_consulta, ai_summary, tags, updated_at, created_at, resolution_reason')
                .gte('updated_at', startIso)
                .lte('updated_at', endIso);
        }),

        // 5. Conversaciones creadas/iniciadas en la jornada (nuevos ingresos)
        fetchAllRows(() => {
            return supabase
                .from('contact_center_conversations')
                .select('phone, nombre_completo, dni, status, assigned_agent_id, assigned_agent_name, created_at')
                .gte('created_at', startIso)
                .lte('created_at', endIso);
        })
    ]);

    // Filtrar mensajes de esta agente específica (o de todo el equipo humano del Contact Center)
    const agentOutgoingMessages = outgoingMessages.filter(msg => {
        const sName = (msg.sender_name || '').toLowerCase();
        const isBot = sName.includes('bot') || msg.raw_payload?.is_bot === true || msg.raw_payload?.is_bot === 'true';
        if (isBot) return false;

        const msgCanonicalId = resolveCanonicalAgentId(msg.sender_name, msg.raw_payload);
        if (isTeamOverview) {
            return Boolean(msgCanonicalId || (msg.sender_name && sName !== 'bot sanatorio'));
        }
        if (targetCanonicalId && msgCanonicalId) {
            return msgCanonicalId === targetCanonicalId;
        }
        const sender = normalizeAgentName(msg.sender_name);
        return (
            (cleanFirstName && sender.includes(normalizeAgentName(cleanFirstName))) ||
            (agentId && sender.includes(agentId.toLowerCase())) ||
            (normalizedAgentName && sender.includes(normalizedAgentName))
        );
    });

    const agentOutgoingPhonesSet = new Set(
        agentOutgoingMessages.map(m => m.phone).filter(Boolean)
    );

    // Desglose de mensajes por hora (para ritmo y curva de actividad)
    const hourlyDistribution = {};
    for (let h = 7; h <= 21; h++) {
        const hourLabel = `${String(h).padStart(2, '0')}:00`;
        hourlyDistribution[hourLabel] = 0;
    }

    let peakHour = null;
    let peakHourCount = 0;

    agentOutgoingMessages.forEach(msg => {
        const d = new Date(msg.created_at);
        const hour = d.getHours();
        const label = `${String(hour).padStart(2, '0')}:00`;
        hourlyDistribution[label] = (hourlyDistribution[label] || 0) + 1;
        if (hourlyDistribution[label] > peakHourCount) {
            peakHourCount = hourlyDistribution[label];
            peakHour = label;
        }
    });

    // Filtrar conversaciones finalizadas por esta agente (o todas si es resumen del día)
    const agentClosedConversations = (closedConversations || []).filter(conv => {
        if (isTeamOverview) return true;
        const closerName = normalizeAgentName(conv.closed_by_agent_name);
        const closerId = (conv.closed_by_agent_id || '').toLowerCase();
        const isClosedByAgent = (
            (cleanFirstName && closerName.includes(normalizeAgentName(cleanFirstName))) ||
            (agentId && closerId === agentId.toLowerCase()) ||
            (normalizedAgentName && closerName.includes(normalizedAgentName))
        );
        if (isClosedByAgent) return true;
        if (agentOutgoingPhonesSet.has(conv.phone)) return true;
        return false;
    });

    // Filtrar conversaciones gestionadas/atendidas hoy
    const agentAttendedConversations = (attendedConversations || []).filter(conv => {
        if (isTeamOverview) return true;
        if (agentOutgoingPhonesSet.has(conv.phone)) return true;
        const assignedName = normalizeAgentName(conv.assigned_agent_name);
        const assignedId = (conv.assigned_agent_id || '').toLowerCase();
        const closerName = normalizeAgentName(conv.closed_by_agent_name);
        return (
            (cleanFirstName && (assignedName.includes(normalizeAgentName(cleanFirstName))) || closerName.includes(normalizeAgentName(cleanFirstName))) ||
            (agentId && assignedId === agentId.toLowerCase()) ||
            (normalizedAgentName && (assignedName.includes(normalizedAgentName) || closerName.includes(normalizedAgentName)))
        );
    });

    // Turnos otorgados en SALUS (por esta operadora o por todo el equipo)
    let turnosSalusCount = 0;
    let turnosCanceladosCount = 0;
    let turnosSalusDetalle = [];
    let canceladosSalusDetalle = [];

    if (isTeamOverview) {
        turnosSalusCount = turnosSalusData?.total || 0;
        turnosCanceladosCount = turnosSalusData?.totalCancelados || 0;
        (turnosSalusData?.agentes || []).forEach(a => {
            if (Array.isArray(a.turnosDetalle)) turnosSalusDetalle.push(...a.turnosDetalle);
            if (Array.isArray(a.canceladosDetalle)) canceladosSalusDetalle.push(...a.canceladosDetalle);
        });
        // Ordenar por hora de creación descendente
        turnosSalusDetalle.sort((a, b) => (b.horaCreacion || '').localeCompare(a.horaCreacion || ''));
        canceladosSalusDetalle.sort((a, b) => (b.horaVisita || '').localeCompare(a.horaVisita || ''));
    } else {
        const agSalus = (turnosSalusData?.agentes || []).find(a => {
            const salusName = normalizeAgentName(a.name);
            const salusId = (a.id || '').toLowerCase();
            return (
                salusId === (agentId || '').toLowerCase() ||
                (agentId === 'daguilera' && (salusId === 'daguilera' || salusName.includes('aguilera') || salusName.includes('daniela'))) ||
                (cleanFirstName && salusName.includes(normalizeAgentName(cleanFirstName))) ||
                (normalizedAgentName && (salusName.includes(normalizedAgentName) || normalizedAgentName.includes(salusName)))
            );
        });
        turnosSalusCount = agSalus ? agSalus.turnos : 0;
        turnosCanceladosCount = agSalus ? (agSalus.cancelados || 0) : 0;
        turnosSalusDetalle = agSalus?.turnosDetalle || [];
        canceladosSalusDetalle = agSalus?.canceladosDetalle || [];
    }

    // Categorización de tipos de consultas recibidas
    // Categorización de tipos de consultas recibidas (con detalle nominal de pacientes)
    const categorias = {
        turnosNuevos: { label: 'Turnos', count: 0, color: '#0284C7', icon: 'Calendar', conversaciones: [] },
        estudiosAutorizaciones: { label: 'Autorizaciones', count: 0, color: '#8B5CF6', icon: 'FileText', conversaciones: [] },
        reprogramacionesCancelaciones: { label: 'Reprogramaciones', count: 0, color: '#F59E0B', icon: 'RotateCcw', conversaciones: [] },
        consultasInformativas: { label: 'Consultas Generales', count: 0, color: '#10B981', icon: 'HelpCircle', conversaciones: [] },
        guardiaUrgencias: { label: 'Guardias', count: 0, color: '#EF4444', icon: 'AlertTriangle', conversaciones: [] },
        otros: { label: 'Otras Gestiones', count: 0, color: '#64748B', icon: 'MoreHorizontal', conversaciones: [] }
    };

    // Analizar consultas entre las gestionadas y finalizadas
    const uniqueConsultasMap = new Map();
    [...agentAttendedConversations, ...agentClosedConversations].forEach(c => {
        if (!uniqueConsultasMap.has(c.phone)) {
            uniqueConsultasMap.set(c.phone, c);
        }
    });

    // Resolver remitentes/nombres desde mensajes salientes/entrantes si faltan en conversaciones
    const phoneToSenderMap = {};
    (outgoingMessages || []).forEach(m => {
        if (m.phone && m.sender_name && !phoneToSenderMap[m.phone]) {
            const sn = m.sender_name.trim();
            if (!sn.toLowerCase().includes('bot') && sn !== 'Sanatorio Argentino') {
                phoneToSenderMap[m.phone] = sn;
            }
        }
    });

    uniqueConsultasMap.forEach(conv => {
        const text = `${conv.motivo_consulta || ''} ${conv.ai_summary?.tipo_tramite || ''} ${(conv.tags || []).join(' ')}`.toLowerCase();

        // Resolver el mejor nombre del paciente
        const aiName = conv.ai_summary?.paciente || conv.ai_summary?.nombre_paciente || conv.ai_summary?.titular?.nombre;
        let pacienteNombre = conv.nombre_completo?.trim();
        if (!pacienteNombre && aiName && typeof aiName === 'string' && aiName.trim().length > 1) {
            pacienteNombre = aiName.trim();
        }
        if (!pacienteNombre && phoneToSenderMap[conv.phone]) {
            pacienteNombre = phoneToSenderMap[conv.phone];
        }
        if (!pacienteNombre) {
            pacienteNombre = 'Paciente WhatsApp';
        }

        const consultaItem = {
            id: conv.id || conv.phone,
            phone: conv.phone,
            paciente: pacienteNombre,
            dni: conv.dni || conv.ai_summary?.dni || null,
            motivo: conv.motivo_consulta || conv.ai_summary?.tipo_tramite || conv.ai_summary?.motivo || 'Consulta general recibida por WhatsApp',
            resumen: conv.ai_summary?.resumen || conv.ai_summary?.motivo || conv.motivo_consulta || 'Sin detalle adicional',
            status: conv.status || (conv.closed_at ? 'cerrado' : 'abierto'),
            resolution_reason: conv.resolution_reason || null,
            closed_at: conv.closed_at || null,
            updated_at: conv.updated_at || conv.created_at || null,
            agente: conv.assigned_agent_name || conv.closed_by_agent_name || null,
            tags: Array.isArray(conv.tags) ? conv.tags : []
        };

        if (text.includes('reprogram') || text.includes('cancel')) {
            categorias.reprogramacionesCancelaciones.count++;
            categorias.reprogramacionesCancelaciones.conversaciones.push(consultaItem);
        } else if (text.includes('guardia') || text.includes('urgenc') || text.includes('mord')) {
            categorias.guardiaUrgencias.count++;
            categorias.guardiaUrgencias.conversaciones.push(consultaItem);
        } else if (text.includes('autoriz') || text.includes('estudio') || text.includes('ecograf') || text.includes('radiograf') || text.includes('laboratorio') || text.includes('orden')) {
            categorias.estudiosAutorizaciones.count++;
            categorias.estudiosAutorizaciones.conversaciones.push(consultaItem);
        } else if (text.includes('turno') || text.includes('cita') || text.includes('solicitud') || text.includes('medico') || text.includes('doctor')) {
            categorias.turnosNuevos.count++;
            categorias.turnosNuevos.conversaciones.push(consultaItem);
        } else if (text.includes('consulta') || text.includes('asesor') || text.includes('inform') || text.includes('horario') || text.includes('precio')) {
            categorias.consultasInformativas.count++;
            categorias.consultasInformativas.conversaciones.push(consultaItem);
        } else {
            categorias.otros.count++;
            categorias.otros.conversaciones.push(consultaItem);
        }
    });

    const totalConsultasClasificadas = Object.values(categorias).reduce((acc, cat) => acc + cat.count, 0);

    // Histograma de resolución del turno del agente (<5m, 5-30m, 30-60m, 1-4h, 4-12h, +24h)
    const agentResHistogramCounts = {
        under5m: 0,
        de5a30m: 0,
        de30a60m: 0,
        de1a4h: 0,
        de4a12h: 0,
        mas24h: 0
    };
    let agentArchivedOver24h = 0;

    // Desglose de motivos de resolución
    const resolucionesMap = {};
    agentClosedConversations.forEach(c => {
        const r = c.resolution_reason || 'Finalizado sin motivo especificado';
        resolucionesMap[r] = (resolucionesMap[r] || 0) + 1;

        const rLower = r.toLowerCase();
        const is24h = rLower.includes('24h') || rLower.includes('inactividad') || rLower.includes('barrido') || rLower.includes('expir');

        let totalMin = null;
        if (c.created_at && c.closed_at) {
            totalMin = Math.round((new Date(c.closed_at) - new Date(c.created_at)) / 60000);
        }

        if (is24h || (totalMin !== null && totalMin >= 1440)) {
            agentArchivedOver24h++;
            agentResHistogramCounts.mas24h++;
        } else if (totalMin !== null && totalMin >= 0) {
            if (totalMin < 5) agentResHistogramCounts.under5m++;
            else if (totalMin < 30) agentResHistogramCounts.de5a30m++;
            else if (totalMin < 60) agentResHistogramCounts.de30a60m++;
            else if (totalMin < 240) agentResHistogramCounts.de1a4h++;
            else if (totalMin < 720) agentResHistogramCounts.de4a12h++;
            else {
                agentArchivedOver24h++;
                agentResHistogramCounts.mas24h++;
            }
        } else {
            agentResHistogramCounts.de5a30m++;
        }
    });

    const agentResolutionHistogram = [
        { range: '< 5 min', count: agentResHistogramCounts.under5m, color: '#10B981' },
        { range: '5-30 min', count: agentResHistogramCounts.de5a30m, color: '#059669' },
        { range: '30-60 min', count: agentResHistogramCounts.de30a60m, color: '#0284C7' },
        { range: '1-4 hs', count: agentResHistogramCounts.de1a4h, color: '#F59E0B' },
        { range: '4-12 hs', count: agentResHistogramCounts.de4a12h, color: '#F97316' },
        { range: '+24 hs (Inactivos)', count: agentResHistogramCounts.mas24h, color: '#64748B' }
    ];

    // Chats actualmente asignados sin cerrar (para verificar si la bandeja queda limpia)
    const chatsActivosSinCerrar = agentAttendedConversations.filter(c => !['cerrado', 'archivado', 'finalizado', 'resuelto'].includes(c.status));

    // === CALCULO DE INGRESADOS (CONVERSACIONES REALES) VS ATENDIDOS (SEPARANDO INACTIVIDAD) ===
    const isInactivityClosure = (c) => {
        const r = String(c?.resolution_reason || '').toLowerCase();
        const closerId = String(c?.closed_by_agent_id || '').toLowerCase();
        const closerName = String(c?.closed_by_agent_name || '').toLowerCase();
        return (
            r.includes('inactividad') ||
            r.includes('24h') ||
            r.includes('barrido') ||
            r.includes('expir') ||
            r.includes('cierre masivo') ||
            r.includes('masivo') ||
            r.includes('time-out') ||
            r.includes('auto-gestión') ||
            r.includes('auto-gestion') ||
            closerId === 'sistema' ||
            closerId === 'bot' ||
            closerName.includes('sistema') ||
            closerName.includes('bot')
        );
    };

    // Agrupar mensajes entrantes en CONVERSACIONES (sesiones reales del día: gap >= 60 min o cierre intermedio = nueva conversación)
    const buildIncomingSessions = (msgs, closedList) => {
        const closedAtByPhone = new Map();
        (closedList || []).forEach(c => {
            if (c.phone && c.closed_at) {
                const t = new Date(c.closed_at).getTime();
                if (!closedAtByPhone.has(c.phone)) closedAtByPhone.set(c.phone, []);
                closedAtByPhone.get(c.phone).push(t);
            }
        });

        const byPhone = new Map();
        (msgs || []).forEach(m => {
            if (!m.phone) return;
            const t = new Date(m.created_at).getTime();
            if (!byPhone.has(m.phone)) byPhone.set(m.phone, []);
            byPhone.get(m.phone).push(t);
        });

        const sessions = [];
        const GAP_MS = 60 * 60 * 1000; // 1 hora
        byPhone.forEach((times, phone) => {
            times.sort((a, b) => a - b);
            const closures = (closedAtByPhone.get(phone) || []).sort((a, b) => a - b);
            let sessionStart = times[0];
            let prevT = times[0];
            for (let i = 1; i < times.length; i++) {
                const currT = times[i];
                const hadClosureBetween = closures.some(ct => ct > prevT && ct < currT);
                if (hadClosureBetween || (currT - prevT) >= GAP_MS) {
                    sessions.push({ phone, start: sessionStart, end: prevT });
                    sessionStart = currT;
                }
                prevT = currT;
            }
            sessions.push({ phone, start: sessionStart, end: prevT });
        });
        return sessions;
    };

    let conversacionesIngresadas = 0;
    let pacientesUnicosHoy = 0;
    let conversacionesAtendidas = 0;
    let ingresadosHoyAtendidos = 0;
    let arrastreAnteriorAtendido = 0;
    let cerradasPorInactividad = 0;
    let finalizadasPorEquipo = 0;
    let totalAtendidasJornada = 0;
    let conversacionesPendientes = 0;
    let tasaAtencion = 100;

    if (isTeamOverview) {
        // 1. Ingresadas Hoy: Conversaciones (sesiones reales del día, donde un mismo paciente que vuelve tras cierre/gap cuenta como 2 conversaciones)
        const validIncoming = (incomingMessages || []).filter(m => !m.line_id || m.line_id === 'contact_center');
        const incomingSessions = buildIncomingSessions(validIncoming, closedConversations);
        const inPhonesSet = new Set(validIncoming.map(m => m.phone).filter(Boolean));
        const createdPhonesSet = new Set((createdConversations || []).map(c => c.phone).filter(Boolean));
        const ingresadosPhonesSet = new Set([...inPhonesSet, ...createdPhonesSet]);

        // Agregar teléfonos creados hoy sin mensaje entrante capturado
        let extraCreatedOnly = 0;
        createdPhonesSet.forEach(p => { if (!inPhonesSet.has(p)) extraCreatedOnly++; });

        pacientesUnicosHoy = ingresadosPhonesSet.size;
        conversacionesIngresadas = incomingSessions.length + extraCreatedOnly;

        // 2. Separar cierres por inactividad vs gestión real del equipo
        const humanOutByPhone = new Map();
        agentOutgoingMessages.forEach(m => {
            if (!m.phone) return;
            const t = new Date(m.created_at).getTime();
            if (!humanOutByPhone.has(m.phone)) humanOutByPhone.set(m.phone, []);
            humanOutByPhone.get(m.phone).push(t);
        });
        const humanOutPhonesSet = new Set(humanOutByPhone.keys());

        const humanClosedPhonesSet = new Set();
        const inactivityClosedPhonesSet = new Set();
        (closedConversations || []).forEach(c => {
            if (!c.phone) return;
            if (isInactivityClosure(c)) {
                inactivityClosedPhonesSet.add(c.phone);
            } else {
                humanClosedPhonesSet.add(c.phone);
            }
        });

        cerradasPorInactividad = inactivityClosedPhonesSet.size;
        finalizadasPorEquipo = Math.max(0, (closedConversations || []).length - cerradasPorInactividad);

        // Conversaciones de hoy atendidas por el equipo (mensaje humano posterior al inicio de sesión o cierre humano no-inactividad)
        incomingSessions.forEach(sess => {
            const outTimes = humanOutByPhone.get(sess.phone) || [];
            const repliedToSession = outTimes.some(ot => ot >= sess.start - 60000);
            if (repliedToSession || humanClosedPhonesSet.has(sess.phone)) {
                ingresadosHoyAtendidos++;
            }
        });
        // Si hubo creados sin incoming pero con respuesta humana
        createdPhonesSet.forEach(p => {
            if (!inPhonesSet.has(p) && (humanOutPhonesSet.has(p) || humanClosedPhonesSet.has(p))) {
                ingresadosHoyAtendidos++;
            }
        });

        // Arrastre real atendido por el equipo (excluyendo cierres por inactividad)
        const realTeamPhonesSet = new Set([...humanOutPhonesSet, ...humanClosedPhonesSet]);
        realTeamPhonesSet.forEach(p => {
            if (!ingresadosPhonesSet.has(p)) arrastreAnteriorAtendido++;
        });

        totalAtendidasJornada = ingresadosHoyAtendidos + arrastreAnteriorAtendido;
        conversacionesPendientes = Math.max(0, conversacionesIngresadas - ingresadosHoyAtendidos);
        tasaAtencion = conversacionesIngresadas > 0
            ? Math.min(100, Math.round((ingresadosHoyAtendidos / conversacionesIngresadas) * 100))
            : 100;
        conversacionesAtendidas = totalAtendidasJornada;
    } else {
        // Enfoque Operadora Individual:
        const validIncoming = (incomingMessages || []).filter(m => !m.line_id || m.line_id === 'contact_center');
        const inPhonesSet = new Set(validIncoming.map(m => m.phone).filter(Boolean));
        const createdPhonesSet = new Set((createdConversations || []).map(c => c.phone).filter(Boolean));
        const ingresadosHoyGeneralSet = new Set([...inPhonesSet, ...createdPhonesSet]);

        const assignedPhones = new Set((agentAttendedConversations || []).map(c => c.phone).filter(Boolean));
        const humanClosedByAgentPhones = new Set();
        const inactivityClosedByAgentPhones = new Set();
        agentClosedConversations.forEach(c => {
            if (!c.phone) return;
            if (isInactivityClosure(c)) inactivityClosedByAgentPhones.add(c.phone);
            else humanClosedByAgentPhones.add(c.phone);
        });

        cerradasPorInactividad = inactivityClosedByAgentPhones.size;
        finalizadasPorEquipo = Math.max(0, agentClosedConversations.length - cerradasPorInactividad);

        const agentHandledPhonesSet = new Set([...agentOutgoingPhonesSet, ...humanClosedByAgentPhones, ...assignedPhones]);
        const agentAtendidasSet = new Set([...agentOutgoingPhonesSet, ...humanClosedByAgentPhones]);

        const agentIngresadosHoySet = new Set();
        agentHandledPhonesSet.forEach(p => {
            if (ingresadosHoyGeneralSet.has(p)) {
                agentIngresadosHoySet.add(p);
            }
        });

        const agentIncomingMsgs = validIncoming.filter(m => agentIngresadosHoySet.has(m.phone));
        const agentSessions = buildIncomingSessions(agentIncomingMsgs, agentClosedConversations);

        pacientesUnicosHoy = agentIngresadosHoySet.size;
        conversacionesIngresadas = agentSessions.length > 0 ? agentSessions.length : Math.max(agentIngresadosHoySet.size, assignedPhones.size, 0);

        agentSessions.forEach(sess => {
            if (agentAtendidasSet.has(sess.phone)) ingresadosHoyAtendidos++;
        });
        if (agentSessions.length === 0) {
            agentIngresadosHoySet.forEach(p => {
                if (agentAtendidasSet.has(p)) ingresadosHoyAtendidos++;
            });
        }

        agentAtendidasSet.forEach(p => {
            if (!agentIngresadosHoySet.has(p)) arrastreAnteriorAtendido++;
        });

        totalAtendidasJornada = ingresadosHoyAtendidos + arrastreAnteriorAtendido;
        conversacionesPendientes = Math.max(0, chatsActivosSinCerrar.length);
        tasaAtencion = conversacionesIngresadas > 0
            ? Math.min(100, Math.round((ingresadosHoyAtendidos / conversacionesIngresadas) * 100))
            : 100;
        conversacionesAtendidas = totalAtendidasJornada;
    }

    // ── PARIDAD 1:1 CON PESTAÑA MÉTRICAS (RPC get_contact_center_agent_sessions) ──
    // Si el RPC oficial devolvió sesiones reales (gap >= 1h) y mensajes exactos en line_id='contact_center',
    // reconciliamos Atendidas en la Jornada y Mensajes Enviados para que Final de Turno y Métricas coincidan 100%.
    let rpcSessionsHandled = 0;
    let rpcUniquePatients = 0;
    let rpcMessagesSent = 0;
    const rpcRows = Array.isArray(agentSessionsRpcRes?.data) ? agentSessionsRpcRes.data : [];
    if (rpcRows.length > 0) {
        if (isTeamOverview) {
            rpcRows.forEach(r => {
                rpcSessionsHandled += Number(r.sessions_handled) || 0;
                rpcUniquePatients += Number(r.unique_patients) || 0;
                rpcMessagesSent += Number(r.messages_sent) || 0;
            });
        } else if (targetCanonicalId) {
            const matchRow = rpcRows.find(r => String(r.agent_id || '').toLowerCase() === targetCanonicalId);
            if (matchRow) {
                rpcSessionsHandled = Number(matchRow.sessions_handled) || 0;
                rpcUniquePatients = Number(matchRow.unique_patients) || 0;
                rpcMessagesSent = Number(matchRow.messages_sent) || 0;
            }
        }
    }

    if (rpcSessionsHandled > 0) {
        totalAtendidasJornada = Math.max(totalAtendidasJornada, rpcSessionsHandled);
        conversacionesAtendidas = totalAtendidasJornada;
        if (!isTeamOverview && rpcUniquePatients > 0) {
            pacientesUnicosHoy = Math.max(pacientesUnicosHoy, rpcUniquePatients);
        }
        // Mantener consistencia del balance visual (ingresadosHoyAtendidos + arrastre = totalAtendidasJornada)
        if (totalAtendidasJornada > ingresadosHoyAtendidos + arrastreAnteriorAtendido) {
            ingresadosHoyAtendidos = Math.max(0, totalAtendidasJornada - arrastreAnteriorAtendido);
        }
    }

    // === DISTRIBUCIÓN HORARIA DE INGRESOS DE PACIENTES (DEMANDA) ===
    // Identificar el primer mensaje entrante o momento de creación de cada paciente en la jornada
    const validIncomingForHourly = (incomingMessages || []).filter(m => !m.line_id || m.line_id === 'contact_center');
    const patientFirstSeenMap = new Map();

    validIncomingForHourly.forEach(m => {
        if (!m.phone) return;
        const t = new Date(m.created_at).getTime();
        if (!patientFirstSeenMap.has(m.phone) || t < patientFirstSeenMap.get(m.phone)) {
            patientFirstSeenMap.set(m.phone, t);
        }
    });

    (createdConversations || []).forEach(c => {
        if (!c.phone) return;
        const t = new Date(c.created_at).getTime();
        if (!patientFirstSeenMap.has(c.phone) || t < patientFirstSeenMap.get(c.phone)) {
            patientFirstSeenMap.set(c.phone, t);
        }
    });

    const hourlyIncomingDistribution = {};
    for (let h = 7; h <= 21; h++) {
        const hourLabel = `${String(h).padStart(2, '0')}:00`;
        hourlyIncomingDistribution[hourLabel] = 0;
    }

    let peakIncomingHour = null;
    let peakIncomingCount = 0;

    // Si es visión del equipo: todos los pacientes que escribieron hoy
    // Si es visión individual: pacientes que ingresaron hoy asignados o gestionados por la operadora
    const incomingPhonesToDistribute = isTeamOverview
        ? Array.from(patientFirstSeenMap.keys())
        : (typeof agentIngresadosHoySet !== 'undefined' && agentIngresadosHoySet && agentIngresadosHoySet.size > 0
            ? Array.from(agentIngresadosHoySet)
            : Array.from(patientFirstSeenMap.keys()));

    incomingPhonesToDistribute.forEach(phone => {
        const timestamp = patientFirstSeenMap.get(phone);
        if (!timestamp) return;
        const d = new Date(timestamp);
        const hour = d.getHours();
        const label = `${String(hour).padStart(2, '0')}:00`;
        if (hourlyIncomingDistribution[label] !== undefined) {
            hourlyIncomingDistribution[label] = (hourlyIncomingDistribution[label] || 0) + 1;
            if (hourlyIncomingDistribution[label] > peakIncomingCount) {
                peakIncomingCount = hourlyIncomingDistribution[label];
                peakIncomingHour = label;
            }
        }
    });

    // === GENERACIÓN DE SMART INSIGHTS ===
    const totalMensajes = rpcMessagesSent > 0 ? rpcMessagesSent : agentOutgoingMessages.length;
    const totalFinalizadas = agentClosedConversations.length;
    const totalGestionadas = uniqueConsultasMap.size;

    // 1. Tasa resolutiva (%)
    const tasaResolucion = totalGestionadas > 0
        ? Math.min(100, Math.round((totalFinalizadas / totalGestionadas) * 100))
        : 100;

    // 2. Promedio de mensajes por conversación finalizada
    const promMensajesPorChat = totalFinalizadas > 0
        ? (totalMensajes / totalFinalizadas).toFixed(1)
        : '0';

    // 3. Categoría predominante
    let maxCategoriaKey = 'turnosNuevos';
    let maxCategoriaCount = 0;
    Object.entries(categorias).forEach(([key, val]) => {
        if (val.count > maxCategoriaCount) {
            maxCategoriaCount = val.count;
            maxCategoriaKey = key;
        }
    });
    const categoriaPredominante = categorias[maxCategoriaKey];
    const pctCategoriaPredominante = totalConsultasClasificadas > 0
        ? Math.round((maxCategoriaCount / totalConsultasClasificadas) * 100)
        : 0;

    // 4. Diagnóstico cualitativo del turno
    let scoreNivel = 'Excelente';
    let scoreColor = '#10B981';
    let scoreDiagnostico = '';

    if (isTeamOverview) {
        scoreNivel = 'Operación Global del Día';
        scoreColor = '#003B71';
        scoreDiagnostico = `Balance diario del equipo: ${conversacionesIngresadas} consultas ingresadas hoy (${ingresadosHoyAtendidos} atendidas, ${conversacionesPendientes} pendientes de hoy) más ${arrastreAnteriorAtendido} casos de arrastre resueltos de días anteriores. Total atendidas en la jornada: ${totalAtendidasJornada} (${totalFinalizadas} cerradas). Se emitieron ${totalMensajes} mensajes y se agendaron ${turnosSalusCount} turnos en SALUS (${turnosCanceladosCount} cancelaciones procesadas).`;
    } else if (totalFinalizadas >= 40 || turnosSalusCount >= 20 || totalMensajes >= 150) {
        scoreNivel = 'Sobresaliente / Alto Impacto';
        scoreColor = '#059669';
        scoreDiagnostico = `Jornada de máxima productividad: ${conversacionesIngresadas} consultas ingresadas hoy (${ingresadosHoyAtendidos} atendidas de hoy + ${arrastreAnteriorAtendido} de arrastre previo = ${totalAtendidasJornada} atendidas, ${totalFinalizadas} cerradas). Mantuviste un ritmo de respuesta continuo con ${totalMensajes} mensajes y ${turnosSalusCount} turnos efectivos cargados en SALUS.`;
    } else if (totalFinalizadas >= 20 || turnosSalusCount >= 10 || totalMensajes >= 80) {
        scoreNivel = 'Muy Buena / Ritmo Estable';
        scoreColor = '#0284C7';
        scoreDiagnostico = `Turno fluido y ordenado: ${totalAtendidasJornada} consultas atendidas (${ingresadosHoyAtendidos} de hoy + ${arrastreAnteriorAtendido} de días previos, ${totalFinalizadas} resueltas). Tasa resolutiva del ${tasaResolucion}% y ${turnosSalusCount} turnos en SALUS agendados.`;
    } else {
        scoreNivel = 'Moderada / En Seguimiento';
        scoreColor = '#D97706';
        scoreDiagnostico = `Jornada con volumen balanceado: ${totalAtendidasJornada} consultas atendidas (${ingresadosHoyAtendidos} de hoy, ${arrastreAnteriorAtendido} de arrastre). Se registraron ${totalMensajes} mensajes y ${turnosSalusCount} turnos agendados.`;
    }

    const insights = [
        {
            id: 'pico_actividad',
            titulo: 'Franja Horaria Pico',
            valor: peakHour ? `${peakHour} hs` : 'Uniforme',
            descripcion: peakHourCount > 0
                ? `Mayor concentración de respuestas con ${peakHourCount} mensajes emitidos en esa hora.`
                : 'El flujo de respuestas se mantuvo homogéneo a lo largo del turno.',
            tipo: 'info',
            badge: 'Ritmo Horario'
        },
        {
            id: 'efectividad',
            titulo: 'Efectividad Resolutiva',
            valor: `${tasaResolucion}%`,
            descripcion: `${totalFinalizadas} de ${totalGestionadas} casos asignados fueron completamente resueltos y cerrados hoy.`,
            tipo: tasaResolucion >= 80 ? 'success' : 'warning',
            badge: 'Resolución'
        },
        {
            id: 'salus_conversion',
            titulo: 'Impacto Asistencial SALUS',
            valor: `${turnosSalusCount} Turnos`,
            descripcion: turnosSalusCount > 0
                ? `Generaste ${turnosSalusCount} citas médicas confirmadas en el sistema SALUS durante tu horario.`
                : 'No se registraron turnos creados bajo tu usuario SALUS en el corte actual.',
            tipo: turnosSalusCount >= 10 ? 'success' : 'neutral',
            badge: 'Agenda SALUS'
        },
        {
            id: 'perfil_demanda',
            titulo: 'Predominio de Consultas',
            valor: categoriaPredominante ? categoriaPredominante.label.split(' ')[0] + ' (' + pctCategoriaPredominante + '%)' : 'Variado',
            descripcion: `El foco principal de los pacientes atendidos fue "${categoriaPredominante?.label || 'General'}" (${maxCategoriaCount} casos).`,
            tipo: 'neutral',
            badge: 'Tipología'
        },
        {
            id: 'estado_bandeja',
            titulo: 'Estado para Fin de Turno',
            valor: chatsActivosSinCerrar.length === 0 ? 'Bandeja Limpia ✨' : `${chatsActivosSinCerrar.length} Activos`,
            descripcion: chatsActivosSinCerrar.length === 0
                ? '¡Excelente! No dejas conversaciones asignadas pendientes de respuesta.'
                : `Tienes ${chatsActivosSinCerrar.length} conversación(es) abierta(s). Recuerda transferirlas en el Pase de Guardia antes de retirarte.`,
            tipo: chatsActivosSinCerrar.length === 0 ? 'success' : 'alert',
            badge: 'Pase de Guardia'
        }
    ];

    return {
        fecha: targetDate,
        salusSyncedAt: turnosSalusData?.synced_at || null,
        agente: {
            id: agentId,
            name: agentName,
            firstName: cleanFirstName
        },
        kpis: {
            conversacionesIngresadas,
            pacientesUnicosHoy,
            conversacionesAtendidas: totalAtendidasJornada,
            totalAtendidasJornada,
            ingresadosHoyAtendidos,
            arrastreAnteriorAtendido,
            cerradasPorInactividad,
            finalizadasPorEquipo,
            conversacionesPendientes,
            tasaAtencion,
            mensajesEnviados: totalMensajes,
            conversacionesFinalizadas: totalFinalizadas,
            conversacionesGestionadas: totalGestionadas,
            turnosSalus: turnosSalusCount,
            turnosCancelados: turnosCanceladosCount,
            tasaResolucion,
            promMensajesPorChat,
            chatsPendientes: chatsActivosSinCerrar.length,
            archivedOver24h: agentArchivedOver24h
        },
        turnosSalusDetalle,
        canceladosSalusDetalle,
        resolutionHistogram: agentResolutionHistogram,
        hourlyDistribution,
        hourlyIncomingDistribution,
        peakIncomingHour,
        peakIncomingCount,
        categorias,
        totalConsultasClasificadas,
        resolucionesMap,
        score: {
            nivel: scoreNivel,
            color: scoreColor,
            diagnostico: scoreDiagnostico
        },
        insights
    };
}

/**
 * Mapea los turnos creados en SALUS con los mensajes y conversaciones de WhatsApp
 * utilizando el DNI del paciente como clave primordial (vital para turnos pedidos por familiares/madres/padres),
 * y secundariamente el teléfono si el DNI no arroja coincidencia directa.
 */
export async function mapTurnosWithWhatsApp(turnosList = [], targetDate = null) {
    if (!turnosList || turnosList.length === 0) return [];

    const familyKeywords = [
        'hijo', 'hija', 'hije', 'nene', 'nena', 'bebe', 'bebé', 'bebes',
        'mama', 'mamá', 'madre', 'papa', 'papá', 'padre', 'esposo', 'esposa',
        'marido', 'pareja', 'suegro', 'suegra', 'hermano', 'hermana',
        'sobrino', 'sobrina', 'nieto', 'nieta', 'para mi', 'para mí'
    ];

    const batchSize = 6;
    const mappedResults = [];

    for (let i = 0; i < turnosList.length; i += batchSize) {
        const batch = turnosList.slice(i, i + batchSize);
        const batchPromises = batch.map(async (turno) => {
            const rawDni = String(turno.dni || '').trim();
            const cleanDni = rawDni.replace(/\D/g, '');

            let matchFound = null;

            // 1. Búsqueda primordial por DNI en el contenido de los mensajes de WhatsApp
            if (cleanDni && cleanDni.length >= 6) {
                try {
                    const { data: msgs } = await supabase
                        .from('whatsapp_messages')
                        .select('phone, sender_name, content, created_at')
                        .ilike('content', `%${cleanDni}%`)
                        .order('created_at', { ascending: false })
                        .limit(1);

                    if (msgs && msgs.length > 0) {
                        const m = msgs[0];
                        matchFound = {
                            matchType: 'dni_message',
                            matchedPhone: m.phone,
                            matchedSender: m.sender_name || 'Paciente / Familiar',
                            matchedSnippet: m.content || '',
                            matchedAt: m.created_at
                        };
                    }
                } catch (e) {
                    console.warn(`[mapTurnosWithWhatsApp] Error buscando DNI ${cleanDni} en mensajes:`, e);
                }

                // 2. Si no encontró en whatsapp_messages, buscar en contact_center_conversations
                if (!matchFound) {
                    try {
                        const { data: convs } = await supabase
                            .from('contact_center_conversations')
                            .select('phone, contact_name, ai_summary, motivo_consulta, created_at')
                            .or(`dni.eq.${cleanDni},contact_name.ilike.%${cleanDni}%`)
                            .order('created_at', { ascending: false })
                            .limit(1);

                        if (convs && convs.length > 0) {
                            const c = convs[0];
                            matchFound = {
                                matchType: 'dni_conv',
                                matchedPhone: c.phone,
                                matchedSender: c.contact_name || 'Contacto WhatsApp',
                                matchedSnippet: c.motivo_consulta || c.ai_summary?.tipo_tramite || 'Turno solicitado',
                                matchedAt: c.created_at
                            };
                        }
                    } catch (_) { }
                }
            }

            // 3. Fallback: Búsqueda por Teléfono si no hubo coincidencia por DNI
            if (!matchFound) {
                const p1 = (turno.telefono1 || turno.telefono2 || '').replace(/\D/g, '').slice(-8);
                if (p1 && p1.length >= 7) {
                    try {
                        const { data: msgsPhone } = await supabase
                            .from('whatsapp_messages')
                            .select('phone, sender_name, content, created_at')
                            .ilike('phone', `%${p1}%`)
                            .order('created_at', { ascending: false })
                            .limit(1);

                        if (msgsPhone && msgsPhone.length > 0) {
                            const m = msgsPhone[0];
                            matchFound = {
                                matchType: 'phone',
                                matchedPhone: m.phone,
                                matchedSender: m.sender_name || 'Paciente',
                                matchedSnippet: m.content || '',
                                matchedAt: m.created_at
                            };
                        }
                    } catch (_) { }
                }
            }

            // 4. Determinar si es gestión de un familiar o tercero
            let isFamily = false;
            if (matchFound) {
                const snippetLower = (matchFound.matchedSnippet || '').toLowerCase();
                const hasFamilyKeyword = familyKeywords.some(kw => snippetLower.includes(kw));

                // Comparar nombre del paciente en SALUS vs nombre del remitente en WhatsApp
                const pacienteParts = (turno.paciente || '').toLowerCase().split(/[\s,]+/).filter(p => p.length > 2);
                const senderLower = (matchFound.matchedSender || '').toLowerCase();
                const senderHasPatientName = pacienteParts.some(part => senderLower.includes(part));

                if (hasFamilyKeyword || (!senderHasPatientName && senderLower !== 'paciente / familiar' && senderLower !== 'paciente' && senderLower !== 'desconocido')) {
                    isFamily = true;
                }
            }

            return {
                ...turno,
                matchType: matchFound ? matchFound.matchType : 'none',
                isFamilyBooking: isFamily,
                matchedPhone: matchFound ? matchFound.matchedPhone : null,
                matchedSender: matchFound ? matchFound.matchedSender : null,
                matchedSnippet: matchFound ? matchFound.matchedSnippet : null,
                matchedAt: matchFound ? matchFound.matchedAt : null
            };
        });

        const batchResolved = await Promise.all(batchPromises);
        mappedResults.push(...batchResolved);
    }

    return mappedResults;
}

/**
 * Genera el texto formateado del Reporte de Final de Turno para copiar al portapapeles
 */
export function buildShiftSummaryClipboardText(metrics) {
    if (!metrics) return '';
    const { agente, fecha, kpis, score, categorias } = metrics;

    const fechaFormat = new Date(fecha + 'T12:00:00').toLocaleDateString('es-AR', {
        weekday: 'long',
        day: '2-digit',
        month: 'long',
        year: 'numeric'
    });

    const lines = [
        `📊 *INFORME DE FINAL DE TURNO — CONTACT CENTER*`,
        `🏥 *Sanatorio Argentino*`,
        `👤 *Operadora:* ${agente.name}`,
        `📅 *Fecha:* ${fechaFormat}`,
        ``,
        `📈 *MÉTRICAS PRINCIPALES DEL DÍA:*`,
        `• 📥 *Nuevas Ingresadas Hoy:* ${kpis.conversacionesIngresadas || 0}`,
        `• 🔄 *Arrastre Días Previos (Atendidas hoy):* ${kpis.arrastreAnteriorAtendido || 0}`,
        `• 🎧 *Total Atendidas en la Jornada:* ${kpis.totalAtendidasJornada || kpis.conversacionesAtendidas || 0} (${kpis.ingresadosHoyAtendidos || 0} de hoy + ${kpis.arrastreAnteriorAtendido || 0} arrastre)`,
        `• 📊 *Tasa de Atención de Hoy:* ${kpis.tasaAtencion || 100}% (${kpis.ingresadosHoyAtendidos || 0} de ${kpis.conversacionesIngresadas || 0})`,
        `• ⏳ *Pendientes de Hoy:* ${kpis.conversacionesPendientes || 0}`,
        `• 💬 *Mensajes Enviados:* ${kpis.mensajesEnviados}`,
        `• ✅ *Conversaciones Finalizadas:* ${kpis.conversacionesFinalizadas}`,
        `• 🩺 *Turnos Agendados en SALUS:* ${kpis.turnosSalus}`,
        `• 🎯 *Efectividad Resolutiva:* ${kpis.tasaResolucion}%`,
        `• 💬 *Promedio de Mensajes/Caso:* ${kpis.promMensajesPorChat}`,
        ``,
        `📋 *TIPOS DE CONSULTAS GESTIONADAS:*`,
        `• 🩺 Turnos: ${categorias.turnosNuevos.count}`,
        `• 📄 Autorizaciones: ${categorias.estudiosAutorizaciones.count}`,
        `• 🔄 Reprogramaciones: ${categorias.reprogramacionesCancelaciones.count}`,
        `• ℹ️ Consultas Generales: ${categorias.consultasInformativas.count}`,
        `• 🚨 Guardias: ${categorias.guardiaUrgencias.count}`,
        `• 📁 Otras Gestiones: ${categorias.otros?.count || 0}`,
        ``,
        `💡 *DIAGNÓSTICO DEL TURNO:*`,
        `✨ *Desempeño:* ${score.nivel}`,
        `📝 ${score.diagnostico}`,
        ``,
        `Generado automáticamente desde la Consola de Contact Center.`
    ];

    return lines.join('\n');
}
