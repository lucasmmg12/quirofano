/**
 * sync_auditoria_hc.mjs
 * Sincronizador y Motor de Reglas del Auditor de Historias Clínicas conectado a SALUS (:2450)
 *
 * Alcance:
 *  - Internados Activos (auditoría concurrente en vivo)
 *  - Altas de los últimos N días (default 60 días — auditoría retrospectiva)
 *
 * Reglas de consistencia:
 *  1. Gaps diarios (exime día de ingreso y día de alta; reasigna guardia nocturna 00:00–05:59 al día anterior)
 *  2. Copy-paste entre evoluciones consecutivas (similitud Jaccard > 85%)
 *  3. Foja Quirúrgica faltante o incompleta (EXCEPCIÓN: Video Endoscopías — VEDA, VCC, etc. — están exentas y OK)
 *  4. Alta Médica / Epicrisis faltante en pacientes con alta administrativa (>= 1 día de estadía)
 *
 * Optimización de consumo:
 *  - Solo consulta visitas médicas de internación (omite enfermería y cargas de consumos)
 *  - Guarda 1 fila compacta por admisión en Supabase `hc_salus_auditoria`
 *  - Preserva `estado_gestion`, `observaciones_auditor`, `gestionado_por`, `gestionado_at`
 */

import sql from 'mssql';
import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envLocal = path.join(__dirname, '.env');
const envParent = path.join(__dirname, '..', '.env');
dotenv.config({ path: fs.existsSync(envLocal) ? envLocal : envParent });

const SQL_CONFIG = {
    server: process.env.SALUS_HOST || process.env.SALUS_DB_SERVER || '128.223.16.29',
    port: parseInt(process.env.SALUS_PORT || process.env.SALUS_DB_PORT || '2450', 10),
    user: process.env.SALUS_USER || process.env.SALUS_DB_USER || 'SalusConsulta',
    password: process.env.SALUS_PASSWORD || process.env.SALUS_DB_PASSWORD || 'ConsultaSALUS1234',
    database: process.env.SALUS_DATABASE || process.env.SALUS_DB_NAME || 'SALUS',
    options: {
        encrypt: false,
        trustServerCertificate: true,
        enableArithAbort: true,
        requestTimeout: 180000,
        connectionTimeout: 25000,
        tdsVersion: '7_4',
    },
    pool: { max: 5, min: 0, idleTimeoutMillis: 30000 },
};

const supabaseUrl = process.env.VITE_SUPABASE_URL || 'https://hakysnqiryimxbwdslwe.supabase.co';
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const supabase = createClient(supabaseUrl, supabaseKey);

const VIDEO_ENDOSCOPIA_REGEX = /(\b(VEDA|VCC|CPRE|200137|200138)\b|ENDOSCOP\w*|COLONOSCOP\w*|GASTROSCO\w*|BRONCOSCOP\w*|CISTOSCOP\w*|RECTOSIGMOID\w*|POLIPECTOM\w*)/i;

function log(msg) {
    const ts = new Date().toISOString().replace('T', ' ').substring(0, 19);
    console.log(`[${ts}] [SYNC-AUDITORIA-HC] ${msg}`);
}

function cleanStr(v) {
    if (v === null || v === undefined) return '';
    const s = String(v).trim();
    return s.toLowerCase() === 'null' ? '' : s;
}

function formatDMY(d) {
    if (!d || isNaN(d.getTime())) return '';
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
}

function toLocalDate(val) {
    if (!val) return null;
    if (val instanceof Date) return isNaN(val.getTime()) ? null : new Date(val.getTime());
    const s = String(val).trim();
    const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
    if (dmy) return new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
    const d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
}

function normalizeExactText(txt) {
    return String(txt || '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}

function isVideoEndoscopia(text) {
    return VIDEO_ENDOSCOPIA_REGEX.test(String(text || ''));
}

function chunkArray(arr, size) {
    const out = [];
    for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
    return out;
}

export async function syncAuditoriaHC({ daysBack = 60, existingPool = null } = {}) {
    log(`Iniciando sincronización de Auditoría HC desde SALUS (Internados Activos + Altas últimos ${daysBack} días)...`);
    let pool = existingPool;
    let shouldClose = false;

    try {
        if (!pool) {
            pool = await sql.connect(SQL_CONFIG);
            shouldClose = true;
        }

        // 1. Cargar criterios de asignación de Supabase (opcional)
        let criterios = [];
        try {
            const { data } = await supabase.from('asignaciones_criterios').select('*');
            criterios = data || [];
        } catch { /* ignore */ }

        const matchResponsable = (os, esp) => {
            if (!criterios.length) return null;
            const normOs = cleanStr(os).toLowerCase();
            const normEsp = cleanStr(esp).toLowerCase();
            const hit = criterios.find((c) => {
                const cOs = cleanStr(c.obra_social).toLowerCase();
                const cEsp = cleanStr(c.especialidad).toLowerCase();
                const okOs = !cOs || (normOs && normOs.includes(cOs));
                const okEsp = !cEsp || (normEsp && normEsp.includes(cEsp));
                return okOs && okEsp && (cOs || cEsp);
            });
            return hit?.responsable || null;
        };

        // 2. Admisiones de internación (Activas + Altas de los últimos N días)
        // Cruzamos con HP_AsignacionUbicaciones para saber si la cama sigue realmente ocupada
        // o si el paciente ya liberó la cama aunque le hayan dejado Fecha alta = NULL en SALUS.
        const qAdm = `
            WITH Ubicaciones AS (
                SELECT
                    idHospitalizacionNueva AS id_admision,
                    SUM(CASE WHEN fechaFin IS NULL THEN 1 ELSE 0 END) AS camas_abiertas,
                    MAX(fechaFin) AS ultima_salida_cama
                FROM [SALUS].[dbo].[HP_AsignacionUbicaciones] WITH (NOLOCK)
                WHERE idHospitalizacionNueva IS NOT NULL
                GROUP BY idHospitalizacionNueva
            )
            SELECT
                a.idAdmision AS id_admision,
                LTRIM(RTRIM(a.[Número admisión])) AS numero_admision,
                LTRIM(RTRIM(CAST(a.NHC AS VARCHAR(50)))) AS nhc,
                LTRIM(RTRIM(CAST(a.NIF AS VARCHAR(50)))) AS dni,
                LTRIM(RTRIM(a.Paciente)) AS paciente,
                a.Edad AS edad,
                LTRIM(RTRIM(a.Cliente)) AS obra_social,
                LTRIM(RTRIM(a.Servicio)) AS servicio,
                LTRIM(RTRIM(a.Especialidad)) AS especialidad,
                LTRIM(RTRIM(a.Habitación)) AS habitacion,
                LTRIM(RTRIM(a.Doctor)) AS medico_cabecera,
                LTRIM(RTRIM(a.Proceso)) AS proceso,
                a.[Fecha ingreso] AS fecha_ingreso,
                a.[Fecha alta] AS fecha_alta,
                LTRIM(RTRIM(a.[Motivo de alta])) AS motivo_alta,
                ISNULL(u.camas_abiertas, 0) AS camas_abiertas,
                u.ultima_salida_cama AS ultima_salida_cama
            FROM [SALUS].[dbo].[TABLEAU_Admisiones] a WITH (NOLOCK)
            LEFT JOIN Ubicaciones u ON u.id_admision = a.idAdmision
            WHERE ISNULL(a.Servicio, '') NOT IN ('CHEQUEO', 'LABORATORIO', 'IMAGENES')
              AND ISNULL(a.Servicio, '') NOT LIKE '%TOMOGRAF%'
              AND ISNULL(a.Servicio, '') NOT LIKE '%ECOGRAF%'
              AND ISNULL(a.Servicio, '') NOT LIKE '%CONSULTORIO%'
              AND ISNULL(a.Servicio, '') NOT LIKE '%HEMOTERAP%'
              AND ISNULL(a.Habitación, '') NOT LIKE '%TOMOGRAF%'
              AND ISNULL(a.Habitación, '') NOT LIKE '%ECOGRAF%'
              AND ISNULL(a.Habitación, '') NOT LIKE '%RAYOS%'
              AND ISNULL(a.Habitación, '') NOT LIKE '%RESONANC%'
              AND ISNULL(a.Habitación, '') NOT LIKE '%MAMOGRAF%'
              AND ISNULL(a.Habitación, '') NOT LIKE '%HEMOTERAP%'
              AND ISNULL(a.[Número admisión], '') NOT LIKE 'A%'
              AND (
                  (a.[Fecha alta] IS NULL AND a.[Fecha ingreso] >= DATEADD(DAY, -120, GETDATE()))
                  OR (a.[Fecha alta] >= DATEADD(DAY, -${Number(daysBack)}, GETDATE()))
              )
              AND (a.[Número admisión] LIKE 'I%' OR a.[Número admisión] LIKE 'H%' OR a.[Número admisión] LIKE 'UCI%' OR a.[Número admisión] LIKE 'N%' OR a.[Número admisión] LIKE 'P%' OR a.[Número admisión] LIKE 'T%' OR a.[Número admisión] LIKE 'SR%' OR a.Habitación IS NOT NULL)
            ORDER BY a.[Fecha ingreso] DESC
        `;
        const resAdm = await pool.request().query(qAdm);
        const admisiones = resAdm.recordset || [];
        log(`Admisiones recuperadas: ${admisiones.length}`);

        if (admisiones.length === 0) {
            return { total: 0, upserted: 0 };
        }

        const admIds = admisiones.map((a) => Number(a.id_admision)).filter((n) => !isNaN(n));
        const dnisSet = new Set(admisiones.map((a) => cleanStr(a.dni).replace(/\D/g, '')).filter(Boolean));

        // 3. Visitas médicas relevantes (Evoluciones, Alta Médica, Epicrisis) — omitimos Enfermería y Consumos
        const visitasByAdm = new Map();
        for (const idChunk of chunkArray(admIds, 400)) {
            const idList = idChunk.join(',');
            const qVis = `
                SELECT
                    v.idVisita AS id_visita,
                    v.IdHospitalizacion AS id_admision,
                    v.[Fecha Visita] AS fecha_visita,
                    v.[Fecha Hora Creacion] AS fecha_creacion,
                    LTRIM(RTRIM(v.[Tipo Visita])) AS tipo_visita,
                    LTRIM(RTRIM(v.Responsable)) AS profesional,
                    LTRIM(RTRIM(v.Visita_Especialidad)) AS especialidad,
                    LEFT(LTRIM(RTRIM(CAST(ir.valorM AS NVARCHAR(MAX)))), 600) AS texto_item
                FROM [SALUS].[dbo].[VLISE_Visitas] v WITH (NOLOCK)
                LEFT JOIN [SALUS].[dbo].[PR InstRespVisitaPaciente] ir WITH (NOLOCK)
                    ON v.idVisita = ir.idVisita
                    AND ir.valorM IS NOT NULL
                    AND LEN(LTRIM(RTRIM(CAST(ir.valorM AS NVARCHAR(MAX))))) > 2
                WHERE v.IdHospitalizacion IN (${idList})
                  AND (
                      v.[Tipo Visita] LIKE '%EVOLUCION%'
                      OR v.[Tipo Visita] LIKE '%ALTA MEDICA%'
                      OR v.[Tipo Visita] LIKE '%EPICRISIS%'
                      OR v.[Tipo Visita] LIKE '%REGMED%'
                      OR v.[Tipo Visita] LIKE '%NOVEDADES MED GUARDIA%'
                  )
                ORDER BY v.[Fecha Visita] ASC, v.[Fecha Hora Creacion] ASC
            `;
            const rVis = await pool.request().query(qVis);
            for (const row of (rVis.recordset || [])) {
                const admId = Number(row.id_admision);
                if (!visitasByAdm.has(admId)) visitasByAdm.set(admId, new Map());
                const vMap = visitasByAdm.get(admId);
                const vid = Number(row.id_visita);
                if (!vMap.has(vid)) {
                    vMap.set(vid, {
                        id_visita: vid,
                        fecha_visita: toLocalDate(row.fecha_visita),
                        fecha_creacion: toLocalDate(row.fecha_creacion),
                        tipo_visita: cleanStr(row.tipo_visita),
                        profesional: cleanStr(row.profesional),
                        especialidad: cleanStr(row.especialidad),
                        textos: [],
                    });
                }
                const txt = cleanStr(row.texto_item);
                if (txt) {
                    const entry = vMap.get(vid);
                    if (entry.textos.length < 4) entry.textos.push(txt);
                }
            }
        }

        // 4. Fojas Quirúrgicas por idadmision
        const fojasByAdm = new Map();
        for (const idChunk of chunkArray(admIds, 400)) {
            const idList = idChunk.join(',');
            const qFoja = `
                SELECT
                    idvisita,
                    idadmision,
                    [Núm. Admisión] AS num_admision,
                    [Fecha] AS fecha_cirugia,
                    [Hora de comienzo] AS hora_comienzo,
                    [Hora Finalización] AS hora_fin,
                    [Cirujano] AS cirujano,
                    [Primer Ayudante] AS ayudante1,
                    [Anestesista] AS anestesista,
                    [Instrumentador/a] AS instrumentador,
                    [Diagnostico 1] AS diag_preop,
                    [Diagnóstico Post-operatorio] AS diag_postop,
                    [Procedimiento quirúrgico] AS proc1,
                    [Procedimiento quirúrgico 2] AS proc2,
                    LEFT(LTRIM(RTRIM(CAST([Operacion y Hallazgos] AS NVARCHAR(MAX)))), 500) AS hallazgos,
                    LEFT(LTRIM(RTRIM(CAST([Observaciones] AS NVARCHAR(MAX)))), 300) AS observaciones
                FROM [SALUS].[dbo].[TABLEAU_FojaQuirurgica] WITH (NOLOCK)
                WHERE idadmision IN (${idList})
            `;
            const rFoja = await pool.request().query(qFoja);
            for (const f of (rFoja.recordset || [])) {
                const admId = Number(f.idadmision);
                if (!fojasByAdm.has(admId)) fojasByAdm.set(admId, []);
                const missing = [];
                if (!cleanStr(f.cirujano)) missing.push('Cirujano');
                if (!cleanStr(f.hora_comienzo)) missing.push('Hora inicio');
                if (!cleanStr(f.hora_fin)) missing.push('Hora fin');
                if (!cleanStr(f.diag_preop) && !cleanStr(f.diag_postop)) missing.push('Diagnóstico');
                if (!cleanStr(f.proc1)) missing.push('Procedimiento');
                if (!cleanStr(f.hallazgos)) missing.push('Operación y Hallazgos');

                fojasByAdm.get(admId).push({
                    id_visita: f.idvisita,
                    fecha_cirugia: f.fecha_cirugia ? formatDMY(toLocalDate(f.fecha_cirugia)) : '',
                    hora_comienzo: cleanStr(f.hora_comienzo),
                    hora_fin: cleanStr(f.hora_fin),
                    cirujano: cleanStr(f.cirujano),
                    ayudante1: cleanStr(f.ayudante1),
                    anestesista: cleanStr(f.anestesista),
                    instrumentador: cleanStr(f.instrumentador),
                    diag_preop: cleanStr(f.diag_preop),
                    diag_postop: cleanStr(f.diag_postop),
                    procedimiento: [cleanStr(f.proc1), cleanStr(f.proc2)].filter(Boolean).join(' + '),
                    hallazgos: cleanStr(f.hallazgos),
                    campos_faltantes: missing,
                    incompleta: missing.length > 0,
                });
            }
        }

        // 5. Cirugías realizadas/programadas en Quirófano (filtradas por DNI para 100% compatibilidad SQL Server)
        const cirugiasByDni = new Map();
        const dniArray = Array.from(dnisSet);
        for (const dniChunk of chunkArray(dniArray, 300)) {
            const dniListSql = dniChunk.map((d) => `'${d.replace(/'/g, "''")}'`).join(',');
            const qCx = `
                SELECT
                    LTRIM(RTRIM(CAST(DNI AS VARCHAR(50)))) AS dni,
                    [Nombre cirugía] AS nombre_cirugia,
                    Especialidad AS especialidad,
                    Tipo AS tipo,
                    Estado AS estado,
                    Cirujano AS cirujano,
                    [Fecha realización] AS fecha_realizacion,
                    [Fecha programada] AS fecha_programada
                FROM [SALUS].[dbo].[TABLEAU_Cirugias] WITH (NOLOCK)
                WHERE LTRIM(RTRIM(CAST(DNI AS VARCHAR(50)))) IN (${dniListSql})
                  AND ISNULL(Estado, '') NOT LIKE '%Cancel%'
                  AND ISNULL(Estado, '') NOT LIKE '%Anul%'
                  AND ISNULL(Estado, '') NOT LIKE '%Suspend%'
            `;
            const rCx = await pool.request().query(qCx);
            for (const c of (rCx.recordset || [])) {
                const dni = cleanStr(c.dni).replace(/\D/g, '');
                if (!dni) continue;
                const fCx = toLocalDate(c.fecha_realizacion) || toLocalDate(c.fecha_programada);
                if (!cirugiasByDni.has(dni)) cirugiasByDni.set(dni, []);
                cirugiasByDni.get(dni).push({
                    nombre: cleanStr(c.nombre_cirugia),
                    especialidad: cleanStr(c.especialidad),
                    tipo: cleanStr(c.tipo),
                    estado: cleanStr(c.estado),
                    cirujano: cleanStr(c.cirujano),
                    fecha: fCx,
                });
            }
        }

        // 6. Evaluar reglas de auditoría para cada admisión
        const now = new Date();
        const recordsToUpsert = [];

        for (const adm of admisiones) {
            const admId = Number(adm.id_admision);
            const dniClean = cleanStr(adm.dni).replace(/\D/g, '');
            const fechaIng = toLocalDate(adm.fecha_ingreso);
            const fechaAltaAdm = toLocalDate(adm.fecha_alta);
            const camasAbiertas = Number(adm.camas_abiertas || 0);
            const ultimaSalidaCama = toLocalDate(adm.ultima_salida_cama);

            // Si Fecha alta es NULL en SALUS pero el paciente ya liberó su cama en HP_AsignacionUbicaciones,
            // usamos la fecha de salida de cama como fin real de la internación (evita falsos gaps de 30+ días)
            const altaAdmSinCerrar = !fechaAltaAdm && camasAbiertas === 0 && Boolean(ultimaSalidaCama);
            const fechaAlta = fechaAltaAdm || (altaAdmSinCerrar ? ultimaSalidaCama : null);
            const esActivo = !fechaAlta;
            const fechaFin = fechaAlta || now;

            const diasEstadia = fechaIng
                ? Math.max(0, Math.floor((fechaFin.getTime() - fechaIng.getTime()) / 86400000))
                : 0;

            const vList = Array.from((visitasByAdm.get(admId) || new Map()).values());
            const fojas = fojasByAdm.get(admId) || [];

            // Cruzar cirugías del DNI dentro del rango de la internación (-1d a +1d)
            const matchedCirugias = (cirugiasByDni.get(dniClean) || []).filter((cx) => {
                if (!cx.fecha || !fechaIng) return false;
                const t = cx.fecha.getTime();
                return t >= fechaIng.getTime() - 86400000 && t <= fechaFin.getTime() + 86400000;
            });

            // Separar evoluciones médicas, alta médica y epicrisis
            const evoluciones = [];
            let altaMedica = null;
            let epicrisis = null;
            const numAdmUpper = cleanStr(adm.numero_admision).toUpperCase();
            const servUpper = cleanStr(adm.servicio).toUpperCase();
            const habUpper = cleanStr(adm.habitacion).toUpperCase();
            const esHdd = numAdmUpper.startsWith('H') || /HOSPITAL\s+DE\s+D[IÍ]A/i.test(servUpper);
            const esShockRoom = numAdmUpper.startsWith('SR') || /SHOCK\s*ROOM/i.test(servUpper);
            let esUci = !esHdd && !esShockRoom && (
                numAdmUpper.startsWith('UCI')
                || /\b(UCI|UTI|TERAPIA\s+INTENSIVA|CUIDADOS\s+INTENSIVOS)\b/i.test(servUpper)
                || /\b(UCI|UTI)\b/i.test(habUpper)
            );
            let esNeo = numAdmUpper.startsWith('N0') || /\b(NEO|NEONATOLOGIA|NEONATOLOGÍA|CUNA)\b/i.test(`${servUpper} ${habUpper}`);

            for (const v of vList) {
                const tv = v.tipo_visita.toUpperCase();
                const textoCompleto = v.textos.join(' | ').trim();

                if (tv.includes('ALTA MEDICA')) {
                    if (!altaMedica) {
                        altaMedica = {
                            fecha: formatDMY(v.fecha_visita),
                            profesional: v.profesional,
                            extracto: textoCompleto.slice(0, 350),
                        };
                    }
                    continue;
                }
                if (tv.includes('EPICRISIS')) {
                    if (!epicrisis) {
                        epicrisis = {
                            fecha: formatDMY(v.fecha_visita),
                            profesional: v.profesional,
                            extracto: textoCompleto.slice(0, 350),
                        };
                    }
                    continue;
                }
                if (tv.includes('EVOLUCION') || tv.includes('NOVEDADES MED GUARDIA') || (tv.includes('REGMED') && textoCompleto.length >= 15)) {
                    const isUciEv = tv.includes('(UCI)') || /\bUCI\b/.test(tv);
                    const isNeoEv = tv.includes('(NEO)') || /\bNEO\b/.test(tv);
                    if (isUciEv) esUci = true;
                    if (isNeoEv) esNeo = true;

                    const tsRef = v.fecha_creacion || v.fecha_visita;
                    let fechaEf = v.fecha_visita ? new Date(v.fecha_visita.getTime()) : null;
                    let isMadrugada = false;
                    let horaCarga = '';

                    if (tsRef && fechaEf) {
                        const h = tsRef.getHours();
                        const m = tsRef.getMinutes();
                        const s = tsRef.getSeconds();
                        const sinHora = h === 0 && m === 0 && s === 0;
                        if (h >= 0 && h < 6 && !sinHora) {
                            fechaEf.setDate(fechaEf.getDate() - 1);
                            isMadrugada = true;
                            horaCarga = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')} hs`;
                        }
                    }

                    evoluciones.push({
                        fechaStr: formatDMY(fechaEf || v.fecha_visita),
                        fechaObj: fechaEf || v.fecha_visita,
                        tipo: v.tipo_visita,
                        profesional: v.profesional,
                        texto: textoCompleto.slice(0, 500),
                        isUCI: isUciEv,
                        isNeo: isNeoEv,
                        isMadrugada,
                        horaCarga,
                        isDuplicated: false,
                        similarity: 0,
                    });
                }
            }

            // Ordenar evoluciones y detectar Copy-Paste SOLO cuando es 100% idéntico
            evoluciones.sort((a, b) => (a.fechaObj?.getTime() || 0) - (b.fechaObj?.getTime() || 0));
            const evByDay = new Map();
            let duplicadosCount = 0;

            for (let i = 0; i < evoluciones.length; i++) {
                const ev = evoluciones[i];
                if (i > 0 && ev.texto && evoluciones[i - 1].texto && ev.fechaStr !== evoluciones[i - 1].fechaStr) {
                    const currNorm = normalizeExactText(ev.texto);
                    const prevNorm = normalizeExactText(evoluciones[i - 1].texto);
                    if (currNorm.length >= 15 && currNorm === prevNorm) {
                        ev.isDuplicated = true;
                        ev.similarity = 100;
                        duplicadosCount++;
                    }
                }
                if (ev.fechaStr) {
                    // Si hay varias evoluciones en el mismo día, priorizar la no duplicada / más extensa
                    const prev = evByDay.get(ev.fechaStr);
                    if (!prev || (ev.texto.length > prev.texto.length && !ev.isDuplicated)) {
                        evByDay.set(ev.fechaStr, ev);
                    }
                }
            }

            // Construir Timeline día por día y detectar Gaps (eximiendo día de ingreso y día de alta)
            const fojaDates = new Set(fojas.map((f) => f.fecha_cirugia).filter(Boolean));
            const timeline = [];
            let gapsCount = 0;

            if (fechaIng) {
                const startDay = new Date(fechaIng.getFullYear(), fechaIng.getMonth(), fechaIng.getDate());
                const endDay = new Date(fechaFin.getFullYear(), fechaFin.getMonth(), fechaFin.getDate());
                const ingStr = formatDMY(startDay);
                const altaStr = fechaAlta ? formatDMY(endDay) : '';

                const curr = new Date(startDay.getTime());
                let guard = 0;
                while (curr <= endDay && guard < 180) {
                    guard++;
                    const dStr = formatDMY(curr);
                    const ev = evByDay.get(dStr);
                    const hasFoja = fojaDates.has(dStr);

                    let status = 'OK';
                    let detalle = '';
                    if (ev) {
                        const formLabel = ev.isUCI
                            ? 'Hoja de Evolución de UCI'
                            : ev.isNeo
                                ? 'Evolución Terapia NEO'
                                : 'Evolución médica diaria';
                        if (ev.isDuplicated) {
                            status = 'DUPLICADO';
                            detalle = `${formLabel} · Copy-paste (${ev.similarity}%)`;
                        } else if (ev.isMadrugada) {
                            status = 'OK';
                            detalle = `${formLabel} · Guardia Nocturna (${ev.horaCarga})`;
                        } else {
                            status = 'OK';
                            detalle = formLabel;
                        }
                    } else if (dStr === ingStr) {
                        status = 'EXENTO';
                        detalle = 'Día de ingreso';
                    } else if (altaStr && dStr === altaStr) {
                        status = 'EXENTO';
                        detalle = 'Día de alta';
                    } else if (esActivo && dStr === formatDMY(now)) {
                        status = 'EXENTO';
                        detalle = 'Día en curso';
                    } else {
                        status = 'GAP';
                        detalle = esUci
                            ? 'Falta Hoja de Evolución de UCI'
                            : esNeo
                                ? 'Falta Evolución NEO'
                                : 'Sin evolución médica';
                        gapsCount++;
                    }

                    timeline.push({
                        fecha: dStr,
                        status,
                        detalle,
                        profesional: ev?.profesional || '',
                        extracto: ev?.texto ? ev.texto.slice(0, 260) : '',
                        isUCI: Boolean(ev?.isUCI),
                        hasFoja,
                    });
                    curr.setDate(curr.getDate() + 1);
                }
            }

            // Regla Quirúrgica + Excepción Video Endoscopía
            const textoProcedimiento = [
                cleanStr(adm.proceso),
                cleanStr(adm.servicio),
                cleanStr(adm.especialidad),
                ...matchedCirugias.map((c) => `${c.nombre} ${c.especialidad}`),
            ].join(' ');

            const esVideoEndoscopia = isVideoEndoscopia(textoProcedimiento);
            const esQuirurgica = fojas.length > 0
                || matchedCirugias.length > 0
                || cleanStr(adm.servicio).toUpperCase().includes('QUIROFAN');

            // Si es Video Endoscopía (VEDA, VCC, Fibroendoscopía, etc.), NO requiere foja quirúrgica y está bien!
            const fojaFaltante = esQuirurgica && !esVideoEndoscopia && fojas.length === 0;
            const fojaIncompleta = !esVideoEndoscopia && fojas.some((f) => f.incompleta);

            // Alta Médica / Epicrisis (solo pacientes ya dados de alta con >= 1 día de estadía y que no sean solo endoscopía ambulatoria)
            const requiereAltaDoc = !esActivo && diasEstadia >= 1 && !esVideoEndoscopia;
            const altaMedicaFaltante = requiereAltaDoc && !altaMedica && !epicrisis;
            const epicrisisFaltante = requiereAltaDoc && diasEstadia >= 2 && !epicrisis;

            // Resumen de inconsistencias
            const resumen = [];
            if (gapsCount > 0) {
                resumen.push(
                    esUci
                        ? `${gapsCount} día${gapsCount > 1 ? 's' : ''} sin Hoja de Evolución de UCI`
                        : `${gapsCount} día${gapsCount > 1 ? 's' : ''} sin evolución`
                );
            }
            if (duplicadosCount > 0) resumen.push(`${duplicadosCount} copy-paste`);
            if (fojaFaltante) resumen.push('Falta Foja Quirúrgica');
            if (fojaIncompleta) resumen.push('Foja Quirúrgica incompleta');
            if (altaMedicaFaltante) resumen.push('Falta Alta Médica');
            else if (epicrisisFaltante) resumen.push('Falta Epicrisis');
            if (altaAdmSinCerrar) resumen.push('Alta adm. sin cerrar en SALUS');

            const totalInconsistencias = gapsCount + duplicadosCount + (fojaFaltante ? 1 : 0) + (fojaIncompleta ? 1 : 0) + (altaMedicaFaltante ? 1 : 0) + (altaAdmSinCerrar ? 1 : 0);
            let nivelRiesgo = 'OK';
            if (gapsCount > 0 || fojaFaltante || altaMedicaFaltante) nivelRiesgo = 'CRITICO';
            else if (duplicadosCount > 0 || fojaIncompleta || epicrisisFaltante || altaAdmSinCerrar) nivelRiesgo = 'MEDIO';

            recordsToUpsert.push({
                id_admision: admId,
                numero_admision: cleanStr(adm.numero_admision) || String(admId),
                nhc: cleanStr(adm.nhc) || null,
                dni: dniClean || null,
                paciente: cleanStr(adm.paciente) || 'Sin nombre',
                edad: adm.edad != null && !isNaN(Number(adm.edad)) ? Number(adm.edad) : null,
                obra_social: cleanStr(adm.obra_social) || 'Particular / Sin especificar',
                servicio: cleanStr(adm.servicio) || null,
                especialidad: cleanStr(adm.especialidad) || null,
                habitacion: cleanStr(adm.habitacion) || null,
                medico_cabecera: cleanStr(adm.medico_cabecera) || null,
                proceso: cleanStr(adm.proceso) || null,
                fecha_ingreso: fechaIng ? fechaIng.toISOString() : null,
                fecha_alta: fechaAlta ? fechaAlta.toISOString() : null,
                motivo_alta: cleanStr(adm.motivo_alta) || null,
                dias_estadia: diasEstadia,
                es_internado_activo: esActivo,
                es_uci: esUci,
                es_quirurgica: esQuirurgica,
                es_video_endoscopia: esVideoEndoscopia,
                evoluciones_count: evoluciones.length,
                gaps_count: gapsCount,
                duplicados_count: duplicadosCount,
                fojas_count: fojas.length,
                foja_faltante: fojaFaltante,
                foja_incompleta: fojaIncompleta,
                alta_medica_faltante: altaMedicaFaltante,
                epicrisis_faltante: epicrisisFaltante,
                total_inconsistencias: totalInconsistencias,
                nivel_riesgo: nivelRiesgo,
                inconsistencias_resumen: resumen,
                responsable_asignado: matchResponsable(adm.obra_social, adm.especialidad),
                detalle_json: {
                    timeline,
                    fojas,
                    cirugias: matchedCirugias.map((c) => ({
                        nombre: c.nombre,
                        especialidad: c.especialidad,
                        cirujano: c.cirujano,
                        fecha: formatDMY(c.fecha),
                        estado: c.estado,
                    })),
                    alta_medica: altaMedica,
                    epicrisis,
                },
                synced_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
            });
        }

        // 7. Upsert en lotes a Supabase (sin pisar estado_gestion ni observaciones_auditor)
        let upserted = 0;
        for (const batch of chunkArray(recordsToUpsert, 100)) {
            const { error } = await supabase
                .from('hc_salus_auditoria')
                .upsert(batch, { onConflict: 'id_admision' });
            if (error) {
                log(`Error upsert lote: ${error.message}`);
            } else {
                upserted += batch.length;
            }
        }

        const criticos = recordsToUpsert.filter((r) => r.nivel_riesgo === 'CRITICO').length;
        const activos = recordsToUpsert.filter((r) => r.es_internado_activo).length;
        log(`✅ Sincronización completa: ${upserted} admisiones (${activos} internados activos, ${criticos} con inconsistencias críticas).`);

        return { total: recordsToUpsert.length, upserted, activos, criticos };
    } finally {
        if (shouldClose && pool) {
            await pool.close().catch(() => {});
        }
    }
}

// Ejecución directa CLI: `node sync_auditoria_hc.mjs [daysBack]`
if (process.argv[1] && process.argv[1].endsWith('sync_auditoria_hc.mjs')) {
    const days = Number(process.argv[2] || 60);
    syncAuditoriaHC({ daysBack: days })
        .then((res) => {
            console.log('Resultado:', JSON.stringify(res));
            process.exit(0);
        })
        .catch((err) => {
            console.error('Error fatal sync_auditoria_hc:', err);
            process.exit(1);
        });
}
