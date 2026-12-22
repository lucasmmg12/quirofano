/**
 * Sincronizador Gobernanza de Datos: Traumatología y Cardiología (SALUS -> Supabase)
 * Pobla `gob_servicio_produccion_mensual` desde 2025-01 hasta el mes actual.
 *
 * Reglas consolidadas (Gobernanza 2026-12):
 * - CARDIOLOGÍA:
 *   · Doble condición: Agenda/Estudio cardiológico + Especialidad declarada del prestador = CARDIOLOGIA
 *     (con inclusión explícita completa de GERBEC, DANIELA CRISTINA; excluye ecografistas/cirujanos ajenos).
 *   · ECG estricto (/ELECTROCARDIO|\bECG\b/i) desglosado en:
 *     ECG (consultorio puro), ECG_CON_CONSULTA (descontado por doble carga mismo día con consulta, informado en aviso),
 *     ECG_GUARDIA, ECG_INTERNADO y ECG_CHEQUEO.
 *   · HEMODINAMIA desde VLISE_Visitas ([Grupo Agenda] LIKE '%HEMODIN%') con procedimientos y pacientes únicos,
 *     totalmente separada de Cirugía Cardiovascular (Quirófano).
 * - TRAUMATOLOGÍA:
 *   · Doble condición de especialidad declarada: ORTOPEDIA / TRAUMATOLOGIA + NEUROCIRUGIA (cirugías de columna).
 *   · Derivaciones diferenciadas explícitamente en dos dimensiones complementarias:
 *     1) SOLICITADAS EN HC (`RX_SOLICITADA`, `TAC_SOLICITADA`, `RMN_SOLICITADA`, `KINESIO_SOLICITADA`):
 *        extraídas de comentarios evolutivos e indicaciones (`PR InstRespVisitaPaciente`) con filtro estricto de
 *        intención de pedido médico (excluye fojas quirúrgicas y estudios previos traídos/informados).
 *     2) CAPTADAS EN SANATORIO (`RX_DERIVADA`, `TAC_DERIVADA`, `KINESIO_DERIVADA`):
 *        estudios efectivamente realizados (`Presente / Sobreturno`) en agendas del Sanatorio dentro de 0–45 días.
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
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toUpperCase();
}

function normalizeSede(centro, grupoAgenda) {
    const raw = `${centro || ''} ${grupoAgenda || ''}`.toUpperCase();
    if (raw.includes('GUARDIA')) return 'GUARDIA';
    if (raw.includes('INTERN') || raw.includes('UCI') || raw.includes('PISO')) return 'INTERNACION';
    if (raw.includes('HEMOD')) return 'HEMODINAMIA';
    if (raw.includes('SEDE 3') || raw.includes('SL SEDE 3') || raw.includes('SSL3')) return 'SAN LUIS SEDE 3';
    if (raw.includes('SUR') || raw.includes('SSLS')) return 'SAN LUIS SUR';
    if (raw.includes('NORTE') || raw.includes('SLN')) return 'SAN LUIS NORTE';
    if (raw.includes('SANTA FE') || raw.includes('SSFS')) return 'SANTA FE';
    return cleanName(centro) || 'GENERAL';
}

function classifyAsistencia(asist) {
    const a = cleanName(asist);
    if (!a) return 'sin_registrar';
    if (a.includes('AUSEN') || a.includes('CANCEL') || a.includes('ANULAD')) return 'ausente';
    if (a.includes('SOBRETURNO')) return 'sobreturno';
    if (a.includes('PRESENTE') || a.includes('URGENCI') || a.includes('ATENDID') || a.includes('REALIZAD')) return 'presente';
    return 'sin_registrar';
}

function isQxRoomAgenda(agenda) {
    const a = cleanName(agenda);
    return !a || a.startsWith('QX') || a.startsWith('QUIROFANO') || a.startsWith('SALA DE PARTO');
}

function isStrictEcg(tipoVisita) {
    const tv = cleanName(tipoVisita);
    if (!tv) return false;
    if (tv.includes('ELECTROCOAG') || tv.includes('ELECTROFISIOL') || tv.includes('ELECTROMIOG') || tv.includes('ELECTROENCEF')) {
        return false;
    }
    return tv.includes('ELECTROCARDIO') || /\bECG\b/.test(tv);
}

function isGenericEquipmentAgenda(agenda) {
    const ag = cleanName(agenda);
    if (!ag) return true;
    return [
        'ERGOMETRIA', 'HOLTER', 'MAPA', 'ECOCARDIO', 'ELECTRO', 'ELECTROCARDIOGRAMA',
        'GUARDIA', 'GUARDIA CARDIOLOGIA', 'HEMODINAMIA', 'CARDIOLOGIA', 'CHEQUEO'
    ].some(g => ag === g || ag.startsWith(`${g} `));
}

function classifyCardioBaseCategory(especialidad, tipoVisita, agenda, grupoAgenda) {
    const esp = cleanName(especialidad);
    const tv = cleanName(tipoVisita);
    const ag = cleanName(agenda);
    const grp = cleanName(grupoAgenda);

    // 1. Hemodinamia (Sala propia)
    if (grp.includes('HEMODIN') || ag.includes('HEMODIN') || esp.includes('HEMODIN')) {
        return 'HEMODINAMIA';
    }

    // 2. Interconsultas cardiológicas / UCI
    if (tv.includes('INTERCONSULTA') && (tv.includes('CARDIO') || esp.includes('CARDIO'))) {
        return 'INTERCONSULTA';
    }

    // 3. Electrocardiograma estricto
    if (isStrictEcg(tv)) {
        if (tv.includes('CHEQUEO') || tv.includes('(CHQ)') || grp.includes('CHEQUEO')) {
            return 'ECG_CHEQUEO';
        }
        if (grp.includes('GUARDIA') || ag.includes('GUARDIA') || tv.includes('GUARDIA')) {
            return 'ECG_GUARDIA';
        }
        if (grp.includes('INTERN') || grp.includes('UCI') || grp.includes('PISO') || tv.includes('INTERN') || tv.includes('UCI') || tv.includes('HABITAC')) {
            return 'ECG_INTERNADO';
        }
        return 'ECG';
    }

    // 4. Ergometría
    if (tv.includes('ERGOMET') || ag.includes('ERGOMET')) {
        return 'ERGOMETRIA';
    }

    // 5. Holter / MAPA
    if (tv.includes('HOLTER') || tv.includes('MAPA') || tv.includes('PRESUROM') || ag.includes('HOLTER') || ag.includes('MAPA') || ag.includes('PRESUROM')) {
        return 'HOLTER_MAPA';
    }

    // 6. Ecodoppler Cardiológico / Vascular (solo de prestadores habilitados)
    if (
        tv.includes('ECOCARD') || ag.includes('ECOCARD') ||
        (tv.includes('DOPPLER') && !tv.includes('OBSTET') && !tv.includes('TOCOGIN') && !tv.includes('TESTIC') && !tv.includes('VESICULAS') && !tv.includes('OTROS ORGANOS') && !tv.includes('OTRAS REGIONES'))
    ) {
        return 'ECODOPPLER_CARDIO';
    }

    // 7. Consulta Cardiológica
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

/**
 * Construye padrón automático de especialidad principal declarada por cada prestador en SALUS.
 * Evita mantenimiento manual cuando ingresan nuevos profesionales.
 */
async function loadProviderPrimarySpecialties(pool) {
    const res = await pool.request().query(`
        SELECT
            LTRIM(RTRIM(ISNULL(v.Responsable, ''))) AS responsable,
            LTRIM(RTRIM(ISNULL(v.Visita_Especialidad, ''))) AS especialidad,
            COUNT(*) AS cnt
        FROM [SALUS].[dbo].[VLISE_Visitas] v WITH (NOLOCK)
        WHERE v.[Fecha Visita] >= '2025-01-01'
          AND v.Responsable IS NOT NULL
          AND LTRIM(RTRIM(v.Responsable)) <> ''
          AND v.Visita_Especialidad IS NOT NULL
          AND LTRIM(RTRIM(v.Visita_Especialidad)) <> ''
        GROUP BY v.Responsable, v.Visita_Especialidad
    `);

    const byResp = new Map(); // respClean -> Map<espClean, count>
    for (const r of (res.recordset || [])) {
        const resp = cleanName(r.responsable);
        const esp = cleanName(r.especialidad);
        if (!resp || !esp) continue;
        if (!byResp.has(resp)) byResp.set(resp, new Map());
        const m = byResp.get(resp);
        m.set(esp, (m.get(esp) || 0) + Number(r.cnt || 0));
    }

    const primaryMap = new Map(); // respClean -> { primaryEsp, allEsps: Set }
    for (const [resp, espCounts] of byResp.entries()) {
        let bestEsp = '';
        let bestCnt = -1;
        const allEsps = new Set();
        for (const [esp, cnt] of espCounts.entries()) {
            allEsps.add(esp);
            if (cnt > bestCnt) {
                bestCnt = cnt;
                bestEsp = esp;
            }
        }
        primaryMap.set(resp, { primaryEsp: bestEsp, allEsps });
    }
    return primaryMap;
}

function isProviderCardiologia(respClean, agendaClean, rowEspClean, providerSpecMap) {
    // Inclusión explícita solicitada por dirección médica: GERBEC, DANIELA CRISTINA se incluye completamente
    if (respClean.includes('GERBEC') || agendaClean.includes('GERBEC')) return true;

    // Si es una agenda de equipo genérico (ECG, Holter, Ergometría, Guardia Cardio) sin médico individual
    if (!respClean || isGenericEquipmentAgenda(respClean)) {
        return rowEspClean.includes('CARDIO') || rowEspClean.includes('HEMODIN');
    }

    const info = providerSpecMap.get(respClean);
    if (!info) {
        return rowEspClean.includes('CARDIO') || rowEspClean.includes('HEMODIN');
    }
    const pEsp = info.primaryEsp;
    // Excluir explícitamente ecografistas generales y otras especialidades ajenas
    if (pEsp.includes('ECOGRAF') || pEsp.includes('CIRUGIA') || pEsp.includes('NEUROCIRUG') || pEsp.includes('TRAUMA') || pEsp.includes('ORTOPED') || pEsp.includes('GINEC') || pEsp.includes('UROLOG') || pEsp.includes('PEDIATR')) {
        return false;
    }
    return pEsp.includes('CARDIO') || pEsp.includes('HEMODIN');
}

function isProviderTraumatologia(respClean, rowEspClean, providerSpecMap) {
    if (!respClean) {
        return rowEspClean.includes('TRAUMA') || rowEspClean.includes('ORTOPED');
    }
    const info = providerSpecMap.get(respClean);
    if (!info) {
        return rowEspClean.includes('TRAUMA') || rowEspClean.includes('ORTOPED');
    }
    const pEsp = info.primaryEsp;
    if (pEsp.includes('NEUROCIRUG')) return false;
    return pEsp.includes('TRAUMA') || pEsp.includes('ORTOPED');
}

// ─── Clasificadores estrictos de ESTUDIOS SOLICITADOS EN HC (Traumatología / Neurocirugía) ───
const RE_HC_PRE_PEDIDO = /\b(solicito|solicita|solicitamos|solicitar|se\s+solicita|se\s+solic\.?|se\s+sta\.?|s\s*to|sto|solicitud\s+de|pido|pide|se\s+pide|se\s+le\s+pide|se\s+le\s+solicita|pedir|pedido\s+de|indico|indioc|indica|indicamos|indicar|se\s+indica|indicacion\s+de|continua\s+con|continuar\s+con|mas\s+sesiones|orden\s+de|ordeno|se\s+da\s+orden|se\s+entrega\s+orden|hacer|hacerse|debe\s+hacer\w*|a\s+hacer\w*|para\s+hacer\w*|haga|realizar|realizarse|a\s+realizar\w*|para\s+realizar\w*|debe\s+realizar\w*|requiere|necesita|sugiero|programar|pendiente\s+de?|derivo\s+(?:a|para)|derivacion\s+(?:a|para)|plan\s*:)\b/i;
const RE_HC_POST_PEDIDO = /^\s*(?:de\s+[a-z\s]{2,30})?\b(a\s+realizar|para\s+realizar|por\s+realizar|pendiente(?!\s+(?:de\s+)?informe)|control\b|urgente\b|frente\s+y\s+perfil|\bf\s*y\s*p\b|ambas\b|bilateral\b)/i;
const RE_HC_PRE_EXCL_IMG = /\b(trae|trajo|aporta|concurre\s+con|viene\s+con|presenta|tiene|posee|previa|anterior|informa|informe\s+de|resultado\w*\s+de|se\s+valora|valoro|evaluo|evalua|se\s+revisa|reviso|visualizo|visaulizo|veo|observo|se\s+observa|se\s+realizo|realizada|realizado|efectuada|hecha|segun)\b/i;
const RE_HC_POST_EXCL_IMG = /^\s*(?:de\s+[a-z]+\s*)?(?:\b(?:sloa|s\/loa|consol\w*\s+ok|consolid\w*|sin\s+lesion\w*|sin\s+signos|sin\s+particularid\w*|sin\s+hallazgos|sin\s+alterac\w*|no\s+evidenc\w*|no\s+muestra|no\s+se\s+observ\w*|normal\w*|muestra|evidencia|informa|informe|confirma|compatible|previa|anterior|realizada|hecha|del\s+\d{1,2}\/\d{1,2}|con\s+implante|con\s+perdida|discopatia|extrusion|protrusion|retrolistesis|anterolistesis|listesis|escoliosis|pinzamiento|artrosis|fractura|fisura|luxacion|mala\s+calidad)\b|:\s*[a-z])/i;

const RE_HC_RX = /\b(radiograf\w*|rx|espinograma|pangonograma|escanograma)\b/gi;
const RE_HC_TAC = /(?:angio|uro)?tomograf\w*|\b(?:angio\s*tac|uro\s*tac|tac|tcar|angio\s*tc|uro\s*tc)\b|\btc\b(?=\s+(?:de|del|cervical|lumbar|dorsal|lumbosacr\w*|columna|cerebr\w*|crane\w*|torax|abdom\w*|pelv\w*|macizo|rodilla|hombro|cadera|tobillo|muneca|codo|mano|pie|calcaneo|tibia|femur|humero|clavicula|con\s+contraste|sin\s+contraste|simple|3d))/gi;
const RE_HC_RMN = /resonanc\w*|resonador\w*|\b(rmn|rmg|rnm|rmi)\b|\brm\b(?=\s+(?:de|del|cervical|lumbar|dorsal|lumbosacr\w*|columna|cerebr\w*|crane\w*|rodilla|hombro|cadera|tobillo|muneca|codo|mano|pie|pelv\w*|con\s+contraste|sin\s+contraste))/gi;
const RE_HC_KINE = /\b(kinesiolog\w*|kinesio|fkt|fisioterap\w*|rehabilitacion)\b/gi;

function normHcText(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
}

function isHcImageRequested(rawTxt, regex, isIndicacionesField) {
    const t = normHcText(rawTxt);
    if (!t) return false;
    regex.lastIndex = 0;
    let m;
    while ((m = regex.exec(t)) !== null) {
        const idx = m.index;
        const endIdx = idx + m[0].length;
        const before = (t.slice(Math.max(0, idx - 110), idx).split(/[.;\n]/).pop() || '');
        const after = (t.slice(endIdx, Math.min(t.length, endIdx + 65)).split(/[.;,\n]/)[0] || '');

        if (RE_HC_POST_EXCL_IMG.test(after)) continue;

        const hasPreExcl = RE_HC_PRE_EXCL_IMG.test(before);
        const hasPrePed = RE_HC_PRE_PEDIDO.test(before);
        if (hasPreExcl) {
            if (hasPrePed) {
                const pMatches = before.match(new RegExp(RE_HC_PRE_PEDIDO.source, 'gi')) || [];
                const eMatches = before.match(new RegExp(RE_HC_PRE_EXCL_IMG.source, 'gi')) || [];
                const lastP = before.toLowerCase().lastIndexOf(pMatches[pMatches.length - 1].toLowerCase());
                const lastE = before.toLowerCase().lastIndexOf(eMatches[eMatches.length - 1].toLowerCase());
                if (lastP > lastE) return true;
            }
            continue;
        }

        if (hasPrePed || RE_HC_POST_PEDIDO.test(after)) return true;
        if (isIndicacionesField && before.trim().length <= 18 && !/\b(control|sin|con\s+dolor)\b/i.test(before)) return true;
    }
    return false;
}

function isHcKineRequested(rawTxt, isIndicacionesField) {
    const t = normHcText(rawTxt);
    if (!t) return false;
    if (/\b(indico|indioc|continua\w*\s+con|solicito|se\s+solicita|se\s+sta\.?|sto|mas\s+sesiones)\b[^.;\n]{0,45}\b(fkt|kinesi\w*|fisioter\w*|rehabilitacion|sesiones)\b/i.test(t)) {
        return true;
    }
    RE_HC_KINE.lastIndex = 0;
    let m;
    while ((m = RE_HC_KINE.exec(t)) !== null) {
        const idx = m.index;
        const endIdx = idx + m[0].length;
        const before = (t.slice(Math.max(0, idx - 80), idx).split(/[.;\n]/).pop() || '');
        const after = (t.slice(endIdx, Math.min(t.length, endIdx + 50)).split(/[.;,\n]/)[0] || '');

        if (/\b(realizo|hizo|hace|viene\s+de|termino|finalizo|completo|mejoro\s+con|mejoria\s+con|sin\s+mejoria\s+con|buena\s+respuesta\s+a)\s*$/i.test(before.trim())) continue;
        if (/^\s*\b(previa|anterior|realizada|mejora\w*|sin\s+mejoria|con\s+mejoria|parcial\w*)\b/i.test(after)) continue;

        if (RE_HC_PRE_PEDIDO.test(before)) return true;
        if (/^\s*\b(para\s+\w+|x\s*\d+|\d+\s*sesiones|elongacion|fortalecimiento|motora|respiratoria)\b/i.test(after)) return true;
        if (/\b(\d+\s*sesiones\s*(?:de)?)\s*$/i.test(before.trim())) return true;
        if (isIndicacionesField || idx >= t.length - 35 || /[,+]\s*$/.test(before)) return true;
    }
    return false;
}

export async function syncTraumaCardio({ startYear = 2025, startMonth = 1 } = {}) {
    console.log(`[Sync Trauma/Cardio] Conectando a SALUS (${startYear}-${String(startMonth).padStart(2, '0')} -> hoy)...`);
    const pool = await sql.connect(SQL_CONFIG);
    const aggMap = new Map();
    const traumaVisitsByPatient = new Map();
    const traumaVisitMetaById = new Map(); // idVisita -> { ym, prestador, sede, idPac }
    const months = buildMonthRanges(startYear, startMonth);

    try {
        console.log('[Sync Trauma/Cardio] Construyendo padrón automático de especialidades declaradas en SALUS...');
        const providerSpecMap = await loadProviderPrimarySpecialties(pool);
        console.log(`[Sync Trauma/Cardio] Padrón cargado: ${providerSpecMap.size} profesionales indexados.`);

        // PASO 1: Recorrer meses para Consultas/Prácticas de TRAUMATOLOGIA (+NEUROCIRUGIA) y CARDIOLOGIA (+HEMODINAMIA)
        const detalleByVisita = new Map();
        const detalleCutoffDate = '2025-11-01';
        for (const { ym, desde, hasta } of months) {
            const q = `
                SELECT
                    v.idVisita AS id_visita,
                    v.idPaciente,
                    v.[Fecha Visita] AS fecha_visita,
                    LTRIM(RTRIM(ISNULL(v.[Hora Inicio Visita Formato Texto], ''))) AS hora_inicio,
                    LTRIM(RTRIM(ISNULL(v.[Hora Fin Visita Formato Texto], ''))) AS hora_fin,
                    v.IdHospitalizacion AS id_hospitalizacion,
                    v.idIngreso AS id_ingreso,
                    LTRIM(RTRIM(ISNULL(v.NHC, ''))) AS nhc,
                    LTRIM(RTRIM(ISNULL(v.NIF, ''))) AS dni,
                    LTRIM(RTRIM(ISNULL(v.Paciente, ''))) AS paciente,
                    v.Edad AS edad,
                    LTRIM(RTRIM(ISNULL(v.Sexo, ''))) AS sexo,
                    LTRIM(RTRIM(ISNULL(v.Cliente, ''))) AS obra_social,
                    LTRIM(RTRIM(ISNULL(v.Numero_Asegurado, ''))) AS numero_asegurado,
                    LTRIM(RTRIM(ISNULL(v.Visita_Especialidad, ''))) AS especialidad,
                    LTRIM(RTRIM(ISNULL(v.[Tipo Visita], ''))) AS tipo_visita,
                    LTRIM(RTRIM(ISNULL(v.Agenda, ''))) AS agenda,
                    LTRIM(RTRIM(ISNULL(v.Responsable, ''))) AS responsable,
                    LTRIM(RTRIM(ISNULL(v.Centro, ''))) AS centro,
                    LTRIM(RTRIM(ISNULL(v.[Grupo Agenda], ''))) AS grupo_agenda,
                    LTRIM(RTRIM(ISNULL(v.Asistencia, ''))) AS asistencia,
                    LTRIM(RTRIM(ISNULL(CAST(v.Comentarios AS NVARCHAR(MAX)), ''))) AS comentarios
                FROM [SALUS].[dbo].[VLISE_Visitas] v WITH (NOLOCK)
                WHERE v.[Fecha Visita] >= '${desde}' AND v.[Fecha Visita] < '${hasta}'
                  AND (
                    v.Visita_Especialidad LIKE '%TRAUMA%'
                    OR v.Visita_Especialidad LIKE '%ORTOPED%'
                    OR v.Visita_Especialidad LIKE '%CARDIO%'
                    OR v.Visita_Especialidad LIKE '%HEMODIN%'
                    OR v.[Grupo Agenda] LIKE '%HEMODIN%'
                    OR v.Agenda LIKE '%HEMODIN%'
                    OR v.Responsable LIKE '%GERBEC%'
                    OR v.[Tipo Visita] LIKE '%ELECTROCARDIO%'
                    OR v.[Tipo Visita] LIKE '%ECG%'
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
            let ecgDescontadosMes = 0;

            // Sub-paso 1A: Detectar pares (idPaciente|YYYY-MM-DD) que tuvieron Consulta Cardiológica atendida ese día
            // para descontar ECGs realizados en el mismo acto (doble carga OS: Provincia, OSDE, etc.)
            const cardioConsultaDaySet = new Set();
            for (const r of rows) {
                const esp = cleanName(r.especialidad);
                const tv = cleanName(r.tipo_visita);
                const ag = cleanName(r.agenda);
                const resp = cleanName(r.responsable);
                const asist = classifyAsistencia(r.asistencia);
                if (asist !== 'presente' && asist !== 'sobreturno') continue;
                if (!r.idPaciente || !r.fecha_visita) continue;
                if (!esp.includes('CARDIO') || isStrictEcg(tv)) continue;
                if (!isProviderCardiologia(resp, ag, esp, providerSpecMap)) continue;
                if (isQxRoomAgenda(ag)) continue;
                const catCheck = classifyCardioBaseCategory(esp, tv, ag, r.grupo_agenda);
                if (catCheck === 'CONSULTA') {
                    const dayStr = new Date(r.fecha_visita).toISOString().slice(0, 10);
                    cardioConsultaDaySet.add(`${Number(r.idPaciente)}|${dayStr}`);
                }
            }

            // Sub-paso 1B: Clasificar y agregar filas
            for (const r of rows) {
                const esp = cleanName(r.especialidad);
                const ag = cleanName(r.agenda);
                const resp = cleanName(r.responsable);
                const grp = cleanName(r.grupo_agenda);
                const sede = normalizeSede(r.centro, r.grupo_agenda);
                const asist = classifyAsistencia(r.asistencia);
                const idPac = r.idPaciente ? Number(r.idPaciente) : null;
                const dayStr = r.fecha_visita ? new Date(r.fecha_visita).toISOString().slice(0, 10) : '';

                // A. TRAUMATOLOGIA Y ORTOPEDIA (estricto: especialidad primaria declarada = ORTOPEDIA / TRAUMATOLOGIA)
                if (esp.includes('TRAUMA') || esp.includes('ORTOPED')) {
                    if (isQxRoomAgenda(ag)) continue;
                    if (!isProviderTraumatologia(resp, esp, providerSpecMap)) continue;
                    const prestador = resp || ag || 'SIN PRESTADOR';
                    addAgg(aggMap, {
                        servicio: 'TRAUMATOLOGIA',
                        anio_mes: ym,
                        prestador,
                        sede,
                        categoria: 'CONSULTA',
                    }, asist, idPac);
                    if (r.id_visita && dayStr >= detalleCutoffDate && (asist === 'presente' || asist === 'sobreturno')) {
                        detalleByVisita.set(Number(r.id_visita), {
                            id_visita: Number(r.id_visita),
                            servicio: 'TRAUMATOLOGIA',
                            categoria: 'CONSULTA',
                            anio_mes: ym,
                            fecha: dayStr,
                            hora_inicio: r.hora_inicio || null,
                            hora_fin: r.hora_fin || null,
                            id_hospitalizacion: r.id_hospitalizacion ? Number(r.id_hospitalizacion) : null,
                            id_ingreso: r.id_ingreso ? Number(r.id_ingreso) : null,
                            nhc: (r.nhc || '').trim() || null,
                            dni: (r.dni || '').trim() || null,
                            paciente: (r.paciente || '').trim() || null,
                            edad: Number.isFinite(Number(r.edad)) ? Number(r.edad) : null,
                            sexo: (r.sexo || '').trim() || null,
                            obra_social: (r.obra_social || '').trim() || null,
                            numero_asegurado: (r.numero_asegurado || '').trim() || null,
                            prestador,
                            procedimiento: (r.tipo_visita || '').trim() || null,
                            agenda: (r.agenda || '').trim() || null,
                            grupo_agenda: (r.grupo_agenda || '').trim() || null,
                            sede,
                            asistencia: (r.asistencia || '').trim() || null,
                            comentarios: (r.comentarios || '').replace(/\r\n/g, ' | ').trim().slice(0, 600) || null,
                        });
                    }
                    tCount++;

                    if ((asist === 'presente' || asist === 'sobreturno') && r.id_visita) {
                        traumaVisitMetaById.set(Number(r.id_visita), {
                            ym,
                            prestador,
                            sede,
                            idPac,
                        });
                    }
                    if (idPac && (asist === 'presente' || asist === 'sobreturno') && r.fecha_visita) {
                        const dMs = new Date(r.fecha_visita).getTime();
                        if (Number.isFinite(dMs)) {
                            if (!traumaVisitsByPatient.has(idPac)) traumaVisitsByPatient.set(idPac, []);
                            traumaVisitsByPatient.get(idPac).push({ dateMs: dMs, prestador, sede, ym });
                        }
                    }
                    continue;
                }

                // B. CARDIOLOGIA + HEMODINAMIA
                let catCardio = classifyCardioBaseCategory(esp, r.tipo_visita, ag, grp);
                if (!catCardio) continue;

                // Hemodinamia desde Grupo Agenda HEMODINAMIA (todos los procedimientos realizados en sala)
                if (catCardio === 'HEMODINAMIA') {
                    // Excluir filas fantasma sin agenda/sin asistencia que no son de sala Hemodinamia
                    if (!grp.includes('HEMODIN') && !ag.includes('HEMODIN')) continue;
                    const prestHemo = resp || 'EQUIPO HEMODINAMIA';
                    addAgg(aggMap, {
                        servicio: 'CARDIOLOGIA',
                        anio_mes: ym,
                        prestador: prestHemo,
                        sede: 'HEMODINAMIA',
                        categoria: 'HEMODINAMIA',
                    }, asist, idPac);
                    cCount++;
                    continue;
                }

                // Doble condición para Cardiología: prestador debe tener especialidad CARDIOLOGIA (o ser GERBEC)
                if (!isProviderCardiologia(resp, ag, esp, providerSpecMap)) continue;
                if (isQxRoomAgenda(ag) && catCardio === 'CONSULTA') continue;

                // Descontar ECG ambulatorio si el paciente tuvo Consulta Cardiológica el mismo día (se guarda en ECG_CON_CONSULTA para aviso)
                if (catCardio === 'ECG' && idPac && dayStr && (asist === 'presente' || asist === 'sobreturno')) {
                    if (cardioConsultaDaySet.has(`${idPac}|${dayStr}`)) {
                        catCardio = 'ECG_CON_CONSULTA';
                        ecgDescontadosMes++;
                    }
                }

                const prestadorCardio = (isGenericEquipmentAgenda(ag) && resp) ? resp : (resp || ag || 'EQUIPO CARDIOLOGIA');

                addAgg(aggMap, {
                    servicio: 'CARDIOLOGIA',
                    anio_mes: ym,
                    prestador: prestadorCardio,
                    sede,
                    categoria: catCardio,
                }, asist, idPac);
                if (r.id_visita && dayStr >= detalleCutoffDate && (asist === 'presente' || asist === 'sobreturno')) {
                    detalleByVisita.set(Number(r.id_visita), {
                        id_visita: Number(r.id_visita),
                        servicio: 'CARDIOLOGIA',
                        categoria: catCardio,
                        anio_mes: ym,
                        fecha: dayStr,
                        hora_inicio: r.hora_inicio || null,
                        hora_fin: r.hora_fin || null,
                        id_hospitalizacion: r.id_hospitalizacion ? Number(r.id_hospitalizacion) : null,
                        id_ingreso: r.id_ingreso ? Number(r.id_ingreso) : null,
                        nhc: (r.nhc || '').trim() || null,
                        dni: (r.dni || '').trim() || null,
                        paciente: (r.paciente || '').trim() || null,
                        edad: Number.isFinite(Number(r.edad)) ? Number(r.edad) : null,
                        sexo: (r.sexo || '').trim() || null,
                        obra_social: (r.obra_social || '').trim() || null,
                        numero_asegurado: (r.numero_asegurado || '').trim() || null,
                        prestador: prestadorCardio,
                        procedimiento: (r.tipo_visita || '').trim() || null,
                        agenda: (r.agenda || '').trim() || null,
                        grupo_agenda: (r.grupo_agenda || '').trim() || null,
                        sede,
                        asistencia: (r.asistencia || '').trim() || null,
                        comentarios: (r.comentarios || '').replace(/\r\n/g, ' | ').trim().slice(0, 600) || null,
                    });
                }
                cCount++;
            }
            console.log(`  [${ym}] Trauma(+Neuro): ${tCount} | Cardio(+Hemo): ${cCount} | ECG mismo día descontados: ${ecgDescontadosMes}`);
        }

        // Ordenar visitas de traumatología por fecha para cruce de derivaciones captadas reales
        for (const arr of traumaVisitsByPatient.values()) {
            arr.sort((a, b) => a.dateMs - b.dateMs);
        }

        // PASO 2: Derivaciones CAPTADAS REALES de Traumatología (estudios efectivamente realizados Presente/Sobreturno en SALUS, 0-45 días)
        console.log(`[Sync Trauma/Cardio] Calculando derivaciones CAPTADAS REALES (RX / TAC / Kinesio en SALUS) para ${traumaVisitsByPatient.size} pacientes...`);
        const WINDOW_MS = 45 * 24 * 60 * 60 * 1000;
        const dedupDeriv = new Set();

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

        // PASO 2B: Estudios SOLICITADOS en HC Evolutiva (PR InstRespVisitaPaciente) por consulta asistida de Traumatología/Neuro
        const allTraumaVisitIds = Array.from(traumaVisitMetaById.keys());
        if (allTraumaVisitIds.length > 0) {
            console.log(`[Sync Trauma/Cardio] Escaneando pedidos en HC evolutiva (Solicitadas: RX / TAC / RMN / Kinesio) en ${allTraumaVisitIds.length} consultas...`);
            const visitReqFlags = new Map(); // idVisita -> Set<'RX_SOLICITADA' | 'TAC_SOLICITADA' | 'RMN_SOLICITADA' | 'KINESIO_SOLICITADA'>
            const ID_CHUNK = 1200;
            for (let i = 0; i < allTraumaVisitIds.length; i += ID_CHUNK) {
                const sliceIds = allTraumaVisitIds.slice(i, i + ID_CHUNK);
                const qHc = `
                    SELECT ir.idVisita, ir.idPreguntaPr, ir.valorM
                    FROM [SALUS].[dbo].[PR InstRespVisitaPaciente] ir WITH (NOLOCK)
                    WHERE ir.idVisita IN (${sliceIds.join(',')})
                      AND ir.activo = 1
                      AND ir.idPreguntaPr NOT IN (5699, 8156, 8251)
                      AND ir.valorM IS NOT NULL
                      AND DATALENGTH(ir.valorM) > 2
                `;
                const rHc = await pool.request().query(qHc);
                for (const row of (rHc.recordset || [])) {
                    const vid = Number(row.idVisita);
                    if (!traumaVisitMetaById.has(vid)) continue;
                    const isInd = Number(row.idPreguntaPr) === 6143;
                    const txt = String(row.valorM || '');
                    let flags = visitReqFlags.get(vid);
                    if (!flags) {
                        flags = new Set();
                        visitReqFlags.set(vid, flags);
                    }
                    if (!flags.has('RX_SOLICITADA') && isHcImageRequested(txt, RE_HC_RX, isInd)) flags.add('RX_SOLICITADA');
                    if (!flags.has('TAC_SOLICITADA') && isHcImageRequested(txt, RE_HC_TAC, isInd)) flags.add('TAC_SOLICITADA');
                    if (!flags.has('RMN_SOLICITADA') && isHcImageRequested(txt, RE_HC_RMN, isInd)) flags.add('RMN_SOLICITADA');
                    if (!flags.has('KINESIO_SOLICITADA') && isHcKineRequested(txt, isInd)) flags.add('KINESIO_SOLICITADA');
                }
            }

            const totalsSolic = { RX_SOLICITADA: 0, TAC_SOLICITADA: 0, RMN_SOLICITADA: 0, KINESIO_SOLICITADA: 0 };
            for (const [vid, flags] of visitReqFlags.entries()) {
                if (flags.size === 0) continue;
                const meta = traumaVisitMetaById.get(vid);
                for (const catSolic of flags) {
                    totalsSolic[catSolic] = (totalsSolic[catSolic] || 0) + 1;
                    addAgg(aggMap, {
                        servicio: 'TRAUMATOLOGIA',
                        anio_mes: meta.ym,
                        prestador: meta.prestador,
                        sede: meta.sede,
                        categoria: catSolic,
                    }, 'presente', meta.idPac);
                }
            }
            console.log(`[Sync Trauma/Cardio] ✅ Solicitadas en HC detectadas:`, totalsSolic);
        }
        // PASO 3A: Subir detalle nominal ambulatorio/prácticas (Cardiología + Traumatología desde 2025-11-01)
        const detAmbRows = Array.from(detalleByVisita.values());
        if (detAmbRows.length > 0) {
            // Limpiar detalle previo de TRAUMATOLOGIA (>= 2025-11-01) para purgar prestadores excluidos (ej. neurocirujanos)
            const { error: delDetErr } = await supabase
                .from('gob_servicio_procedimientos_detalle')
                .delete()
                .eq('servicio', 'TRAUMATOLOGIA')
                .gte('fecha', detalleCutoffDate);
            if (delDetErr) {
                console.warn(`[Sync Trauma/Cardio] Advertencia limpiando detalle previo TRAUMATOLOGIA: ${delDetErr.message}`);
            }
            const nowDetIso = new Date().toISOString();
            const withTs = detAmbRows.map(d => ({ ...d, updated_at: nowDetIso }));
            console.log(`[Sync Trauma/Cardio] Subiendo ${withTs.length} atenciones nominales a gob_servicio_procedimientos_detalle...`);
            const DET_BATCH = 400;
            for (let i = 0; i < withTs.length; i += DET_BATCH) {
                const chunk = withTs.slice(i, i + DET_BATCH);
                const { error: detErr } = await supabase
                    .from('gob_servicio_procedimientos_detalle')
                    .upsert(chunk, { onConflict: 'id_visita' });
                if (detErr) throw new Error(`Error upsert detalle ambulatorio lote ${i}: ${detErr.message}`);
            }
            console.log(`[Sync Trauma/Cardio] ✅ ${withTs.length} atenciones nominales actualizadas.`);
        }

        // PASO 3B: Sincronizar detalle nominal de Hemodinamia (con Admisión + Cirugía, sobrescribe enriqueciendo)
        await syncHemodinamiaDetalleWithPool(pool, `${startYear}-${String(startMonth).padStart(2, '0')}-01`);
    } finally {
        await pool.close();
    }

    // Limpiar filas previas del rango sincronizado para eliminar prestadores ajenos (ecografistas/cirujanos)
    const firstYm = months[0]?.ym || '2025-01';
    console.log(`[Sync Trauma/Cardio] Limpiando registros previos (>= ${firstYm}) en Supabase antes de subir datos depurados...`);
    const { error: delErr } = await supabase
        .from('gob_servicio_produccion_mensual')
        .delete()
        .in('servicio', ['TRAUMATOLOGIA', 'CARDIOLOGIA'])
        .gte('anio_mes', firstYm);
    if (delErr) {
        throw new Error(`Error limpiando registros previos: ${delErr.message}`);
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

    console.log(`[Sync Trauma/Cardio] Subiendo ${upsertRows.length} filas depuradas a Supabase...`);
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

export async function syncHemodinamiaDetalleWithPool(pool, startDateStr = '2025-01-01') {
    console.log(`[Sync Hemodinamia Detalle] Extrayendo procedimientos nominales desde ${startDateStr} (VLISE_Visitas + Admisiones + Cirugías)...`);
    const q = `
        SELECT
            v.idVisita AS id_visita,
            v.[Fecha Visita] AS fecha_visita,
            LTRIM(RTRIM(ISNULL(v.[Hora Inicio Visita Formato Texto], ''))) AS hora_inicio,
            LTRIM(RTRIM(ISNULL(v.[Hora Fin Visita Formato Texto], ''))) AS hora_fin,
            v.IdHospitalizacion AS id_hospitalizacion,
            v.idIngreso AS id_ingreso,
            LTRIM(RTRIM(ISNULL(v.NHC, ''))) AS nhc,
            LTRIM(RTRIM(ISNULL(v.NIF, ''))) AS dni,
            LTRIM(RTRIM(ISNULL(v.Paciente, ''))) AS paciente,
            v.Edad AS edad,
            LTRIM(RTRIM(ISNULL(v.Sexo, ''))) AS sexo,
            LTRIM(RTRIM(ISNULL(v.Cliente, ''))) AS obra_social,
            LTRIM(RTRIM(ISNULL(v.Numero_Asegurado, ''))) AS numero_asegurado,
            LTRIM(RTRIM(ISNULL(v.Responsable, ''))) AS prestador,
            LTRIM(RTRIM(ISNULL(v.[Tipo Visita], ''))) AS procedimiento,
            LTRIM(RTRIM(ISNULL(v.Agenda, ''))) AS agenda,
            LTRIM(RTRIM(ISNULL(v.[Grupo Agenda], ''))) AS grupo_agenda,
            LTRIM(RTRIM(ISNULL(v.Centro, ''))) AS sede,
            LTRIM(RTRIM(ISNULL(v.Asistencia, ''))) AS asistencia,
            LTRIM(RTRIM(ISNULL(CAST(v.Comentarios AS NVARCHAR(MAX)), ''))) AS comentarios,
            LTRIM(RTRIM(ISNULL(a.[Número admisión], ''))) AS numero_admision,
            LTRIM(RTRIM(ISNULL(a.[Tipo ingreso], ''))) AS tipo_ingreso,
            a.[Fecha ingreso] AS fecha_ingreso,
            a.[Fecha alta] AS fecha_alta,
            a.Dias AS dias_internacion,
            LTRIM(RTRIM(ISNULL(a.Habitación, ''))) AS habitacion,
            LTRIM(RTRIM(ISNULL(a.Servicio, ''))) AS servicio_admision,
            LTRIM(RTRIM(ISNULL(a.[Núm. Autorización], ''))) AS num_autorizacion,
            LTRIM(RTRIM(ISNULL(a.Estado, ''))) AS estado_admision,
            LTRIM(RTRIM(ISNULL(c.Cirujano, ''))) AS cirujano,
            LTRIM(RTRIM(ISNULL(c.Ayudante1, ''))) AS ayudante1,
            LTRIM(RTRIM(ISNULL(c.Anestesista, ''))) AS anestesista,
            LTRIM(RTRIM(ISNULL(c.Instrumentadora, ''))) AS instrumentadora,
            LTRIM(RTRIM(ISNULL(c.Tecnicos, ''))) AS tecnicos,
            c.[Duracion Minutos Cirugia] AS duracion_min,
            LTRIM(RTRIM(ISNULL(c.Estado, ''))) AS estado_cirugia
        FROM [SALUS].[dbo].[VLISE_Visitas] v WITH (NOLOCK)
        LEFT JOIN [SALUS].[dbo].[TABLEAU_Admisiones] a WITH (NOLOCK)
            ON a.idAdmision = v.IdHospitalizacion
        LEFT JOIN [SALUS].[dbo].[TABLEAU_Cirugias] c WITH (NOLOCK)
            ON c.idvisita = v.idVisita
        WHERE v.[Fecha Visita] >= '${startDateStr}'
          AND (v.[Grupo Agenda] LIKE '%HEMODIN%' OR v.Agenda LIKE '%HEMODIN%')
    `;
    const res = await pool.request().query(q);
    const rawRows = res.recordset || [];
    const byId = new Map();
    const nowIso = new Date().toISOString();

    for (const r of rawRows) {
        if (!r.id_visita || !r.fecha_visita) continue;
        const asistHemo = classifyAsistencia(r.asistencia);
        if (asistHemo !== 'presente' && asistHemo !== 'sobreturno') continue;
        const fechaStr = new Date(r.fecha_visita).toISOString().slice(0, 10);
        const ym = fechaStr.slice(0, 7);
        const prest = cleanName(r.prestador) || 'EQUIPO HEMODINAMIA';
        byId.set(Number(r.id_visita), {
            id_visita: Number(r.id_visita),
            servicio: 'CARDIOLOGIA',
            categoria: 'HEMODINAMIA',
            anio_mes: ym,
            fecha: fechaStr,
            hora_inicio: r.hora_inicio || null,
            hora_fin: r.hora_fin || null,
            numero_admision: (r.numero_admision || '').trim() || null,
            id_hospitalizacion: r.id_hospitalizacion ? Number(r.id_hospitalizacion) : null,
            id_ingreso: r.id_ingreso ? Number(r.id_ingreso) : null,
            nhc: (r.nhc || '').trim() || null,
            dni: (r.dni || '').trim() || null,
            paciente: (r.paciente || '').trim() || null,
            edad: Number.isFinite(Number(r.edad)) ? Number(r.edad) : null,
            sexo: (r.sexo || '').trim() || null,
            obra_social: (r.obra_social || '').trim() || null,
            numero_asegurado: (r.numero_asegurado || '').trim() || null,
            prestador: prest,
            procedimiento: (r.procedimiento || '').trim() || null,
            agenda: (r.agenda || '').trim() || null,
            grupo_agenda: (r.grupo_agenda || '').trim() || null,
            sede: (r.sede || '').trim() || 'HEMODINAMIA',
            asistencia: (r.asistencia || '').trim() || null,
            comentarios: (r.comentarios || '').replace(/\r\n/g, ' | ').trim().slice(0, 1000) || null,
            tipo_ingreso: (r.tipo_ingreso || '').trim() || null,
            fecha_ingreso: r.fecha_ingreso ? new Date(r.fecha_ingreso).toISOString() : null,
            fecha_alta: r.fecha_alta ? new Date(r.fecha_alta).toISOString() : null,
            dias_internacion: Number.isFinite(Number(r.dias_internacion)) ? Number(r.dias_internacion) : null,
            habitacion: (r.habitacion || '').replace(/[,-]+$/, '').trim() || null,
            servicio_admision: (r.servicio_admision || '').trim() || null,
            num_autorizacion: (r.num_autorizacion || '').trim() || null,
            estado_admision: (r.estado_admision || '').trim() || null,
            cirujano: (r.cirujano || '').trim() || null,
            ayudante1: (r.ayudante1 || '').trim() || null,
            anestesista: (r.anestesista || '').trim() || null,
            instrumentadora: (r.instrumentadora || '').trim() || null,
            tecnicos: (r.tecnicos || '').trim() || null,
            duracion_min: Number.isFinite(Number(r.duracion_min)) ? Number(r.duracion_min) : null,
            estado_cirugia: (r.estado_cirugia || '').trim() || null,
            updated_at: nowIso,
        });
    }

    const rows = Array.from(byId.values());
    console.log(`[Sync Hemodinamia Detalle] Subiendo ${rows.length} procedimientos nominales a Supabase...`);
    const BATCH = 300;
    for (let i = 0; i < rows.length; i += BATCH) {
        const chunk = rows.slice(i, i + BATCH);
        const { error } = await supabase
            .from('gob_servicio_procedimientos_detalle')
            .upsert(chunk, { onConflict: 'id_visita' });
        if (error) throw new Error(`Error upsert detalle hemodinamia lote ${i}: ${error.message}`);
    }
    console.log(`[Sync Hemodinamia Detalle] ✅ ${rows.length} procedimientos nominales actualizados.`);
    return rows.length;
}

// Ejecución directa CLI
const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectRun) {
    if (process.argv.includes('--hemo-only')) {
        sql.connect(SQL_CONFIG)
            .then(async (pool) => {
                try { await syncHemodinamiaDetalleWithPool(pool, '2025-01-01'); }
                finally { await pool.close(); }
                process.exit(0);
            })
            .catch(err => {
                console.error('[Sync Hemodinamia Detalle] ❌ Error fatal:', err);
                process.exit(1);
            });
    } else {
        const sinceArg = process.argv.find(a => a.startsWith('--since='));
        let opts = {};
        if (sinceArg) {
            const [y, m] = sinceArg.replace('--since=', '').split('-').map(Number);
            if (y && m) opts = { startYear: y, startMonth: m };
        }
        syncTraumaCardio(opts)
            .then(() => process.exit(0))
            .catch(err => {
                console.error('[Sync Trauma/Cardio] ❌ Error fatal:', err);
                process.exit(1);
            });
    }
}
