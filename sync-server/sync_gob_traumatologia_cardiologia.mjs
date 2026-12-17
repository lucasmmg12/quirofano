/**
 * Sincronizador Gobernanza de Datos: Traumatología y Cardiología (SALUS -> Supabase)
 * Pobla `gob_servicio_produccion_mensual` desde 2025-01 hasta el mes actual.
 * - Traumatología: Consultas (Presente / Sobreturno / Ausente / Sin Reg) + Derivaciones captadas (RX, TAC, Kinesiología en ventana 0-45 días).
 * - Cardiología: Consultas, ECG Consultorio, ECG Chequeo, Ecodoppler Cardiológico/Vascular, Ergometría, Holter/MAPA e Interconsultas.
 */
import 'dotenv/config';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import sql from 'mssql';
import { createClient } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '.env') });

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
    console.error('❌ Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en sync-server/.env');
    process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
    auth: { persistSession: false }
});

const SQL_CONFIG = {
    server: process.env.SALUS_DB_HOST || '128.223.16.29',
    port: parseInt(process.env.SALUS_DB_PORT || '2450', 10),
    user: process.env.SALUS_DB_USER || 'SalusConsulta',
    password: process.env.SALUS_DB_PASSWORD || 'ConsultaSALUS1234',
    database: process.env.SALUS_DB_NAME || 'SALUS',
    options: {
        encrypt: false,
        trustServerCertificate: true,
        enableArithAbort: true,
        requestTimeout: 120000,
        connectionTimeout: 25000,
        tdsVersion: '7_4',
    },
    pool: { max: 4, min: 0, idleTimeoutMillis: 30000 },
};

function cleanName(str) {
    return String(str || '')
        .replace(/\s+/g, ' ')
        .trim()
        .toUpperCase();
}

function normalizeSede(centro, grupoAgenda) {
    const raw = `${centro || ''} ${grupoAgenda || ''}`.toUpperCase();
    if (raw.includes('SEDE 3') || raw.includes('SL SEDE 3') || raw.includes('SSL3')) return 'SAN LUIS SEDE 3';
    if (raw.includes('SUR') || raw.includes('SSLS')) return 'SAN LUIS SUR';
    if (raw.includes('NORTE') || raw.includes('SLN')) return 'SAN LUIS NORTE';
    if (raw.includes('SANTA FE') || raw.includes('SSFS')) return 'SANTA FE';
    return cleanName(centro) || 'GENERAL';
}

function classifyAsistencia(asist) {
    const a = cleanName(asist);
    if (a === 'PRESENTE') return 'presente';
    if (a.includes('SOBRETURNO')) return 'sobreturno';
    if (a.includes('AUSEN')) return 'ausente';
    return 'sin_registrar';
}

function isQxRoomAgenda(agenda) {
    const a = cleanName(agenda);
    return !a || a.startsWith('QX') || a.startsWith('QUIROFANO') || a.startsWith('SALA DE PARTO');
}

function classifyCardioCategory(especialidad, tipoVisita, agenda) {
    const esp = cleanName(especialidad);
    const tv = cleanName(tipoVisita);
    const ag = cleanName(agenda);

    // Excluir explícitamente dopplers obstétricos/ginecológicos/testiculares de ecografistas generales
    if (
        !esp.includes('CARDIO') &&
        (tv.includes('OBSTET') || tv.includes('TOCOGIN') || tv.includes('TESTIC') || tv.includes('VESICULAS') || tv.includes('OTROS ORGANOS') || tv.includes('OTRAS REGIONES'))
    ) {
        return null;
    }

    if (tv.includes('INTERCONSULTA') && (tv.includes('CARDIO') || esp.includes('CARDIO'))) {
        return 'INTERCONSULTA';
    }
    if ((tv.includes('ELECTRO') || tv.includes('ECG')) && (tv.includes('CHEQUEO') || tv.includes('(CHQ)'))) {
        return 'ECG_CHEQUEO';
    }
    if (tv.includes('ELECTRO') || tv.includes('ECG')) {
        return 'ECG';
    }
    if (tv.includes('ERGOMET') || ag.includes('ERGOMET')) {
        return 'ERGOMETRIA';
    }
    if (tv.includes('HOLTER') || tv.includes('MAPA') || tv.includes('PRESUROM') || ag.includes('HOLTER') || ag.includes('MAPA') || ag.includes('PRESUROM')) {
        return 'HOLTER_MAPA';
    }
    if (
        tv.includes('ECOCARD') || ag.includes('ECOCARD') ||
        (tv.includes('DOPPLER') && (esp.includes('CARDIO') || tv.includes('CARDIO') || tv.includes('VASOS DE CUELLO') || tv.includes('ARTERIAL') || tv.includes('VENOSO') || tv.includes('PERIFERIC')))
    ) {
        return 'ECODOPPLER_CARDIO';
    }
    if (esp.includes('CARDIO')) {
        return 'CONSULTA';
    }
    return null;
}

function buildMonthRanges(startYear = 2025, startMonth = 1) {
    const now = new Date();
    const endYear = now.getFullYear();
    const endMonth = now.getMonth() + 1;
    const ranges = [];
    let y = startYear;
    let m = startMonth;
    while (y < endYear || (y === endYear && m <= endMonth)) {
        const desde = `${y}-${String(m).padStart(2, '0')}-01`;
        const ny = m === 12 ? y + 1 : y;
        const nm = m === 12 ? 1 : m + 1;
        const hasta = `${ny}-${String(nm).padStart(2, '0')}-01`;
        ranges.push({ ym: `${y}-${String(m).padStart(2, '0')}`, desde, hasta });
        y = ny;
        m = nm;
    }
    return ranges;
}

function addAgg(map, keyObj, asistenciaType, idPaciente) {
    const key = `${keyObj.servicio}||${keyObj.anio_mes}||${keyObj.prestador}||${keyObj.sede}||${keyObj.categoria}`;
    if (!map.has(key)) {
        map.set(key, {
            ...keyObj,
            asistidos_presente: 0,
            asistidos_sobreturno: 0,
            ausentes: 0,
            sin_registrar: 0,
            pacientesSet: new Set(),
        });
    }
    const bucket = map.get(key);
    if (asistenciaType === 'presente') {
        bucket.asistidos_presente++;
        if (idPaciente) bucket.pacientesSet.add(idPaciente);
    } else if (asistenciaType === 'sobreturno') {
        bucket.asistidos_sobreturno++;
        if (idPaciente) bucket.pacientesSet.add(idPaciente);
    } else if (asistenciaType === 'ausente') {
        bucket.ausentes++;
    } else {
        bucket.sin_registrar++;
    }
}

export async function syncTraumaCardio({ startYear = 2025, startMonth = 1 } = {}) {
    console.log(`[Sync Trauma/Cardio] Conectando a SALUS (${startYear}-${String(startMonth).padStart(2, '0')} -> hoy)...`);
    const pool = await sql.connect(SQL_CONFIG);
    const aggMap = new Map();

    // Para derivaciones de Traumatología (ventana 0-45 días): idPaciente -> array de { dateMs, prestador, sede, ym }
    const traumaVisitsByPatient = new Map();
    const months = buildMonthRanges(startYear, startMonth);

    try {
        // PASO 1: Recorrer meses para Consultas/Prácticas de TRAUMATOLOGIA y CARDIOLOGIA
        for (const { ym, desde, hasta } of months) {
            const q = `
                SELECT
                    v.idPaciente,
                    v.[Fecha Visita] AS fecha_visita,
                    LTRIM(RTRIM(ISNULL(v.Visita_Especialidad, ''))) AS especialidad,
                    LTRIM(RTRIM(ISNULL(v.[Tipo Visita], ''))) AS tipo_visita,
                    LTRIM(RTRIM(ISNULL(v.Agenda, ''))) AS agenda,
                    LTRIM(RTRIM(ISNULL(v.Responsable, ''))) AS responsable,
                    LTRIM(RTRIM(ISNULL(v.Centro, ''))) AS centro,
                    LTRIM(RTRIM(ISNULL(v.[Grupo Agenda], ''))) AS grupo_agenda,
                    LTRIM(RTRIM(ISNULL(v.Asistencia, ''))) AS asistencia
                FROM [SALUS].[dbo].[VLISE_Visitas] v WITH (NOLOCK)
                WHERE v.[Fecha Visita] >= '${desde}' AND v.[Fecha Visita] < '${hasta}'
                  AND (
                    v.Visita_Especialidad LIKE '%TRAUMA%'
                    OR v.Visita_Especialidad LIKE '%ORTOPED%'
                    OR v.Visita_Especialidad LIKE '%CARDIO%'
                    OR v.[Tipo Visita] LIKE '%ELECTRO%'
                    OR v.[Tipo Visita] LIKE '%ERGOMET%'
                    OR v.[Tipo Visita] LIKE '%HOLTER%'
                    OR v.[Tipo Visita] LIKE '%MAPA%'
                    OR v.[Tipo Visita] LIKE '%PRESUROM%'
                    OR v.[Tipo Visita] LIKE '%ECOCARD%'
                    OR v.[Tipo Visita] LIKE '%DOPPLER%'
                    OR v.[Tipo Visita] LIKE '%CARDIO%'
                  )
            `;
            const res = await pool.request().query(q);
            const rows = res.recordset || [];
            let tCount = 0;
            let cCount = 0;

            for (const r of rows) {
                const esp = cleanName(r.especialidad);
                const ag = cleanName(r.agenda);
                const resp = cleanName(r.responsable);
                const sede = normalizeSede(r.centro, r.grupo_agenda);
                const asist = classifyAsistencia(r.asistencia);
                const idPac = r.idPaciente ? Number(r.idPaciente) : null;

                // A. TRAUMATOLOGIA
                if (esp.includes('TRAUMA') || esp.includes('ORTOPED')) {
                    if (isQxRoomAgenda(ag)) continue;
                    const prestador = ag || resp || 'SIN PRESTADOR';
                    addAgg(aggMap, {
                        servicio: 'TRAUMATOLOGIA',
                        anio_mes: ym,
                        prestador,
                        sede,
                        categoria: 'CONSULTA',
                    }, asist, idPac);
                    tCount++;

                    if (idPac && (asist === 'presente' || asist === 'sobreturno') && r.fecha_visita) {
                        const dMs = new Date(r.fecha_visita).getTime();
                        if (Number.isFinite(dMs)) {
                            if (!traumaVisitsByPatient.has(idPac)) traumaVisitsByPatient.set(idPac, []);
                            traumaVisitsByPatient.get(idPac).push({ dateMs: dMs, prestador, sede, ym });
                        }
                    }
                    continue;
                }

                // B. CARDIOLOGIA
                const catCardio = classifyCardioCategory(esp, r.tipo_visita, ag);
                if (!catCardio) continue;
                if (isQxRoomAgenda(ag) && catCardio === 'CONSULTA') continue;

                // Resolver prestador: si la agenda es un equipo/sala genérica (ERGOMETRIA, HOLTER, etc.), usar Responsable si existe
                const isGenericAgenda = !ag || ['ERGOMETRIA', 'HOLTER', 'MAPA', 'ECOCARDIO', 'ELECTRO', 'ELECTROCARDIOGRAMA', 'GUARDIA'].some(g => ag === g);
                const prestadorCardio = (isGenericAgenda && resp) ? resp : (ag || resp || 'EQUIPO CARDIOLOGIA');

                addAgg(aggMap, {
                    servicio: 'CARDIOLOGIA',
                    anio_mes: ym,
                    prestador: prestadorCardio,
                    sede,
                    categoria: catCardio,
                }, asist, idPac);
                cCount++;
            }
            console.log(`  [${ym}] Trauma filas: ${tCount} | Cardio filas: ${cCount}`);
        }

        // Ordenar visitas de traumatología por fecha para cruce rápido de derivaciones
        for (const arr of traumaVisitsByPatient.values()) {
            arr.sort((a, b) => a.dateMs - b.dateMs);
        }

        // PASO 2: Calcular derivaciones captadas de Traumatología (RX, TAC, Kinesiología en ventana 0-45 días post-consulta)
        console.log(`[Sync Trauma/Cardio] Calculando derivaciones captadas (RX / TAC / Kinesio) para ${traumaVisitsByPatient.size} pacientes de Traumatología...`);
        const WINDOW_MS = 45 * 24 * 60 * 60 * 1000;
        const dedupDeriv = new Set(); // evita contar 2 veces el mismo estudio/día del paciente

        for (const { ym, desde, hasta } of months) {
            const qDer = `
                SELECT
                    v.idPaciente,
                    v.[Fecha Visita] AS fecha_visita,
                    LTRIM(RTRIM(ISNULL(v.Visita_Especialidad, ''))) AS especialidad,
                    LTRIM(RTRIM(ISNULL(v.[Tipo Visita], ''))) AS tipo_visita
                FROM [SALUS].[dbo].[VLISE_Visitas] v WITH (NOLOCK)
                WHERE v.[Fecha Visita] >= '${desde}' AND v.[Fecha Visita] < '${hasta}'
                  AND v.Asistencia IN ('Presente', 'SOBRETURNO')
                  AND (
                    v.Visita_Especialidad LIKE '%RADIOLOG%'
                    OR v.Visita_Especialidad LIKE '%TOMOGRAF%'
                    OR v.Visita_Especialidad LIKE '%KINESIO%'
                    OR v.Visita_Especialidad LIKE '%REHABILIT%'
                    OR v.Visita_Especialidad LIKE '%FISIAT%'
                    OR v.[Tipo Visita] LIKE '%RX %'
                    OR v.[Tipo Visita] LIKE '%RADIOGRAF%'
                    OR v.[Tipo Visita] LIKE '%TOMOGRAF%'
                    OR v.[Tipo Visita] LIKE '%TAC %'
                    OR v.[Tipo Visita] LIKE '%KINES%'
                  )
            `;
            const rDer = await pool.request().query(qDer);
            for (const d of (rDer.recordset || [])) {
                const idPac = d.idPaciente ? Number(d.idPaciente) : null;
                if (!idPac || !traumaVisitsByPatient.has(idPac)) continue;
                const dMs = new Date(d.fecha_visita).getTime();
                if (!Number.isFinite(dMs)) continue;

                // Buscar la consulta traumatológica más reciente en los 45 días previos (o mismo día)
                const visits = traumaVisitsByPatient.get(idPac);
                let matchedVisit = null;
                for (let i = visits.length - 1; i >= 0; i--) {
                    const diff = dMs - visits[i].dateMs;
                    if (diff >= -86400000 && diff <= WINDOW_MS) {
                        matchedVisit = visits[i];
                        break;
                    }
                }
                if (!matchedVisit) continue;

                const txt = `${cleanName(d.especialidad)} ${cleanName(d.tipo_visita)}`;
                let catDer = null;
                if (txt.includes('TOMOGRAF') || txt.includes('TAC ')) catDer = 'TAC_DERIVADA';
                else if (txt.includes('KINES') || txt.includes('REHABILIT') || txt.includes('FISIAT')) catDer = 'KINESIO_DERIVADA';
                else if (txt.includes('RADIOLOG') || txt.includes('RADIOGRAF') || txt.includes('RX ')) catDer = 'RX_DERIVADA';
                if (!catDer) continue;

                const dayStr = new Date(dMs).toISOString().slice(0, 10);
                const dKey = `${idPac}||${catDer}||${dayStr}`;
                if (dedupDeriv.has(dKey)) continue;
                dedupDeriv.add(dKey);

                addAgg(aggMap, {
                    servicio: 'TRAUMATOLOGIA',
                    anio_mes: matchedVisit.ym,
                    prestador: matchedVisit.prestador,
                    sede: matchedVisit.sede,
                    categoria: catDer,
                }, 'presente', idPac);
            }
        }
    } finally {
        await pool.close();
    }

    // Preparar payload final para Supabase
    const nowIso = new Date().toISOString();
    const upsertRows = Array.from(aggMap.values()).map(b => ({
        servicio: b.servicio,
        anio_mes: b.anio_mes,
        prestador: b.prestador,
        sede: b.sede,
        categoria: b.categoria,
        asistidos_presente: b.asistidos_presente,
        asistidos_sobreturno: b.asistidos_sobreturno,
        ausentes: b.ausentes,
        sin_registrar: b.sin_registrar,
        pacientes_unicos: b.pacientesSet.size,
        updated_at: nowIso,
    }));

    console.log(`[Sync Trauma/Cardio] Subiendo ${upsertRows.length} filas agregadas a Supabase...`);
    const BATCH = 400;
    for (let i = 0; i < upsertRows.length; i += BATCH) {
        const chunk = upsertRows.slice(i, i + BATCH);
        const { error } = await supabase
            .from('gob_servicio_produccion_mensual')
            .upsert(chunk, { onConflict: 'servicio,anio_mes,prestador,sede,categoria' });
        if (error) {
            throw new Error(`Error upsert lote ${i}: ${error.message}`);
        }
    }

    console.log(`[Sync Trauma/Cardio] ✅ Sincronización completa: ${upsertRows.length} registros actualizados.`);
    return { totalRows: upsertRows.length };
}

// Ejecución directa CLI
const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectRun) {
    syncTraumaCardio()
        .then(() => process.exit(0))
        .catch(err => {
            console.error('[Sync Trauma/Cardio] ❌ Error fatal:', err);
            process.exit(1);
        });
}
