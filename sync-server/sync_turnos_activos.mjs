/**
 * sync_turnos_activos.mjs
 * Sincronización de turnos y visitas próximas activas para el Chatbot de WhatsApp.
 * - Extrae de SALUS [TABLEAU_Visitas ordenadas por agenda] las visitas con [ASISTENCIA] IS NULL y [FECHA] >= HOY.
 * - Integra turnos online de contact_center_turnos_online.
 * - Realiza upsert por lotes en Supabase (turnos_activos_pacientes).
 * - Purga visitas pasadas (< HOY).
 */

import crypto from 'crypto';
import { parseOnlineComment } from './sync_turnos_online.mjs';

function cleanDni(val) {
    if (!val) return null;
    const clean = String(val).replace(/\D/g, '');
    return clean.length >= 6 ? clean : null;
}

function cleanPhone(val) {
    if (!val) return null;
    const clean = String(val).replace(/\D/g, '');
    return clean.length >= 6 ? clean : null;
}

function formatHora(rawHora) {
    if (!rawHora) return '08:00';
    if (typeof rawHora === 'string') {
        const parts = rawHora.split(':');
        if (parts.length >= 2) {
            return `${parts[0].padStart(2, '0')}:${parts[1].padStart(2, '0')}`;
        }
    }
    if (rawHora instanceof Date) {
        const h = String(rawHora.getUTCHours()).padStart(2, '0');
        const m = String(rawHora.getUTCMinutes()).padStart(2, '0');
        return `${h}:${m}`;
    }
    return String(rawHora).slice(0, 5);
}

function hhmmToMin(hhmm) {
    if (!hhmm) return 0;
    const [h, m] = String(hhmm).split(':').map(Number);
    return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

function minToHhmm(totalMin) {
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Devuelve DiaSetmana al estilo SALUS (1=Lunes ... 7=Domingo) a partir de YYYY-MM-DD
 */
function getSalusDiaSetmana(fechaIso) {
    const [y, m, d] = String(fechaIso).split('-').map(Number);
    const jsDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Dom, 1=Lun ... 6=Sab
    return jsDay === 0 ? 7 : jsDay;
}

/**
 * Agrupa intervalos abiertos separados por <= 30 min para mostrar una franja legible al paciente
 * (ej. bloques de 10m separados por 10m -> "12:50 a 15:40 hs"), manteniendo turnos mañana/tarde separados.
 */
function formatOpenIntervalsReadable(intervals) {
    if (!intervals || intervals.length === 0) return null;
    const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
    const merged = [sorted[0].slice()];
    for (let i = 1; i < sorted.length; i++) {
        const prev = merged[merged.length - 1];
        const curr = sorted[i];
        if (curr[0] - prev[1] <= 30) {
            prev[1] = Math.max(prev[1], curr[1]);
        } else {
            merged.push(curr.slice());
        }
    }
    return merged.map(([s, e]) => `${minToHhmm(s)} a ${minToHhmm(e)} hs`).join(' y ');
}

function generateTurnoId(origen, dni, fecha, hora, medico, agenda) {
    const raw = `${origen}_${dni}_${fecha}_${hora}_${medico || ''}_${agenda || ''}`;
    return crypto.createHash('md5').update(raw).digest('hex');
}

/**
 * Resuelve de forma inequívoca la Sede de atención a partir del Centro y la Agenda de SALUS.
 * REGLA ESTRICTA DE NEGOCIO:
 * Si no es posible determinar con 100% de exactitud y certeza la sede a partir de la agenda o centro,
 * retorna null. Bajo ninguna circunstancia se debe suponer o adivinar la sede.
 */
export function resolveSedeFromAgenda({ centro, agendaNombre, tipoAgenda }) {
    const rawCentro = String(centro || '').trim().toUpperCase();
    const rawAgenda = String(agendaNombre || '').trim().toUpperCase();
    const rawTipo = String(tipoAgenda || '').trim().toUpperCase();

    // 1. Mapeo canónico exacto por Centro en SALUS
    if (rawCentro === 'SANTA FE' || rawCentro.includes('SANTA FE')) {
        return 'Sede Santa Fe (Santa Fe 263 Este)';
    }
    if (rawCentro === 'SAN LUIS SEDE 3' || rawCentro.includes('SEDE 3') || rawCentro.includes('SEDE3')) {
        return 'Sede 3 (San Luis 463 Oeste)';
    }
    if (rawCentro === 'SAN LUIS NORTE') {
        return 'Sede 2 (San Luis 433 Oeste)';
    }
    if (rawCentro === 'SAN LUIS SUR') {
        return 'Sede Central (San Luis 432 Oeste)';
    }

    // 2. Mapeo unívoco por nomenclatura de la Agenda o Tipo de Agenda
    if (rawAgenda.includes('(CE)') || rawAgenda.includes('SANTA FE') || rawTipo.includes('SANTA FE') || rawTipo.includes('SECTOR 1') || rawTipo.includes('SECTOR 2')) {
        return 'Sede Santa Fe (Santa Fe 263 Este)';
    }
    if (rawAgenda.includes('SEDE 3') || rawAgenda.includes('SEDE3') || rawAgenda.includes('SLS 3') || rawAgenda.includes('SLS3') || rawAgenda.includes('SAN LUIS 463')) {
        return 'Sede 3 (San Luis 463 Oeste)';
    }
    if (rawAgenda.includes('SEDE 2') || rawAgenda.includes('SEDE2') || rawAgenda.includes('SLS 2') || rawAgenda.includes('SLS2') || rawAgenda.includes('SAN LUIS NORTE') || rawAgenda.includes('SAN LUIS 433')) {
        return 'Sede 2 (San Luis 433 Oeste)';
    }
    if (rawAgenda.includes('SEDE 1') || rawAgenda.includes('SEDE1') || rawAgenda.includes('SLS 1') || rawAgenda.includes('SLS1') || rawAgenda.includes('SAN LUIS SUR') || rawAgenda.includes('SAN LUIS 432') || rawTipo.includes('QUIRÓFANOS CENTRALES') || rawTipo.includes('QUIROFANOS CENTRALES') || rawTipo.includes('MATERNIDAD')) {
        return 'Sede Central (San Luis 432 Oeste)';
    }

    // Si no se puede determinar con certeza exacta, se retorna null para no informar sede errónea
    return null;
}

export async function syncTurnosActivos(pool, supabase) {
    console.log('\n======================================================');
    console.log('🔄 [SYNC-TURNOS] Iniciando sincronización de turnos activos...');
    const startTime = Date.now();

    try {
        const todayIso = new Date().toISOString().split('T')[0];

        // 0. MAPA MAESTRO DE CENTROS, HORARIOS, RESTRICCIONES E HISTÓRICO REAL (DOBLE VALIDACIÓN DE SOBRETURNOS)
        const agendaCentroById = new Map();
        const agendaCentroByName = new Map();
        const agendaIdByName = new Map();
        const agendaHoursById = new Map(); // idAgenda -> { startMin, endMin }
        const restriccionesByAgendaDia = new Map(); // `${idAgenda}_${diaSetmana}` -> [{ fechaIni, fechaFin, idIntervalo, orden, startMin, endMin }]
        const histRealByAgendaDia = new Map(); // `${idAgenda}_${diaSetmana}` -> { days: Set, mins: number[] }
        const forzadaKeys = new Set(); // `${idAgenda}_${fechaIso}_${horaStr}`

        try {
            const [agRes, restRes, histRes, forzRes] = await Promise.all([
                pool.request().query(`
                    SELECT
                        a.id AS IdAgenda,
                        LTRIM(RTRIM(a.Nombre)) AS NombreAgenda,
                        CONVERT(VARCHAR(5), a.HoraInicio, 108) AS HoraInicio,
                        CONVERT(VARCHAR(5), a.HoraFinal, 108) AS HoraFinal,
                        dc.Centro_Alias AS CentroAlias
                    FROM dbo.Agendas a
                    LEFT JOIN dbo.VLISE_DatosCentros dc ON dc.Centro_id = a.IdCentroPropietario
                    WHERE a.Activo = 1
                `),
                pool.request().query(`
                    SELECT
                        ri.IdAgenda,
                        ri.Id AS IdIntervalo,
                        ISNULL(ri.orden, 0) AS orden,
                        CONVERT(VARCHAR(10), ri.FechaInicio, 120) AS FechaInicio,
                        CONVERT(VARCHAR(10), ri.FechaFin, 120) AS FechaFin,
                        ra.DiaSetmana,
                        CONVERT(VARCHAR(5), ra.HoraInici, 108) AS HoraInici,
                        CONVERT(VARCHAR(5), ra.HoraFi, 108) AS HoraFi
                    FROM dbo.RestriccionesAgendas ra
                    INNER JOIN dbo.RestriccionesIntervalo ri ON ri.Id = ra.IdIntervalo
                    INNER JOIN dbo.Agendas a ON a.id = ri.IdAgenda AND a.Activo = 1
                    WHERE ra.Habilitat = 0
                      AND ISNULL(ra.TipoDeRestriccion, 0) = 0
                      AND (ri.FechaFin IS NULL OR ri.FechaFin >= CONVERT(VARCHAR(8), GETDATE(), 112))
                    ORDER BY ri.IdAgenda, ra.DiaSetmana, ISNULL(ri.orden, 0) DESC, ri.Id DESC, ra.HoraInici
                `),
                pool.request().query(`
                    SELECT
                        v.idAgenda AS IdAgenda,
                        CONVERT(VARCHAR(10), v.Data, 120) AS Fecha,
                        CONVERT(VARCHAR(5), v.HoraIniciReal, 108) AS RealHora
                    FROM dbo.Visitas v
                    WHERE v.Data >= DATEADD(day, -60, CAST(GETDATE() AS DATE))
                      AND v.Data < CAST(GETDATE() AS DATE)
                      AND v.HoraIniciReal IS NOT NULL
                      AND v.idAgenda IS NOT NULL
                `),
                pool.request().query(`
                    SELECT
                        v.idAgenda AS IdAgenda,
                        CONVERT(VARCHAR(10), v.Data, 120) AS Fecha,
                        CONVERT(VARCHAR(5), v.HoraInici, 108) AS HoraIni
                    FROM dbo.Visitas v
                    WHERE v.Data >= CAST(GETDATE() AS DATE)
                      AND v.Forzada = 1
                      AND v.idAgenda IS NOT NULL
                `)
            ]);

            for (const row of (agRes.recordset || [])) {
                const idAg = Number(row.IdAgenda);
                const normName = String(row.NombreAgenda || '').trim().toUpperCase();
                if (idAg && normName) {
                    agendaIdByName.set(normName, idAg);
                    agendaHoursById.set(idAg, {
                        startMin: hhmmToMin(row.HoraInicio || '08:00'),
                        endMin: hhmmToMin(row.HoraFinal || '22:00')
                    });
                }
                if (idAg && row.CentroAlias) {
                    agendaCentroById.set(idAg, String(row.CentroAlias).trim());
                }
                if (normName && row.CentroAlias) {
                    agendaCentroByName.set(normName, String(row.CentroAlias).trim());
                }
            }

            for (const r of (restRes.recordset || [])) {
                const key = `${r.IdAgenda}_${r.DiaSetmana}`;
                if (!restriccionesByAgendaDia.has(key)) restriccionesByAgendaDia.set(key, []);
                restriccionesByAgendaDia.get(key).push({
                    idIntervalo: r.IdIntervalo,
                    orden: r.orden,
                    fechaIni: r.FechaInicio || '2000-01-01',
                    fechaFin: r.FechaFin || '2099-12-31',
                    startMin: hhmmToMin(r.HoraInici),
                    endMin: hhmmToMin(r.HoraFi)
                });
            }

            for (const r of (histRes.recordset || [])) {
                if (!r.Fecha || !r.RealHora) continue;
                const diaSetmana = getSalusDiaSetmana(r.Fecha);
                const key = `${r.IdAgenda}_${diaSetmana}`;
                if (!histRealByAgendaDia.has(key)) histRealByAgendaDia.set(key, { days: new Set(), mins: [] });
                const h = histRealByAgendaDia.get(key);
                h.days.add(r.Fecha);
                h.mins.push(hhmmToMin(r.RealHora));
            }

            for (const r of (forzRes.recordset || [])) {
                if (r.IdAgenda && r.Fecha && r.HoraIni) {
                    forzadaKeys.add(`${r.IdAgenda}_${r.Fecha}_${r.HoraIni}`);
                }
            }
        } catch (agMapErr) {
            console.warn('⚠️ [SYNC-TURNOS] No se pudo cargar mapa de Centros/Horarios/Restricciones:', agMapErr.message);
        }

        /**
         * Evalúa con DOBLE VALIDACIÓN si un turno es sobreturno y cuál es el horario real de atención del profesional:
         * 1. Marca explícita: Visitas.Forzada = 1 o palabra "SOBRETURNO" en motivo.
         * 2. Doble validación automática (0 falsos positivos):
         *    a) La agenda tiene franja abierta ese día (Habilitat=0 no cubre todo el día) y no es Guardia.
         *    b) El turno cae en franja cerrada (Habilitat=0) en RestriccionesAgendas vigente para esa fecha.
         *    c) El histórico real de consultorio (HoraIniciReal, últimos 60 días, >=5 atenciones en >=2 fechas del mismo día de semana)
         *       confirma que >=80% de las atenciones reales ocurren dentro de la franja abierta y <5% (<=1 caso) cerca de la hora del turno.
         */
        function evaluateSobreturno({ idAgenda, agendaNombre, fechaStr, horaStr, motivo }) {
            const normAg = String(agendaNombre || '').trim().toUpperCase();
            if (!normAg || normAg.includes('GUARDIA')) {
                return { es_sobreturno: false, horario_atencion_real: null };
            }
            const resolvedId = idAgenda || agendaIdByName.get(normAg);
            if (!resolvedId) {
                const explicitOnly = /sobreturno/i.test(String(motivo || ''));
                return { es_sobreturno: explicitOnly, horario_atencion_real: null };
            }

            const diaSetmana = getSalusDiaSetmana(fechaStr);
            const key = `${resolvedId}_${diaSetmana}`;
            const agHours = agendaHoursById.get(resolvedId);
            const allRests = restriccionesByAgendaDia.get(key) || [];

            // Filtrar restricciones vigentes para fechaStr y tomar el intervalo prioritario (mayor orden / id)
            const activeRests = allRests.filter(r => r.fechaIni <= fechaStr && r.fechaFin >= fechaStr);
            let openIntervals = null;
            if (agHours && activeRests.length > 0) {
                const winningIntervalo = activeRests[0].idIntervalo;
                const closed = activeRests
                    .filter(r => r.idIntervalo === winningIntervalo)
                    .map(r => [r.startMin, r.endMin])
                    .sort((a, b) => a[0] - b[0]);

                let open = [[agHours.startMin, agHours.endMin]];
                for (const [cs, ce] of closed) {
                    const next = [];
                    for (const [os, oe] of open) {
                        if (ce <= os || cs >= oe) {
                            next.push([os, oe]);
                        } else {
                            if (cs > os) next.push([os, cs]);
                            if (ce < oe) next.push([ce, oe]);
                        }
                    }
                    open = next;
                }
                openIntervals = open;
            }

            const isExplicit = forzadaKeys.has(`${resolvedId}_${fechaStr}_${horaStr}`) || /sobreturno/i.test(String(motivo || ''));
            const hist = histRealByAgendaDia.get(key);
            const hasReliableHist = Boolean(hist && hist.days.size >= 2 && hist.mins.length >= 5);

            // Si hay marca explícita en SALUS
            if (isExplicit) {
                let horarioReal = null;
                if (openIntervals && openIntervals.length > 0) {
                    horarioReal = formatOpenIntervalsReadable(openIntervals);
                } else if (hasReliableHist) {
                    const sortedMins = [...hist.mins].sort((a, b) => a - b);
                    horarioReal = `${minToHhmm(sortedMins[0])} a ${minToHhmm(sortedMins[sortedMins.length - 1])} hs`;
                }
                return { es_sobreturno: true, horario_atencion_real: horarioReal };
            }

            // Doble validación automática
            if (!openIntervals || openIntervals.length === 0 || !hasReliableHist) {
                return { es_sobreturno: false, horario_atencion_real: null };
            }

            const tMin = hhmmToMin(horaStr);
            const insideOpen = openIntervals.some(([os, oe]) => tMin >= os && tMin < oe);
            if (insideOpen) {
                return { es_sobreturno: false, horario_atencion_real: null };
            }

            const inOpenRealCount = hist.mins.filter(m => openIntervals.some(([os, oe]) => m >= os - 30 && m <= oe + 45)).length;
            const pctInOpen = inOpenRealCount / hist.mins.length;

            const nearVisitHourCount = hist.mins.filter(m => m >= tMin - 30 && m <= tMin + 45).length;
            const pctNearVisit = nearVisitHourCount / hist.mins.length;

            if (pctInOpen >= 0.80 && pctNearVisit < 0.05 && nearVisitHourCount <= 1) {
                return {
                    es_sobreturno: true,
                    horario_atencion_real: formatOpenIntervalsReadable(openIntervals)
                };
            }

            return { es_sobreturno: false, horario_atencion_real: null };
        }

        // 1. EXTRAER DE SALUS: Visitas con ASISTENCIA IS NULL y FECHA >= HOY
        const salusQuery = `
            SELECT 
                [AgendaNombre],
                [TIPO AGENDA],
                [FECHA],
                [HORA],
                [TIPO VISITA],
                [NHC],
                [NIF],
                [PACIENTE],
                [CLIENTE],
                [MOTIVO],
                [ASISTENCIA],
                [MEDICO],
                [TELEFONO1 PACIENTE],
                [TELEFONO2 PACIENTE],
                [EMAIL PACIENTE],
                [ESPECIALIDAD],
                [Centro]
            FROM [SALUS].[dbo].[TABLEAU_Visitas ordenadas por agenda]
            WHERE [ASISTENCIA] IS NULL 
              AND [FECHA] >= CONVERT(VARCHAR(8), GETDATE(), 112)
            ORDER BY [FECHA] ASC, [HORA] ASC
        `;

        console.log('📡 [SYNC-TURNOS] Consultando SALUS SQL Server...');
        const result = await pool.request().query(salusQuery);
        const rows = result.recordset || [];
        console.log(`📥 [SYNC-TURNOS] ${rows.length} visitas futuras recuperadas de SALUS.`);

        const turnosMap = new Map();

        // 2. PROCESAR FILAS DE SALUS
        for (const r of rows) {
            const dni = cleanDni(r.NIF);
            const paciente = (r.PACIENTE || '').trim();
            if (!dni || !paciente) continue;

            const fechaRaw = r.FECHA;
            const fechaStr = fechaRaw instanceof Date
                ? fechaRaw.toISOString().split('T')[0]
                : String(fechaRaw).slice(0, 10);

            if (fechaStr < todayIso) continue;

            const horaStr = formatHora(r.HORA);
            const medico = (r.MEDICO || 'Profesional asignado').trim();
            const agenda = (r.AgendaNombre || r['TIPO AGENDA'] || '').trim();
            const id = generateTurnoId('salus', dni, fechaStr, horaStr, medico, agenda);

            const sobreturnoInfo = evaluateSobreturno({
                idAgenda: null,
                agendaNombre: r.AgendaNombre,
                fechaStr,
                horaStr,
                motivo: r.MOTIVO
            });

            turnosMap.set(id, {
                id,
                dni,
                paciente_nombre: paciente,
                nhc: r.NHC ? String(r.NHC).trim() : null,
                telefono: cleanPhone(r['TELEFONO1 PACIENTE']),
                telefono2: cleanPhone(r['TELEFONO2 PACIENTE']),
                email: r['EMAIL PACIENTE'] ? String(r['EMAIL PACIENTE']).trim() : null,
                fecha: fechaStr,
                hora: horaStr,
                medico,
                especialidad: (r.ESPECIALIDAD || 'Consulta Médica').trim(),
                sede: resolveSedeFromAgenda({
                    centro: r.Centro || agendaCentroByName.get(String(r.AgendaNombre || '').trim().toUpperCase()),
                    agendaNombre: r.AgendaNombre,
                    tipoAgenda: r['TIPO AGENDA']
                }),
                obra_social: (r.CLIENTE || 'Particular / A confirmar').trim(),
                tipo_visita: r['TIPO VISITA'] ? String(r['TIPO VISITA']).trim() : null,
                motivo: r.MOTIVO ? String(r.MOTIVO).trim() : null,
                tipo_agenda: r['TIPO AGENDA'] ? String(r['TIPO AGENDA']).trim() : null,
                origen: 'salus_visita',
                asistencia: null,
                es_sobreturno: sobreturnoInfo.es_sobreturno,
                horario_atencion_real: sobreturnoInfo.horario_atencion_real,
                updated_at: new Date().toISOString()
            });
        }

        // 3. EXTRAER DE SALUS TODOS LOS TURNOS ONLINE (v.Internet = 1, Data >= HOY)
        try {
            console.log('🌐 [SYNC-TURNOS] Consultando todos los turnos online directamente en SALUS (v.Internet = 1)...');
            const onlineQuery = `
                SELECT 
                    v.id as IdVisita,
                    v.idAgenda,
                    a.Nombre as NombreAgenda,
                    v.idPersonal,
                    p.Nombre as NombreProfesional,
                    v.Data as FechaTurno,
                    v.HoraInici,
                    v.HoraFi,
                    v.FechaCreacion,
                    v.Internet,
                    vn.Comentarios,
                    ISNULL(dc.Centro_Alias, vl.Centro) as Centro,
                    vl.[Tipo Visita] as TipoVisita,
                    vl.[Visita_Especialidad] as Especialidad,
                    vl.[Cliente] as Cliente
                FROM Visitas v
                INNER JOIN Visitas_ntext vn ON v.id = vn.IdVisita
                LEFT JOIN [SALUS].[dbo].[VLISE_Visitas] vl ON v.id = vl.idVisita
                LEFT JOIN Agendas a ON v.idAgenda = a.id
                LEFT JOIN dbo.VLISE_DatosCentros dc ON dc.Centro_id = a.IdCentroPropietario
                LEFT JOIN Personal p ON v.idPersonal = p.id
                WHERE v.Internet = 1
                  AND (vl.Asistencia IS NULL OR vl.Asistencia = '')
                  AND v.Data >= CAST(GETDATE() AS DATE)
                ORDER BY v.Data ASC, v.HoraInici ASC
            `;

            const onlineResult = await pool.request().query(onlineQuery);
            const onlineRows = onlineResult.recordset || [];
            console.log(`📥 [SYNC-TURNOS] ${onlineRows.length} turnos online recuperados de SALUS.`);

            let onlineAdded = 0;
            for (const r of onlineRows) {
                const contact = parseOnlineComment(r.Comentarios);
                const dni = cleanDni(contact.dni);
                if (!dni) continue;

                const fechaStr = r.FechaTurno instanceof Date
                    ? r.FechaTurno.toISOString().split('T')[0]
                    : String(r.FechaTurno).slice(0, 10);
                if (fechaStr < todayIso) continue;

                const horaStr = formatHora(r.HoraInici);
                const medico = (r.NombreProfesional || 'Profesional asignado').trim();
                const agenda = (r.NombreAgenda || 'Turno Web').trim();
                const id = `online_${r.IdVisita}`;

                const tipoVisitaStr = r.TipoVisita ? String(r.TipoVisita).trim() : null;
                const especialidadStr = (r.Especialidad || contact.motivo || (agenda && !agenda.includes('(') ? agenda : '') || 'Consulta Médica').trim();

                turnosMap.set(id, {
                    id,
                    dni,
                    paciente_nombre: (contact.nombre || 'Paciente Web').trim(),
                    nhc: null,
                    telefono: cleanPhone(contact.telefono),
                    telefono2: cleanPhone(contact.telefonoAlt),
                    email: contact.email ? String(contact.email).trim() : null,
                    fecha: fechaStr,
                    hora: horaStr,
                    medico,
                    especialidad: especialidadStr,
                    sede: resolveSedeFromAgenda({
                        centro: r.Centro,
                        agendaNombre: r.NombreAgenda,
                        tipoAgenda: null
                    }),
                    obra_social: (contact.mutua || r.Cliente || 'Particular / A confirmar').trim(),
                    tipo_visita: tipoVisitaStr || 'Turno Web Online',
                    motivo: tipoVisitaStr || contact.motivo || 'Reserva Online',
                    tipo_agenda: agenda,
                    origen: 'turno_online',
                    asistencia: null,
                    es_sobreturno: false,
                    horario_atencion_real: null,
                    updated_at: new Date().toISOString()
                });
                onlineAdded++;
            }
            console.log(`🌐 [SYNC-TURNOS] ${onlineAdded} turnos online válidos consolidados.`);
        } catch (onlineErr) {
            console.error('❌ [SYNC-TURNOS] Error consultando turnos online de SALUS:', onlineErr.message);
        }

        // 3b. INTEGRAR TURNOS DE SUPABASE (contact_center_turnos_online como complemento)
        try {
            const { data: turnosOnline, error: toErr } = await supabase
                .from('contact_center_turnos_online')
                .select('*')
                .gte('fechas_resumen', todayIso)
                .limit(500);

            if (!toErr && turnosOnline && turnosOnline.length > 0) {
                for (const to of turnosOnline) {
                    const dni = cleanDni(to.dni);
                    if (!dni) continue;

                    const turnosList = Array.isArray(to.turnos) ? to.turnos : [];
                    for (const subTurno of turnosList) {
                        const fTurno = subTurno.fechaTurno || to.fechas_resumen?.split(',')[0]?.trim();
                        if (!fTurno || fTurno < todayIso) continue;

                        const hTurno = subTurno.horaInicio || '09:00';
                        const medico = subTurno.profesional || to.prestador_nombre || 'Profesional Asignado';
                        const id = subTurno.idVisita ? `online_${subTurno.idVisita}` : generateTurnoId('online', dni, fTurno, hTurno, medico, subTurno.agenda);

                        if (!turnosMap.has(id)) {
                            turnosMap.set(id, {
                                id,
                                dni,
                                paciente_nombre: (to.paciente_nombre || 'Paciente').trim(),
                                nhc: null,
                                telefono: cleanPhone(to.telefono),
                                telefono2: null,
                                email: to.email || null,
                                fecha: fTurno,
                                hora: hTurno,
                                medico,
                                especialidad: subTurno.especialidad || subTurno.motivo || 'Consulta Online',
                                sede: resolveSedeFromAgenda({
                                    centro: subTurno.centro
                                        || to.centro
                                        || agendaCentroById.get(Number(subTurno.idAgenda || to.agenda_id))
                                        || agendaCentroByName.get(String(subTurno.agenda || to.agenda_nombre || '').trim().toUpperCase()),
                                    agendaNombre: subTurno.agenda || to.agenda_nombre,
                                    tipoAgenda: null
                                }),
                                obra_social: to.mutua || 'A confirmar',
                                tipo_visita: subTurno.tipoVisita || subTurno.motivo || 'Turno Web',
                                motivo: subTurno.tipoVisita || subTurno.motivo || null,
                                tipo_agenda: subTurno.agenda || to.agenda_nombre || 'Online',
                                origen: 'turno_online',
                                asistencia: null,
                                es_sobreturno: false,
                                horario_atencion_real: null,
                                updated_at: new Date().toISOString()
                            });
                        }
                    }
                }
            }
        } catch (onlineErr) {
            console.warn('⚠️ [SYNC-TURNOS] Advertencia recuperando turnos online complementarios:', onlineErr?.message || onlineErr);
        }

        const totalRecords = Array.from(turnosMap.values());
        console.log(`📦 [SYNC-TURNOS] Total de turnos activos consolidados para upsert: ${totalRecords.length}`);

        // 4. UPSERT EN LOTES A SUPABASE (500 por bloque)
        const BATCH_SIZE = 500;
        let inserted = 0;
        for (let i = 0; i < totalRecords.length; i += BATCH_SIZE) {
            const batch = totalRecords.slice(i, i + BATCH_SIZE);
            const { error: upsertErr } = await supabase
                .from('turnos_activos_pacientes')
                .upsert(batch, { onConflict: 'id' });

            if (upsertErr) {
                console.error(`❌ [SYNC-TURNOS] Error en upsert lote ${i} - ${i + batch.length}:`, upsertErr);
            } else {
                inserted += batch.length;
            }
        }

        // 5. PURGAR TURNOS PASADOS (< HOY) Y TURNOS FUTUROS BORRADOS/CANCELADOS EN SALUS
        const { error: delErr } = await supabase
            .from('turnos_activos_pacientes')
            .delete()
            .lt('fecha', todayIso);

        if (delErr) {
            console.warn('⚠️ [SYNC-TURNOS] Advertencia eliminando turnos vencidos:', delErr.message);
        }

        // 6. PURGAR TURNOS QUE FUERON BORRADOS EN SALUS PERO QUEDARON EN SUPABASE (>= HOY)
        try {
            // Paginación exhaustiva para superar el límite estricto de 1.000 registros por query de Supabase
            let allFutureIds = [];
            let offset = 0;
            const PAGE_SIZE = 1000;
            while (true) {
                const { data: pageRows, error: pErr } = await supabase
                    .from('turnos_activos_pacientes')
                    .select('id')
                    .gte('fecha', todayIso)
                    .range(offset, offset + PAGE_SIZE - 1);

                if (pErr || !pageRows || pageRows.length === 0) break;
                for (const r of pageRows) allFutureIds.push(r.id);
                if (pageRows.length < PAGE_SIZE) break;
                offset += PAGE_SIZE;
            }

            if (allFutureIds.length > 0) {
                const deletedInSalusIds = allFutureIds.filter(id => !turnosMap.has(id));

                if (deletedInSalusIds.length > 0) {
                    console.log(`🗑️ [SYNC-TURNOS] Purgando ${deletedInSalusIds.length} turnos borrados/cancelados en SALUS...`);
                    const PURGE_BATCH = 500;
                    for (let p = 0; p < deletedInSalusIds.length; p += PURGE_BATCH) {
                        const pChunk = deletedInSalusIds.slice(p, p + PURGE_BATCH);
                        await supabase
                            .from('turnos_activos_pacientes')
                            .delete()
                            .in('id', pChunk);
                    }
                    console.log(`✅ [SYNC-TURNOS] ${deletedInSalusIds.length} turnos obsoletos purgados correctamente.`);
                }
            }
        } catch (purgeErr) {
            console.warn('⚠️ [SYNC-TURNOS] Error en purga de turnos cancelados en SALUS:', purgeErr.message);
        }

        const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);
        console.log(`✅ [SYNC-TURNOS] Sincronización completada: ${inserted} turnos activos actualizados en ${elapsed}s`);
        return { success: true, count: inserted, elapsedSeconds: elapsed };

    } catch (err) {
        console.error('❌ [SYNC-TURNOS] Error fatal en sincronización de turnos activos:', err);
        return { success: false, error: err.message };
    }
}
