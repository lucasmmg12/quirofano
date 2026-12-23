/**
 * SALUS Sync Server — ETL autónomo
 * =================================
 * Servidor Express que:
 *   1. Conecta a SQL Server SALUS (red local)
 *   2. Ejecuta las queries de extracción
 *   3. Procesa y transforma los datos
 *   4. Inserta directamente en Supabase
 *
 * El frontend solo necesita llamar /api/salus/sync-all para disparar todo.
 * No requiere que Vite esté corriendo.
 *
 * Uso: doble click en "Actualizar SALUS.bat" o: cd sync-server && npm start
 */

import express from 'express';
import cors from 'cors';
import sql from 'mssql';
import { createClient } from '@supabase/supabase-js';
import { config } from 'dotenv';
import path, { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { execFile } from 'child_process';
import fs from 'fs';
import { syncCensoCamas } from './sync_censo_camas.mjs';
import { syncDiagnosticos } from './sync_diagnosticos.mjs';
import { syncKinesiologiaUci } from './sync_kinesiologia_uci.mjs';
import { syncPacientes, syncSinglePaciente } from './sync_pacientes.mjs';
import { getTurnosOnlineDuplicados, setGestionTurnoOnline, syncTurnosOnlineToSupabase, parseOnlineComment } from './sync_turnos_online.mjs';
import { syncDoctorParameters } from './sync_doctor_parameters.mjs';
import { syncTurnosActivos, resolveSedeFromAgenda } from './sync_turnos_activos.mjs';
import { getIncentivosContactCenter, getTurnosDiariosContactCenter } from './incentivos_contact_center.mjs';
import { processQueueWaitingAlerts } from './sync_queue_auto_replies.mjs';
import { syncTurnosContactCenter, syncWhatsAppCancellations } from './sync_turnos_contact_center.mjs';
import { syncGuardiaInternado } from './sync_guardia_internado.mjs';
import { syncAuditoriaHC } from './sync_auditoria_hc.mjs';
import { syncGuardiaAdmisionesPaola } from './sync_guardia_admisiones_paola.mjs';
import { syncGuardiaGGO } from './sync_guardia_ggo.mjs';
import { getDxIAnalytics, getDxICasosNominales } from './sync_dxi.mjs';
import { syncHospitalDeDia } from './sync_hospital_de_dia.mjs';
import { syncGuardiaOperativaAll, syncGuardiaDxiOperativa, syncInternadoRealTime, syncSalusPersonalCatalog } from './sync_guardia_operativa.mjs';
import { runDailySync } from './daily_sync_job.mjs';
import { synthesizeSimonSpeech, ELEVENLABS_VOICES_CATALOG, DEFAULT_FEMALE_VOICE_ID, DEFAULT_TTS_MODEL_ID } from './elevenlabsTts.mjs';



const __dirname = dirname(fileURLToPath(import.meta.url));

// Cargar .env en cascada: primero directorio actual, luego padre y .env.local
const envLocal = resolve(__dirname, '.env');
const envParent = resolve(__dirname, '..', '.env');
const envParentLocal = resolve(__dirname, '..', '.env.local');
if (fs.existsSync(envLocal)) config({ path: envLocal });
if (fs.existsSync(envParent)) config({ path: envParent });
if (fs.existsSync(envParentLocal)) config({ path: envParentLocal });

const app = express();
app.disable('x-powered-by');
const PORT = process.env.PORT || 3456;

// ── Supabase Client (credenciales exclusivas desde .env) ──
const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
if (!supabaseUrl || !supabaseKey) {
    console.error('❌ [Config] Faltan VITE_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en el archivo .env');
}
const supabase = createClient(supabaseUrl, supabaseKey);

// ── SQL Server Config (credenciales exclusivas desde .env) ──
const SQL_CONFIG = {
    server: process.env.SALUS_DB_SERVER,
    port: parseInt(process.env.SALUS_DB_PORT || '2450', 10),
    user: process.env.SALUS_DB_USER,
    password: process.env.SALUS_DB_PASSWORD,
    database: process.env.SALUS_DB_NAME || 'SALUS',
    options: {
        encrypt: false,
        trustServerCertificate: true,
        enableArithAbort: true,
        requestTimeout: 120000,    // 2min para queries pesadas
        connectionTimeout: 15000,
        tdsVersion: '7_4',
    },
    pool: { max: 5, min: 0, idleTimeoutMillis: 30000 },
};

// ── Pool de conexiones ──
let pool = null;
async function getPool() {
    if (pool && !pool.connected) {
        try { await pool.close(); } catch (_) { }
        pool = null;
    }
    if (!pool || !pool.connected) {
        console.log('🔌 Conectando a SQL Server SALUS...');
        pool = await sql.connect(SQL_CONFIG);
        pool.on('error', err => {
            console.warn('⚠️ Error en pool SQL Server SALUS (se reiniciará):', err.message);
            pool = null;
        });
        console.log('✅ Conectado a SALUS');
    }
    return pool;
}

// ── Middleware CORS Inteligente por Rango del Sanatorio ──
const ALLOWED_ORIGIN_PATTERNS = [
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i,                  // Desarrollo local
    /^https?:\/\/128\.223\.\d{1,3}\.\d{1,3}(:\d+)?$/,                 // Red interna Sanatorio Argentino
    /^https?:\/\/(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3})(:\d+)?$/, // LAN / VPN interna
    /^https:\/\/([a-z0-9-]+\.)*vercel\.app$/i,                        // Dominios oficiales en Vercel
    /^https:\/\/([a-z0-9-]+\.)*onrender\.com$/i,                      // Servicios propios en Render
    /^https:\/\/([a-z0-9-]+\.)*sanatorioargentino\.com\.ar$/i,        // Dominios institucionales
    /^https:\/\/([a-z0-9-]+\.)*sanatorioargentino\.app$/i             // Dominio principal sanatorioargentino.app
];

function isAllowedOrigin(origin) {
    if (!origin) return true; // Peticiones sin Origin (server-to-server, scripts internos)
    if (ALLOWED_ORIGIN_PATTERNS.some((regex) => regex.test(origin))) return true;
    const extraOrigins = (process.env.CORS_ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
    return extraOrigins.includes(origin);
}

app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (req.headers['access-control-request-private-network'] === 'true' && isAllowedOrigin(origin)) {
        res.setHeader('Access-Control-Allow-Private-Network', 'true');
    }
    next();
});

app.use(cors({
    origin: (origin, callback) => {
        if (isAllowedOrigin(origin)) {
            return callback(null, true);
        }
        console.warn(`🛡️ [CORS Bloqueado] Origen externo no autorizado: ${origin}`);
        return callback(null, false);
    },
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-admqui-client']
}));
app.use(express.json());

// ── Protección de API Interna (Header x-admqui-client) ──
const EXPECTED_ADMQUI_CLIENT = process.env.ADMQUI_CLIENT_TOKEN || 'admqui-web-v1';
function requireAdmQuiClient(req, res, next) {
    if (req.method === 'OPTIONS') return next();
    const clientHeader = req.headers['x-admqui-client'];
    if (!clientHeader || clientHeader !== EXPECTED_ADMQUI_CLIENT) {
        console.warn(`🛡️ [API Bloqueada] Intento de acceso directo sin x-admqui-client desde ${req.ip} a ${req.originalUrl}`);
        return res.status(403).json({
            success: false,
            error: 'Acceso denegado: Se requiere cliente autorizado de Sistema ADM-QUI.'
        });
    }
    next();
}

app.use('/api/salus', requireAdmQuiClient);
app.use('/api/contact-center', requireAdmQuiClient);

// ─── ElevenLabs TTS para Simón IA (Beto) ───
app.get('/api/elevenlabs/voices', (req, res) => {
    res.json({
        voices: ELEVENLABS_VOICES_CATALOG,
        defaultVoiceId: DEFAULT_FEMALE_VOICE_ID,
        defaultModelId: DEFAULT_TTS_MODEL_ID,
        configured: Boolean(process.env.ELEVENLABS_API_KEY)
    });
});

app.post('/api/elevenlabs/tts', async (req, res) => {
    try {
        const { text, voiceId, modelId } = req.body || {};
        const { audioBuffer, characterCount, voiceId: usedVoice, modelId: usedModel } = await synthesizeSimonSpeech({
            text,
            voiceId: voiceId || DEFAULT_FEMALE_VOICE_ID,
            modelId: modelId || DEFAULT_TTS_MODEL_ID,
        });
        res.setHeader('Content-Type', 'audio/mpeg');
        res.setHeader('X-Character-Count', String(characterCount));
        res.setHeader('X-Voice-Id', usedVoice);
        res.setHeader('X-Model-Id', usedModel);
        res.send(audioBuffer);
    } catch (err) {
        console.error('❌ [ElevenLabs TTS] Error:', err.message);
        res.status(500).json({ error: err.message });
    }
});

// ─── Turnos Online Duplicados (Contact Center) ───
app.get('/api/salus/turnos-online/duplicados', async (req, res) => {
    try {
        const pool = await getPool();
        const days = parseInt(req.query.days || '1', 10);
        const targetDate = req.query.date || null;

        console.log(`🔍 [Turnos Online] Consultando e sincronizando inconsistencias (days: ${days}, date: ${targetDate || 'auto'})...`);
        const data = await syncTurnosOnlineToSupabase(pool, { days, targetDate, supabaseClient: supabase });
        res.json({ success: true, ...data });
    } catch (err) {
        console.error('❌ Error consultando turnos online duplicados:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/salus/turnos-online/sync', async (req, res) => {
    try {
        const pool = await getPool();
        const days = parseInt(req.body.days || '2', 10);
        const data = await syncTurnosOnlineToSupabase(pool, { days, supabaseClient: supabase });
        res.json({ success: true, ...data });
    } catch (err) {
        console.error('❌ Error sincronizando turnos online:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/salus/turnos-online/gestion', async (req, res) => {
    try {
        const { key, estado, agenteId, agenteNombre, notas, templateName } = req.body;
        if (!key) {
            return res.status(400).json({ success: false, error: 'Key requerida (dni_prestadorId)' });
        }
        const updated = setGestionTurnoOnline({ key, estado, agenteId, agenteNombre, notas, templateName });
        res.json({ success: true, gestion: updated });
    } catch (err) {
        console.error('❌ Error guardando gestión de turno online:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/salus/hospital-de-dia/sync', async (req, res) => {
    try {
        const { desde, hasta } = req.body || {};
        const result = await syncHospitalDeDia(desde || '2026-01-01', hasta || '2026-12-31');
        res.json({ success: true, ...result });
    } catch (err) {
        console.error('❌ Error sincronizando Hospital de Día:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── Guardia Operativa: Ejecutor aislado del script Node.js (sync_guardia_operativa.mjs) ───
let guardiaOpScriptRunning = false;
function runGuardiaOperativaNodeScript({ mode = 'all', fechaDesde, fechaHasta, includeCatalog = false } = {}) {
    return new Promise((resolvePromise, rejectPromise) => {
        const scriptPath = resolve(__dirname, 'sync_guardia_operativa.mjs');
        const args = [scriptPath, `--mode=${mode}`, '--json-out'];
        if (fechaDesde) args.push(`--desde=${fechaDesde}`);
        if (fechaHasta) args.push(`--hasta=${fechaHasta}`);
        if (includeCatalog) args.push('--include-catalog');

        execFile(process.execPath, args, { cwd: __dirname, timeout: 180000, maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
            if (err) {
                return rejectPromise(new Error((stderr || err.message || 'Error ejecutando sync_guardia_operativa.mjs').trim()));
            }
            const marker = '@@GUARDIA_OP_JSON@@';
            const idx = String(stdout || '').lastIndexOf(marker);
            if (idx !== -1) {
                try {
                    const parsed = JSON.parse(String(stdout).slice(idx + marker.length).trim());
                    return resolvePromise(parsed);
                } catch (_) {
                    // fallback below
                }
            }
            resolvePromise({ success: true });
        });
    });
}

app.post('/api/salus/guardia-operativa/sync', async (req, res) => {
    try {
        const { mode = 'all', fechaDesde, fechaHasta, includeCatalog = false } = req.body || {};
        const result = await runGuardiaOperativaNodeScript({ mode, fechaDesde, fechaHasta, includeCatalog });
        res.json({ success: true, ...result });
    } catch (err) {
        console.error('❌ Error ejecutando script Node.js de Guardia Operativa:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get('/api/salus/turnos-activos/sync', async (req, res) => {
    try {
        const pool = await getPool();
        const data = await syncTurnosActivos(pool, supabase);
        res.json(data);
    } catch (err) {
        console.error('❌ Error sincronizando turnos activos:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── Módulos de Descartables para Cirugías (Top 50) ───
app.get('/api/salus/modulos-descartables-top50', async (req, res) => {
    try {
        const filePath = resolve(__dirname, 'data', 'modulos_descartables_top50.json');
        if (!fs.existsSync(filePath)) {
            return res.status(404).json({ success: false, error: 'Datos no generados aún. Ejecutar calculate_top50_modulos.mjs' });
        }
        const fileContent = fs.readFileSync(filePath, 'utf-8');
        const data = JSON.parse(fileContent);

        const { search, limit } = req.query;
        let result = data;
        if (search) {
            const s = search.toLowerCase();
            result = result.filter(c => c.nombre_cirugia.toLowerCase().includes(s));
        }
        if (limit) {
            result = result.slice(0, parseInt(limit, 10));
        }

        res.json({
            success: true,
            total_cirugias: result.length,
            fecha_calculo: '2026-09-30',
            data: result
        });
    } catch (err) {
        console.error('❌ Error sirviendo módulos de descartables:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get('/api/salus/modulos-descartables-top50/:idOrName', async (req, res) => {
    try {
        const filePath = resolve(__dirname, 'data', 'modulos_descartables_top50.json');
        if (!fs.existsSync(filePath)) {
            return res.status(404).json({ success: false, error: 'Datos no generados aún.' });
        }
        const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
        const param = req.params.idOrName.toLowerCase();

        const found = data.find(c =>
            c.ranking.toString() === param ||
            c.nombre_cirugia.toLowerCase().includes(param)
        );

        if (!found) {
            return res.status(404).json({ success: false, error: 'Cirugía no encontrada en el Top 50' });
        }

        res.json({ success: true, data: found });
    } catch (err) {
        console.error('❌ Error buscando cirugía:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});


// ─── Avisos Automáticos de Cola Contact Center (Demoras 20m & Fuera de Horario) ───
app.get('/api/contact-center/check-queue-alerts', async (req, res) => {
    try {
        console.log('📢 [Avisos Cola] Ejecución manual de escaneo de cola...');
        await processQueueWaitingAlerts({
            supabaseClient: supabase,
            supabaseUrl,
            serviceKey: supabaseKey
        });
        res.json({ success: true, message: 'Escaneo de cola completado' });
    } catch (err) {
        console.error('❌ Error en escaneo de cola:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ─── Borrado de Historial y Contexto de Chat (Exclusivo lmarinero) ───
app.post('/api/contact-center/delete-chat-context', async (req, res) => {
    try {
        const { phone, user } = req.body;
        const cleanUser = String(user || '').toLowerCase().trim().split('@')[0];

        // REGLA ESTRICTA: Solo el usuario lmarinero puede ejecutar este borrado
        if (cleanUser !== 'lmarinero' && cleanUser !== 'lucas') {
            console.warn(`⛔ [Borrado Chat] Intento no autorizado por usuario: ${user}`);
            return res.status(403).json({
                success: false,
                error: 'Permiso denegado: Esta función está reservada exclusivamente para el usuario lmarinero.'
            });
        }

        if (!phone) {
            return res.status(400).json({ success: false, error: 'Teléfono requerido' });
        }

        const rawPhone = String(phone).trim();
        const cleanDigits = rawPhone.replace(/\D/g, '');
        const last8 = cleanDigits.slice(-8);

        console.log(`🗑️ [Borrado Chat] Usuario lmarinero solicitó borrar historial y contexto para: ${rawPhone}`);

        // 1. Borrar mensajes en whatsapp_messages
        const { error: errMsgs } = await supabase
            .from('whatsapp_messages')
            .delete()
            .or(`phone.eq.${rawPhone},phone.eq.${cleanDigits},phone.ilike.%${last8}%`);

        if (errMsgs) {
            console.warn('⚠️ [Borrado Chat] Error borrando whatsapp_messages:', errMsgs.message);
        }

        // 2. Borrar conversación en contact_center_conversations (elimina todo el contexto de IA, memorias y estado del bot)
        const { error: errConv } = await supabase
            .from('contact_center_conversations')
            .delete()
            .or(`phone.eq.${rawPhone},phone.eq.${cleanDigits},phone.ilike.%${last8}%`);

        if (errConv) {
            console.warn('⚠️ [Borrado Chat] Error borrando contact_center_conversations:', errConv.message);
        }

        console.log(`✅ [Borrado Chat] Chat de ${rawPhone} eliminado con éxito por lmarinero.`);
        res.json({
            success: true,
            message: `Historial y contexto del chat ${rawPhone} eliminados correctamente.`
        });
    } catch (err) {
        console.error('❌ Error en delete-chat-context:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});



// Memoria de persistencias de historial: evita reescribir en Supabase las mismas visitas/diagnósticos
// en cada consulta (antes: ~50 lotes concurrentes cada 4 min, 24/7, aun sin cambios en SALUS).
// key: nhc|dni -> { signature, at }
const historialPersistCache = new Map();
const HISTORIAL_PERSIST_TTL_MS = 6 * 60 * 60 * 1000;

// ─── Historial Clínico Completo + Turnos Próximos & Online de un Paciente ───
async function getPacienteHistorialClinico(pool, { dni, nhc, telefono, nombre }) {
    const startTime = Date.now();
    let resolvedNhc = nhc ? String(nhc).trim() : null;
    let resolvedDni = dni ? String(dni).replace(/\D/g, '') : null;
    const cleanTel = telefono ? String(telefono).replace(/\D/g, '').slice(-8) : null;

    // 1. Si no tenemos NHC, resolver en PR_FICHA_PACIENTE_QRY de SALUS
    if (!resolvedNhc && (resolvedDni || cleanTel)) {
        try {
            let pWhere = [];
            if (resolvedDni && resolvedDni.length >= 6) {
                pWhere.push(`NIF = '${resolvedDni}'`);
            } else if (cleanTel && cleanTel.length >= 6) {
                pWhere.push(`telefono1 LIKE '%${cleanTel}%'`, `telefono2 LIKE '%${cleanTel}%'`);
            }

            if (pWhere.length > 0) {
                const pacRes = await pool.request().query(`
                    SELECT TOP 1 NHC, NIF, nombre, telefono1, telefono2 
                    FROM PR_FICHA_PACIENTE_QRY 
                    WHERE ${pWhere.join(' OR ')}
                `);
                if (pacRes.recordset && pacRes.recordset.length > 0) {
                    resolvedNhc = pacRes.recordset[0].NHC;
                    resolvedDni = resolvedDni || pacRes.recordset[0].NIF;
                }
            }
        } catch (err) {
            console.warn('⚠️ [Historial Clinico] Error resolviendo NHC en PR_FICHA_PACIENTE_QRY:', err.message);
        }
    }

    // Query A: TABLEAU_Visitas (consultas médicas, guardia y turnos)
    let visitasPromise = Promise.resolve({ recordset: [] });
    if (resolvedNhc) {
        visitasPromise = pool.request().query(`
            SELECT 
                v.IdVisita,
                v.Fecha,
                v.HoraProgramada,
                v.Agenda,
                v.Responsable,
                v.[Tipo de visita] AS tipo_visita,
                v.Asistencia,
                v.Cliente,
                v.CentroVisita,
                v.Paciente,
                v.NHC
            FROM [SALUS].[dbo].[TABLEAU_Visitas] v
            WHERE v.NHC = '${resolvedNhc}'
            ORDER BY v.IdVisita DESC
        `);
    }

    // Query B: TABLEAU_Diagnosticos y motivo consulta (anamnesis, síntomas del formulario y diagnósticos)
    let diagPromise = Promise.resolve({ recordset: [] });
    if (resolvedNhc) {
        diagPromise = pool.request().query(`
            SELECT 
                d.IdVisita,
                d.NHC,
                d.DNI,
                d.paciente,
                d.[Fecha visita] AS fecha_visita,
                d.diagnostico,
                d.Formulario,
                d.Motivo,
                d.Centro
            FROM [SALUS].[dbo].[TABLEAU_Diagnosticos y motivo consulta] d
            WHERE d.NHC = '${resolvedNhc}'
            ORDER BY d.IdVisita DESC
        `);
    }

    // Query C: Turnos Online & Próximos (Consultar SALUS en tiempo real + Supabase turnos_activos_pacientes)
    let onlineTurnosList = [];
    const seenOnlineIds = new Set();
    if (resolvedDni) {
        // C1. Búsqueda en tiempo real de turnos online en SALUS (v.Internet = 1)
        if (pool) {
            try {
                const liveOnline = await pool.request().query(`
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
                        vl.Centro
                    FROM Visitas v
                    INNER JOIN Visitas_ntext vn ON v.id = vn.IdVisita
                    LEFT JOIN [SALUS].[dbo].[VLISE_Visitas] vl ON v.id = vl.idVisita
                    LEFT JOIN Agendas a ON v.idAgenda = a.id
                    LEFT JOIN Personal p ON v.idPersonal = p.id
                    WHERE v.Internet = 1
                      AND (vl.Asistencia IS NULL OR vl.Asistencia = '')
                      AND v.Data >= CAST(GETDATE() AS DATE)
                      AND (vn.Comentarios LIKE '%${resolvedDni}%')
                    ORDER BY v.Data ASC, v.HoraInici ASC
                `);
                if (liveOnline.recordset && liveOnline.recordset.length > 0) {
                    for (const r of liveOnline.recordset) {
                        const contact = parseOnlineComment(r.Comentarios);
                        const cDni = String(contact.dni || '').replace(/\D/g, '');
                        if (cDni && cDni !== resolvedDni) continue; // Evitar coincidencia parcial si el DNI es subcadena

                        const fStr = r.FechaTurno instanceof Date
                            ? r.FechaTurno.toISOString().split('T')[0]
                            : String(r.FechaTurno).slice(0, 10);
                        const hStr = r.HoraInici
                            ? (typeof r.HoraInici === 'string' ? r.HoraInici.slice(0, 5) : new Date(r.HoraInici).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }))
                            : '09:00';

                        const idKey = `online_${r.IdVisita}`;
                        seenOnlineIds.add(idKey);
                        seenOnlineIds.add(String(r.IdVisita));

                        onlineTurnosList.push({
                            id_visita: r.IdVisita,
                            fecha_visita: fStr,
                            fecha_iso: fStr,
                            hora_visita: hStr,
                            agenda: r.NombreAgenda || 'Turno Web',
                            medico: r.NombreProfesional || 'Profesional Asignado',
                            sede: resolveSedeFromAgenda({
                                centro: r.Centro,
                                agendaNombre: r.NombreAgenda,
                                tipoAgenda: null
                            }),
                            tipo_visita: 'Turno Web Online',
                            asistencia: 'Reservado Online',
                            cliente: contact.mutua || 'Particular / Prepaga',
                            paciente: contact.nombre || 'Paciente Web',
                            dni: resolvedDni,
                            telefono: contact.telefono,
                            email: contact.email,
                            motivo: contact.motivo || 'Turno Web Online',
                            origen: 'online',
                            tipo: 'online'
                        });
                    }
                }
            } catch (errLive) {
                console.warn('⚠️ [Historial Clinico] Error buscando turnos online en SALUS:', errLive.message);
            }
        }

        // C2. Búsqueda complementaria y sincronización bidireccional con Supabase turnos_activos_pacientes
        try {
            const todayIso = new Date().toISOString().split('T')[0];
            const { data: turnosSb } = await supabase
                .from('turnos_activos_pacientes')
                .select('*')
                .eq('dni', resolvedDni)
                .gte('fecha', todayIso);

            if (turnosSb && turnosSb.length > 0) {
                const orphanedIds = [];
                for (const t of turnosSb) {
                    const isKnownInSalus = seenOnlineIds.has(t.id) || (t.id && seenOnlineIds.has(t.id.replace('online_', '')));

                    if (isKnownInSalus) {
                        continue;
                    }

                    // Si SALUS está conectado en vivo y este turno online/visita no está en SALUS, fue borrado/cancelado en SALUS
                    if (pool && pool.connected) {
                        orphanedIds.push(t.id);
                        continue;
                    }

                    // Si no había conexión a SALUS, usarlo como fallback de contingencia
                    seenOnlineIds.add(t.id);
                    onlineTurnosList.push({
                        id_visita: t.id,
                        fecha_visita: t.fecha,
                        fecha_iso: t.fecha,
                        hora_visita: t.hora,
                        agenda: t.tipo_agenda || t.especialidad || 'Consulta Médica',
                        medico: t.medico || 'Profesional Asignado',
                        tipo_visita: t.tipo_visita || (t.origen === 'turno_online' ? 'Turno Web Online' : 'Consulta Médica'),
                        asistencia: t.asistencia || (t.origen === 'turno_online' ? 'Reservado Online' : 'Programado'),
                        cliente: t.obra_social || 'Particular / Prepaga',
                        paciente: t.paciente_nombre,
                        dni: t.dni,
                        telefono: t.telefono,
                        email: t.email,
                        motivo: t.motivo || 'Turno Próximo',
                        origen: t.origen === 'turno_online' ? 'online' : 'presencial',
                        tipo: t.origen === 'turno_online' ? 'online' : 'presencial'
                    });
                }

                // Purgar de inmediato en Supabase los turnos que fueron eliminados de SALUS
                if (orphanedIds.length > 0) {
                    console.log(`🗑️ [Historial Clinico] Purgando ${orphanedIds.length} turnos borrados en SALUS para DNI ${resolvedDni}:`, orphanedIds);
                    await supabase
                        .from('turnos_activos_pacientes')
                        .delete()
                        .in('id', orphanedIds);
                }
            }
        } catch (e) {
            console.warn('⚠️ Error consultando turnos_activos_pacientes en Supabase:', e.message);
        }
    }

    const [visitasRes, diagRes] = await Promise.all([visitasPromise, diagPromise]);

    const diagMap = new Map();
    if (diagRes.recordset) {
        for (const d of diagRes.recordset) {
            diagMap.set(d.IdVisita, d);
        }
    }

    const todayDate = new Date();
    todayDate.setHours(0, 0, 0, 0);

    const consultas = [];
    const turnosProximos = [];

    // Procesar visitas de SALUS
    if (visitasRes.recordset) {
        for (const v of visitasRes.recordset) {
            const diag = diagMap.get(v.IdVisita);

            let fechaObj = null;
            if (v.Fecha) {
                const parts = String(v.Fecha).split('/');
                if (parts.length === 3) {
                    fechaObj = new Date(parseInt(parts[2]), parseInt(parts[1]) - 1, parseInt(parts[0]));
                }
            }

            const isFutura = fechaObj && fechaObj >= todayDate;
            const esTurnoPendiente = isFutura && (v.Asistencia === 'Programada' || !v.Asistencia || v.Asistencia === 'Pendiente');

            const record = {
                id_visita: v.IdVisita,
                fecha_visita: v.Fecha,
                hora_visita: v.HoraProgramada ? String(v.HoraProgramada).slice(0, 5) : '',
                agenda: v.Agenda,
                medico: v.Responsable,
                tipo_visita: v.tipo_visita,
                asistencia: v.Asistencia,
                cliente: v.Cliente,
                centro: v.CentroVisita,
                paciente: v.Paciente,
                nhc: v.NHC,
                diagnostico: diag?.diagnostico || null,
                motivo: diag?.Motivo ? String(diag.Motivo).trim() : null,
                formulario: diag?.Formulario || null,
                origen: 'salus_presencial'
            };

            if (esTurnoPendiente) {
                turnosProximos.push({
                    ...record,
                    tipo: 'presencial'
                });
            }
            consultas.push(record);
        }
    }

    // Procesar turnos online y activos
    if (onlineTurnosList.length > 0) {
        turnosProximos.push(...onlineTurnosList);
    }

    // Deduplicar turnos próximos por fecha normalizada, hora y médico
    const uniqueTurnosProximos = [];
    const seenTurnoKeys = new Set();
    for (const tp of turnosProximos) {
        let normDate = tp.fecha_iso || tp.fecha_visita || '';
        if (normDate.includes('/')) {
            const [d, m, y] = normDate.split('/');
            normDate = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
        }
        const normHora = (tp.hora_visita || '').slice(0, 5).replace(':', '');
        const normMed = (tp.medico || '').toLowerCase().trim().slice(0, 15);
        const key = `${normDate}_${normHora}_${normMed}`;
        if (!seenTurnoKeys.has(key)) {
            seenTurnoKeys.add(key);
            uniqueTurnosProximos.push(tp);
        }
    }

    // Ordenar turnos próximos por fecha ascendente
    uniqueTurnosProximos.sort((a, b) => {
        let da = a.fecha_iso || a.fecha_visita;
        let db = b.fecha_iso || b.fecha_visita;
        if (da && da.includes('/')) {
            const [d, m, y] = da.split('/');
            da = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
        }
        if (db && db.includes('/')) {
            const [d, m, y] = db.split('/');
            db = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
        }
        return da > db ? 1 : -1;
    });

    // Background async persist a Supabase salus_visitas (para disponibilidad universal en cualquier dispositivo)
    const persistKey = `${resolvedNhc || ''}|${resolvedDni || ''}`;
    const persistSignature = consultas
        .map(c => `${c.id_visita}:${(c.diagnostico || c.motivo || '').trim()}`)
        .sort()
        .join(',');
    const prevPersist = historialPersistCache.get(persistKey);
    const alreadyPersisted = prevPersist
        && prevPersist.signature === persistSignature
        && (Date.now() - prevPersist.at) < HISTORIAL_PERSIST_TTL_MS;

    if (consultas.length > 0 && (resolvedNhc || resolvedDni) && !alreadyPersisted) {
        historialPersistCache.set(persistKey, { signature: persistSignature, at: Date.now() });
        if (historialPersistCache.size > 5000) {
            const cutoff = Date.now() - HISTORIAL_PERSIST_TTL_MS;
            for (const [k, v] of historialPersistCache) {
                if (v.at < cutoff) historialPersistCache.delete(k);
            }
        }
        (async () => {
            try {
                const rowsToUpsert = consultas.map(c => {
                    let fVisita = null;
                    if (c.fecha_visita) {
                        if (c.fecha_visita.includes('/')) {
                            const [d, m, y] = c.fecha_visita.split('/');
                            fVisita = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
                        } else {
                            fVisita = String(c.fecha_visita).slice(0, 10);
                        }
                    }
                    const extraData = {};
                    if (c.diagnostico) extraData.diagnostico = c.diagnostico;
                    if (c.formulario) extraData.formulario = c.formulario;
                    if (c.motivo) extraData.motivo = c.motivo;

                    return {
                        id_visita: c.id_visita,
                        paciente: c.paciente || null,
                        nhc: String(c.nhc || resolvedNhc || ''),
                        nif: resolvedDni ? String(resolvedDni) : null,
                        fecha_visita: fVisita,
                        hora_inicio: c.hora_visita || null,
                        tipo_visita: c.tipo_visita || null,
                        responsable: c.medico || null,
                        cliente: c.cliente || null,
                        centro: c.centro || null,
                        grupo_agenda: c.agenda || null,
                        asistencia: c.asistencia || 'Presente',
                        motivo_visita: c.motivo || null,
                        comentarios: Object.keys(extraData).length > 0 ? JSON.stringify(extraData) : null,
                        synced_at: new Date().toISOString()
                    };
                }).filter(r => r.id_visita);

                for (let i = 0; i < rowsToUpsert.length; i += 50) {
                    const chunk = rowsToUpsert.slice(i, i + 50);
                    await supabase.from('salus_visitas').upsert(chunk, { onConflict: 'id_visita' });
                }

                // Persistir también diagnósticos a calidad_pacientes_diagnosticos si tienen datos clínicos
                const diagDedupMap = new Map();
                for (const c of consultas) {
                    const idVisita = c.id_visita;
                    const diag = (c.diagnostico || c.motivo || '').trim();
                    if (!idVisita || !diag) continue;

                    let fVisitaIso = null;
                    if (c.fecha_visita) {
                        if (c.fecha_visita.includes('/')) {
                            const [d, m, y] = c.fecha_visita.split('/');
                            fVisitaIso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
                        } else {
                            fVisitaIso = String(c.fecha_visita).slice(0, 10);
                        }
                    }

                    const key = `${idVisita}|${diag}`;
                    if (!diagDedupMap.has(key)) {
                        diagDedupMap.set(key, {
                            id_visita: idVisita,
                            nhc: String(c.nhc || resolvedNhc || '').trim(),
                            dni: resolvedDni ? String(resolvedDni).trim() : null,
                            paciente: c.paciente || null,
                            fecha_visita: fVisitaIso,
                            diagnostico: diag,
                            motivo: c.motivo ? String(c.motivo).trim() : null,
                            formulario: c.formulario ? String(c.formulario).trim() : null,
                            centro: c.centro ? String(c.centro).trim() : null,
                            updated_at: new Date().toISOString()
                        });
                    }
                }

                const diagsToUpsert = Array.from(diagDedupMap.values());
                if (diagsToUpsert.length > 0) {
                    for (let i = 0; i < diagsToUpsert.length; i += 50) {
                        const chunk = diagsToUpsert.slice(i, i + 50);
                        const { error: diagErr } = await supabase
                            .from('calidad_pacientes_diagnosticos')
                            .upsert(chunk, { onConflict: 'id_visita,diagnostico' });
                        if (diagErr) {
                            console.warn('⚠️ [Historial Clinico] Error persistiendo a calidad_pacientes_diagnosticos:', diagErr.message);
                        }
                    }
                }
            } catch (ePersist) {
                historialPersistCache.delete(persistKey);
                console.warn('⚠️ [Historial Clinico] Error persistiendo a Supabase salus_visitas:', ePersist.message);
            }
        })();
    }

    return {
        elapsedMs: Date.now() - startTime,
        nhc: resolvedNhc,
        dni: resolvedDni,
        totalConsultas: consultas.length,
        totalTurnosProximos: uniqueTurnosProximos.length,
        turnosProximos: uniqueTurnosProximos,
        consultas
    };
}

app.get('/api/salus/paciente-historial-clinico', async (req, res) => {
    try {
        const pool = await getPool();
        const { dni, nhc, telefono, nombre } = req.query;
        if (!dni && !nhc && !telefono && !nombre) {
            return res.status(400).json({ success: false, error: 'Se requiere dni, nhc, telefono o nombre' });
        }
        console.log(`🩺 [Historial Clínico] Consultando paciente (DNI: ${dni || 'N/A'}, NHC: ${nhc || 'N/A'}, Tel: ${telefono || 'N/A'})...`);
        const data = await getPacienteHistorialClinico(pool, { dni, nhc, telefono, nombre });
        res.json({ success: true, ...data });
    } catch (err) {
        console.error('❌ Error consultando historial clínico del paciente:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get('/api/salus/incentivos-contact-center', async (req, res) => {
    try {
        const pool = await getPool();
        const periodo = req.query.periodo || new Date().toISOString().substring(0, 7);
        console.log(`🏆 [Incentivos Contact Center] Calculando métricas de productividad para período: ${periodo}...`);
        const { getIncentivosContactCenter: getIncentivosFresh } = await import(`./incentivos_contact_center.mjs?v=${Date.now()}`);
        const data = await getIncentivosFresh(pool, { periodo });

        // Guardar snapshot actualizado en Supabase app_config para acceso Cloud-First
        try {
            await supabase.from('app_config').upsert({
                key: `cc_incentivo_${periodo}`,
                value: JSON.stringify({ ...data, synced_at: new Date().toISOString() }),
                label: `Métricas de Incentivos Contact Center ${periodo}`,
                category: 'incentivos_contact_center',
                updated_at: new Date().toISOString(),
                updated_by: 'salus_sync_server'
            });
            console.log(`🏆 [Incentivos] Snapshot de ${periodo} actualizado en Supabase.`);
        } catch (supaErr) {
            console.warn(`⚠️ [Incentivos] No se pudo guardar snapshot en Supabase:`, supaErr.message);
        }

        res.json({ success: true, ...data, data });
    } catch (err) {
        console.error('❌ Error calculando incentivos del Contact Center:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── Helpers ──

function formatDate(val) {
    if (!val) return null;
    if (val instanceof Date) {
        // CRÍTICO: Usar métodos UTC para evitar desplazamiento por timezone.
        // SQL Server DATE llega como midnight UTC (ej: 2026-03-31T00:00:00.000Z).
        // En Argentina (UTC-3), getDate() devuelve el día ANTERIOR (30 en vez de 31).
        // getUTCDate() siempre devuelve el día correcto del valor original.
        const y = val.getUTCFullYear();
        const m = String(val.getUTCMonth() + 1).padStart(2, '0');
        const d = String(val.getUTCDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }
    // Si no es Date, puede ser un string ISO — extraer solo la parte de fecha
    const str = String(val);
    const isoMatch = str.match(/^(\d{4}-\d{2}-\d{2})/);
    if (isoMatch) return isoMatch[1];
    // dd/mm/yyyy or dd-mm-yyyy (formato argentino)
    const dmy = str.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})/);
    if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
    return str;
}

function stripRtf(rtf) {
    if (!rtf || typeof rtf !== 'string' || !rtf.startsWith('{\\rtf')) return rtf || null;
    return rtf
        .replace(/\{\\[^{}]*\}/g, '')
        .replace(/\\[a-z]+\d*\s?/gi, '')
        .replace(/[{}]/g, '')
        .replace(/\r?\n/g, ' ')
        .replace(/\s+/g, ' ')
        .trim() || null;
}

function normalizeNameForUpsert(name) {
    if (!name) return '';
    return name
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[,.\-_]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toUpperCase();
}

function normalizePhone(raw, areaCode = '264') {
    if (!raw) return { normalized: '', valid: false, original: raw };
    let cleaned = String(raw).replace(/\D/g, '');
    // Ya tiene formato 549XXXXXXXXXX
    if (cleaned.startsWith('549') && cleaned.length === 13) {
        return { normalized: cleaned, valid: true, original: raw };
    }
    // Tiene 10 dígitos (con código de área)
    if (cleaned.length === 10 && !cleaned.startsWith('0')) {
        return { normalized: '549' + cleaned, valid: true, original: raw };
    }
    // 8 dígitos (sin código de área)
    if (cleaned.length >= 7 && cleaned.length <= 8) {
        return { normalized: '549' + areaCode + cleaned, valid: true, original: raw };
    }
    return { normalized: cleaned, valid: false, original: raw };
}

// Módulos excluidos (Gobernanza Quirófano: excluye pasajes de hierro/medicación en Hemoterapia y suturas menores)
const EXCLUDED_MODULES = [
    'Transferencia embrionaria',
    'Fertilidad',
    'Bloque Médico',
    'COLOCACION DE MEDICAMENTO',
    'COLOCACION DE MEDICACION',
    'HIERRO',
    'FERROCARBOXIMALTOSA',
    'SACARATO',
    'SUTURA'
];
const EXCLUDED_NAME_PREFIXES = ['BLOQUE'];

// ============================================================================
// SYNC UCI (TERAPIA INTENSIVA) — SQL Server → Supabase
// ============================================================================
async function syncUci(db, fastSync = false) {
    console.log(`🫁 [0/X] Extrayendo indicadores de UCI (Terapia Intensiva)... (fastSync: ${fastSync})`);

    const dateFilter = fastSync
        ? "[Fecha ingreso] >= DATEADD(DAY, -30, CAST(GETDATE() AS DATE))"
        : "YEAR([Fecha ingreso]) IN (2022, 2023, 2024, 2025, 2026)";

    const result = await db.request().query(`
        SELECT 
            [Número admisión],
            [Fecha ingreso],
            [Fecha alta],
            Especialidad,
            Procedencia,
            NHC,
            Paciente,
            [Motivo de alta],
            Cliente,
            idAdmision,
            [Estado Conceptos],
            Servicio,
            Proceso,
            Edad,
            [Motivo Alta],
            [Control ADM finalizado]
        FROM TABLEAU_Admisiones
        WHERE Especialidad = 'TERAPIA INTENSIVA'
          AND ${dateFilter}
        ORDER BY [Fecha ingreso] DESC
    `);

    const records = result.recordset;
    console.log(`   📥 ${records.length} registros extraídos de Terapia Intensiva`);

    if (records.length === 0) {
        return { total: 0, inserted: 0, updated: 0, skipped: 0 };
    }

    // Mapear los datos para el formato de Supabase
    const dataToUpsert = records.map(r => ({
        id_admision: r.idAdmision,
        numero_admision: r['Número admisión'] ? String(r['Número admisión']).trim() : null,
        fecha_ingreso: formatDate(r['Fecha ingreso']),
        fecha_alta: formatDate(r['Fecha alta']),
        especialidad: r.Especialidad ? String(r.Especialidad).trim() : null,
        procedencia: r.Procedencia ? String(r.Procedencia).trim() : null,
        nhc: r.NHC ? String(r.NHC).trim() : null,
        paciente: r.Paciente ? String(r.Paciente).trim() : null,
        motivo_de_alta: r['Motivo de alta'] ? String(r['Motivo de alta']).trim() : null,
        cliente: r.Cliente ? String(r.Cliente).trim() : null,
        estado_conceptos: r['Estado Conceptos'] ? String(r['Estado Conceptos']).trim() : null,
        servicio: r.Servicio ? String(r.Servicio).trim() : null,
        proceso: r.Proceso ? String(r.Proceso).trim() : null,
        edad: typeof r.Edad === 'number' ? r.Edad : parseInt(r.Edad, 10) || null,
        motivo_alta_2: r['Motivo Alta'] ? String(r['Motivo Alta']).trim() : null,
        control_adm_finalizado: r['Control ADM finalizado'] ? String(r['Control ADM finalizado']).trim() : null,
        updated_at: new Date().toISOString()
    }));

    // Lotes de 500 para evitar timeout en la API
    const BATCH_SIZE = 500;
    let inserted = 0, updated = 0, skipped = 0;

    for (let i = 0; i < dataToUpsert.length; i += BATCH_SIZE) {
        const batch = dataToUpsert.slice(i, i + BATCH_SIZE);
        const { data, error } = await supabase
            .from('calidad_uci_admisiones')
            .upsert(batch, { onConflict: 'id_admision', ignoreDuplicates: false })
            .select('id_admision, created_at, updated_at');

        if (error) {
            console.error(`   ❌ Error en el lote ${i / BATCH_SIZE + 1}:`, error.message);
            skipped += batch.length;
        } else if (data) {
            data.forEach(d => {
                const isNew = Math.abs(new Date(d.created_at) - new Date(d.updated_at)) < 2000;
                if (isNew) inserted++;
                else updated++;
            });
        }
    }

    const summary = { total: records.length, inserted, updated, skipped };
    console.log(`   –… UCI: ${inserted} nuevos, ${updated} actualizados, ${skipped} errores`);
    return summary;
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// SYNC CIRUGÍAS — SQL Server â†’ Supabase
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
async function syncCirugias(db) {
    console.log('📋 [1/7] Extrayendo cirugías de SALUS...');
    const result = await db.request().query(`
        SELECT TOP 2500
            CAST(A.Data AS DATE) AS Data_Fecha,
            A.idVisita, A.Agenda, A.Agenda_abrv, A.HoraInici, A.HoraFi,
            A.idPaciente, A.nombre, A.telefono1, A.Descrip,
            A.mutua, A.Ausente, A.GrupoAgendas,
            VV.Asistencia AS Asistencia_Salus,
            VV.Motivo_Ausencia,
            COALESCE(
                Q.Doctor,
                P.Nombre,
                A.GrupoAgendas
            ) AS Doctor,
            V.Instrucciones AS Instrucciones_RTF
        FROM _PR_AGENDA_QRY_SENZILL A
        LEFT JOIN dbo.VLISE_Visitas VV WITH (NOLOCK)
            ON A.idVisita = VV.idVisita AND A.idPaciente = VV.IdPaciente
        OUTER APPLY (
            SELECT TOP 1 Q_Sub.Doctor
            FROM _PR_AGENDA_QRY_QUIROFAN Q_Sub
            WHERE A.idPaciente = Q_Sub.idPaciente
              AND CAST(A.Data AS DATE) = CAST(Q_Sub.Data AS DATE)
              AND Q_Sub.Doctor IS NOT NULL
              AND Q_Sub.Doctor NOT LIKE '%RX%'
              AND LEN(LTRIM(RTRIM(Q_Sub.Doctor))) > 0
        ) Q
        LEFT JOIN Visitas Vis ON A.idVisita = Vis.id
        LEFT JOIN Personal P ON Vis.idPersonal = P.id
        OUTER APPLY (
            SELECT TOP 1 Instrucciones
            FROM VLIS_PeticionesPruebas_SERVICIO V_Sub
            WHERE V_Sub.IdPaciente = A.idPaciente
              AND CAST(V_Sub.[Fecha Solicitud] AS DATE) <= CAST(A.Data AS DATE)
              AND V_Sub.Instrucciones IS NOT NULL 
            ORDER BY V_Sub.[Fecha Solicitud] DESC
        ) V
        WHERE (A.Descrip LIKE '(CX)%' OR A.Descrip LIKE '()%')
          AND A.Descrip NOT LIKE '%COLOCACION DE MEDICAM%'
          AND A.Descrip NOT LIKE '%HIERRO%'
          AND A.Descrip NOT LIKE '%SUTURA%'
          AND A.nombre NOT LIKE '%Bloque%'
          AND (
            (A.GrupoAgendas IN (N'QUIRÓFANOS CENTRALES', N'QUIRÓFANOS HdD') AND CAST(A.Data AS DATE) >= DATEADD(DAY, -14, CAST(GETDATE() AS DATE)))
            OR
            (A.GrupoAgendas = N'HEMODINAMIA' AND CAST(A.Data AS DATE) >= '2026-01-01' AND (
                CAST(A.Data AS DATE) >= CAST(GETDATE() AS DATE)
                OR EXISTS (
                    SELECT 1 FROM dbo.TABLEAU_Cirugias tc WITH (NOLOCK)
                    WHERE tc.idvisita = A.idVisita
                      AND tc.Anestesista IS NOT NULL
                      AND LEN(LTRIM(RTRIM(tc.Anestesista))) > 0
                )
            ))
          )
        ORDER BY A.Data DESC
    `);
    console.log(`   📥 ${result.recordset.length} registros extraídos`);

    // Transformar y preparar para upsert
    const records = [];
    const todayIso = new Date().toISOString().split('T')[0];
    const FIELDS_TO_PRESERVE = [
        'status', 'notificado_at', 'documentacion_recibida_at', 'autorizado_at',
        'confirmado_at', 'archivos', 'whatsapp_message_id', 'ultimo_mensaje_at',
        'notas', 'operador', 'telefono',
        'instrucciones_quirofano', 'instrucciones_quirofano_at', 'instrucciones_quirofano_por'
    ];

    const extractSalusTimeHM = (val) => {
        if (!val) return null;
        if (val instanceof Date && !isNaN(val.getTime())) {
            return `${String(val.getUTCHours()).padStart(2, '0')}:${String(val.getUTCMinutes()).padStart(2, '0')}`;
        }
        const m = String(val).match(/(\d{2}):(\d{2})/);
        return m ? `${m[1]}:${m[2]}` : null;
    };

    const computeSalusDurationMin = (hIni, hFin) => {
        if (hIni instanceof Date && hFin instanceof Date && !isNaN(hIni.getTime()) && !isNaN(hFin.getTime())) {
            const diff = Math.round((hFin.getTime() - hIni.getTime()) / 60000);
            if (diff >= 15 && diff <= 720) return diff;
        }
        return 60;
    };

    for (const r of result.recordset) {
        const nombre = r.nombre?.trim();
        if (!nombre || !r.idPaciente) continue;
        const nombreUpper = nombre.toUpperCase();
        if (EXCLUDED_NAME_PREFIXES.some(p => nombreUpper.startsWith(p))) continue;

        const descripcion = r.Descrip || '';
        const excluido = EXCLUDED_MODULES.some(mod => descripcion.toLowerCase().includes(mod.toLowerCase()));
        const phone = normalizePhone(r.telefono1 ? String(r.telefono1) : '');
        const fechaCirugia = formatDate(r.Data_Fecha);
        const rawAus = r.Ausente != null ? String(r.Ausente).trim() : null;
        // En fechas futuras (> hoy), nunca puede estar ya realizada ('0')
        const ausente = (fechaCirugia > todayIso && rawAus === '0') ? null : rawAus;

        const salaQuirofano = String(r.Agenda_abrv || r.Agenda || '').trim() || null;
        const horaInicio = extractSalusTimeHM(r.HoraInici);
        const duracionMinutos = computeSalusDurationMin(r.HoraInici, r.HoraFi);
        const idVisitaSalus = r.idVisita != null && !isNaN(Number(r.idVisita)) ? Number(r.idVisita) : null;

        const asistSalus = r.Asistencia_Salus ? String(r.Asistencia_Salus).trim() : '';
        const motAus = r.Motivo_Ausencia ? String(r.Motivo_Ausencia).trim() : '';
        let motivo = null;
        if (ausente === '1') {
            if (asistSalus && motAus) motivo = `[${asistSalus}] ${motAus}`;
            else if (motAus) motivo = motAus;
            else if (asistSalus) motivo = `[${asistSalus}]`;
        }

        records.push({
            id_paciente: String(r.idPaciente),
            id_visita_salus: idVisitaSalus,
            sala_quirofano: salaQuirofano,
            hora_inicio: horaInicio,
            duracion_minutos: duracionMinutos,
            nombre: normalizeNameForUpsert(nombre),
            fecha_cirugia: fechaCirugia,
            telefono: phone.normalized || '',
            telefono_original: phone.original || '',
            descripcion: descripcion,
            modulo: descripcion,
            obra_social: r.mutua || null,
            ausente,
            motivo,
            status: ausente === '1' ? 'rojo' : 'lila',
            grupo_agendas: r.GrupoAgendas || null,
            medico: r.Doctor || r.GrupoAgendas || null,
            instrucciones: stripRtf(r.Instrucciones_RTF),
            excluido,
        });
    }

    // ── ENRIQUECER CON DNI DESDE SUPABASE ──
    // Fuente 1: asociaciones_cirugias (match por nombre normalizado)
    const dniByName = new Map();
    let dniOffset = 0;
    let hasMoreDni = true;
    while (hasMoreDni) {
        const { data: asocRows } = await supabase
            .from('asociaciones_cirugias')
            .select('nombre_paciente, dni')
            .not('dni', 'is', null)
            .range(dniOffset, dniOffset + 499);

        if (asocRows && asocRows.length > 0) {
            for (const row of asocRows) {
                if (row.dni && row.nombre_paciente) {
                    const key = normalizeNameForUpsert(row.nombre_paciente);
                    if (!dniByName.has(key)) dniByName.set(key, String(row.dni).trim());
                }
            }
            dniOffset += 500;
            hasMoreDni = asocRows.length === 500;
        } else {
            hasMoreDni = false;
        }
    }

    // Fuente 2: deudas_pacientes (match exacto por id_paciente_salus)
    const dniById = new Map();
    const uniqueIds = [...new Set(records.map(r => r.id_paciente))];
    const DNI_BATCH = 200;
    for (let i = 0; i < uniqueIds.length; i += DNI_BATCH) {
        const batch = uniqueIds.slice(i, i + DNI_BATCH);
        const { data: deudasRows } = await supabase
            .from('deudas_pacientes')
            .select('id_paciente_salus, dni')
            .in('id_paciente_salus', batch)
            .not('dni', 'is', null);

        if (deudasRows) {
            for (const row of deudasRows) {
                if (row.dni && row.id_paciente_salus) {
                    dniById.set(row.id_paciente_salus, String(row.dni).trim());
                }
            }
        }
    }

    // Aplicar DNI: prioridad id_paciente (exacto) > nombre (fuzzy)
    let dniMatched = 0;
    for (const record of records) {
        const dniExacto = dniById.get(record.id_paciente);
        const dniPorNombre = dniByName.get(record.nombre);
        record.dni = dniExacto || dniPorNombre || null;
        if (record.dni) dniMatched++;
    }
    console.log(`   🪪 ${dniMatched}/${records.length} cirugías enriquecidas con DNI (${dniByName.size} por nombre, ${dniById.size} por id)`);

    // Filtrar registros con datos completos para upsert
    const validRecords = records.filter(r => r.id_paciente && r.nombre && r.fecha_cirugia);

    // Deduplicar (unir procedimientos del mismo paciente en el mismo día si hay varios registros)
    const deduped = new Map();
    for (const row of validRecords) {
        const key = `${row.id_paciente}|${row.nombre}|${row.fecha_cirugia}`;
        if (deduped.has(key)) {
            const existingRow = deduped.get(key);
            if (row.descripcion && !existingRow.descripcion.includes(row.descripcion)) {
                existingRow.descripcion = `${existingRow.descripcion} + ${row.descripcion}`;
                existingRow.modulo = existingRow.descripcion;
            }
            if (row.medico && row.medico !== 'HEMODINAMIA' && !row.medico.includes('RX') && (!existingRow.medico || existingRow.medico === 'HEMODINAMIA' || existingRow.medico.includes('RX'))) {
                existingRow.medico = row.medico;
            }
        } else {
            deduped.set(key, row);
        }
    }

    const patientIds = [...new Set([...deduped.values()].map(r => r.id_paciente))];

    // â”€â”€ PASO 1: Obtener estados existentes para preservarlos â”€â”€
    // IMPORTANTE: Capturar estados ANTES de cualquier eliminación
    const FIELDS_TO_PRESERVE_QUERY = FIELDS_TO_PRESERVE.join(', ');
    const existingMap = new Map();
    const existingByIdDateMap = new Map();
    const existingByVisitaMap = new Map();

    if (patientIds.length > 0) {
        const FETCH_BATCH = 200;
        for (let i = 0; i < patientIds.length; i += FETCH_BATCH) {
            const batch = patientIds.slice(i, i + FETCH_BATCH);
            const { data: existing } = await supabase
                .from('surgeries')
                .select(`id_paciente, id_visita_salus, fecha_cirugia, nombre, ${FIELDS_TO_PRESERVE_QUERY}`)
                .in('id_paciente', batch);

            if (existing) {
                for (const row of existing) {
                    const normalizedName = normalizeNameForUpsert(row.nombre);
                    const key = `${row.id_paciente}|${normalizedName}|${row.fecha_cirugia}`;
                    const idDateKey = `${row.id_paciente}|${row.fecha_cirugia}`;
                    const preserved = {};
                    for (const f of FIELDS_TO_PRESERVE) {
                        if (row[f] != null) preserved[f] = row[f];
                    }
                    if (Object.keys(preserved).length > 0) {
                        existingMap.set(key, preserved);
                        if (row.id_visita_salus != null) {
                            existingByVisitaMap.set(Number(row.id_visita_salus), preserved);
                        }
                        if (!existingByIdDateMap.has(idDateKey)) {
                            existingByIdDateMap.set(idDateKey, preserved);
                        } else {
                            existingByIdDateMap.set(idDateKey, { ...existingByIdDateMap.get(idDateKey), ...preserved });
                        }
                    }
                }
            }
        }
    }
    console.log(`   🔒 ${existingMap.size} registros con estados a preservar`);

    // â”€â”€ PASO 2: Limpiar registros huérfanos con fechas incorrectas â”€â”€
    // Detectar registros en Supabase cuya fecha NO coincide con SALUS.
    // Estos son restos del bug de timezone (fecha -1 día) o reprogramaciones.
    // Se ELIMINAN directamente. El upsert posterior los recreará con la fecha correcta
    // y los estados se preservan via existingMap.
    if (patientIds.length > 0) {
        // Crear mapa de SALUS: id_paciente+nombre â†’ fecha más reciente
        const salusDateMap = new Map();
        for (const row of deduped.values()) {
            if (row.ausente === '0' || row.ausente === '1') continue;
            const pKey = `${row.id_paciente}|${row.nombre}`;
            const existing = salusDateMap.get(pKey);
            if (!existing || row.fecha_cirugia > existing) {
                salusDateMap.set(pKey, row.fecha_cirugia);
            }
        }

        const FETCH_BATCH = 200;
        let cleaned = 0;
        for (let i = 0; i < patientIds.length; i += FETCH_BATCH) {
            const batch = patientIds.slice(i, i + FETCH_BATCH);
            const { data: existing } = await supabase
                .from('surgeries')
                .select('id, id_paciente, nombre, fecha_cirugia, ausente')
                .in('id_paciente', batch)
                .is('ausente', null);

            if (existing) {
                for (const row of existing) {
                    const pKey = `${row.id_paciente}|${normalizeNameForUpsert(row.nombre)}`;
                    const salusDate = salusDateMap.get(pKey);
                    if (salusDate && row.fecha_cirugia !== salusDate) {
                        // La fecha en Supabase no coincide con SALUS â†’ eliminar el registro obsoleto
                        // El upsert posterior creará el registro con la fecha correcta
                        console.log(`   🖑ï¸ Eliminando obsoleto: ${row.nombre} ${row.fecha_cirugia} (correcto: ${salusDate})`);
                        const { error: delErr } = await supabase
                            .from('surgeries')
                            .delete()
                            .eq('id', row.id);
                        if (!delErr) {
                            cleaned++;
                            // Mover los estados preservados a la key con fecha correcta
                            const oldKey = `${row.id_paciente}|${normalizeNameForUpsert(row.nombre)}|${row.fecha_cirugia}`;
                            const newKey = `${row.id_paciente}|${normalizeNameForUpsert(row.nombre)}|${salusDate}`;
                            const preserved = existingMap.get(oldKey);
                            if (preserved && !existingMap.has(newKey)) {
                                existingMap.set(newKey, preserved);
                            }
                        } else {
                            console.error(`   âŒ Error eliminando ${row.nombre}:`, delErr.message);
                        }
                    }
                }
            }
        }
        if (cleaned > 0) console.log(`   🧹 ${cleaned} registros obsoletos eliminados`);
    }


    // Limpiar filas duplicadas del mismo id_paciente + fecha_cirugia cuyo nombre fue editado en SALUS
    if (patientIds.length > 0) {
        const salusNameByIdDate = new Map();
        for (const row of deduped.values()) {
            salusNameByIdDate.set(`${row.id_paciente}|${row.fecha_cirugia}`, row.nombre);
        }
        const FETCH_BATCH = 200;
        let renamedCleaned = 0;
        for (let i = 0; i < patientIds.length; i += FETCH_BATCH) {
            const batch = patientIds.slice(i, i + FETCH_BATCH);
            const { data: existing } = await supabase
                .from('surgeries')
                .select('id, id_paciente, nombre, fecha_cirugia')
                .in('id_paciente', batch);
            if (existing) {
                for (const row of existing) {
                    const normRowName = normalizeNameForUpsert(row.nombre);
                    const idDateKey = `${row.id_paciente}|${row.fecha_cirugia}`;
                    const canonicalName = salusNameByIdDate.get(idDateKey);
                    if (canonicalName && normRowName !== canonicalName && !/\(\d+\)$/.test(row.nombre || '')) {
                        const { error: delErr } = await supabase.from('surgeries').delete().eq('id', row.id);
                        if (!delErr) renamedCleaned++;
                    }
                }
            }
        }
        if (renamedCleaned > 0) console.log(`   🧹 ${renamedCleaned} duplicados por edición de nombre eliminados`);
    }

    // Limpiar filas obsoletas con el mismo id_visita_salus pero distinta fecha/nombre
    // (evita error 23505 en idx_surgeries_id_visita_salus_unique cuando una visita cambia de día o cruza medianoche)
    const canonicalByVisita = new Map();
    for (const row of deduped.values()) {
        if (row.id_visita_salus != null) {
            canonicalByVisita.set(Number(row.id_visita_salus), `${row.id_paciente}|${row.nombre}|${row.fecha_cirugia}`);
        }
    }
    const visitaIds = [...canonicalByVisita.keys()];
    if (visitaIds.length > 0) {
        const V_BATCH = 200;
        let visitaMovedCleaned = 0;
        for (let i = 0; i < visitaIds.length; i += V_BATCH) {
            const batch = visitaIds.slice(i, i + V_BATCH);
            const { data: existingV } = await supabase
                .from('surgeries')
                .select('id, id_visita_salus, id_paciente, nombre, fecha_cirugia')
                .in('id_visita_salus', batch);
            if (existingV) {
                for (const row of existingV) {
                    const expectedKey = canonicalByVisita.get(Number(row.id_visita_salus));
                    const actualKey = `${row.id_paciente}|${normalizeNameForUpsert(row.nombre)}|${row.fecha_cirugia}`;
                    if (expectedKey && actualKey !== expectedKey) {
                        const { error: delErr } = await supabase.from('surgeries').delete().eq('id', row.id);
                        if (!delErr) visitaMovedCleaned++;
                    }
                }
            }
        }
        if (visitaMovedCleaned > 0) console.log(`   🧹 ${visitaMovedCleaned} visitas reprogramadas/movidas de fecha limpiadas (anti-23505)`);
    }

    // Upsert en lotes
    let inserted = 0, updated = 0, skipped = 0;
    const uniqueRows = [...deduped.values()];
    const BATCH = 50;

    for (let i = 0; i < uniqueRows.length; i += BATCH) {
        const batch = uniqueRows.slice(i, i + BATCH).map(row => {
            const key = `${row.id_paciente}|${row.nombre}|${row.fecha_cirugia}`;
            const idDateKey = `${row.id_paciente}|${row.fecha_cirugia}`;
            const preserved = (row.id_visita_salus != null ? existingByVisitaMap.get(Number(row.id_visita_salus)) : null)
                || existingMap.get(key)
                || existingByIdDateMap.get(idDateKey);
            return preserved ? { ...row, ...preserved } : row;
        });

        const { data, error } = await supabase
            .from('surgeries')
            .upsert(batch, { onConflict: 'id_paciente,nombre,fecha_cirugia', ignoreDuplicates: false })
            .select('id, created_at, updated_at');

        if (error) {
            console.error('   âŒ Batch error:', error.message);
            skipped += batch.length;
        } else if (data) {
            data.forEach(d => {
                d.created_at === d.updated_at ? inserted++ : updated++;
            });
        }
    }

    const summary = { total: result.recordset.length, inserted, updated, skipped };
    console.log(`   –… Cirugías: ${inserted} nuevos, ${updated} actualizados, ${skipped} errores`);
    return summary;
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// SYNC PRESUPUESTOS — SQL Server â†’ Supabase
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
async function syncPresupuestos(db, fastSync = false) {
    console.log(`💰 [2/7] Extrayendo presupuestos de SALUS... (fastSync: ${fastSync})`);
    const dateFilter = fastSync ? "fecha >= DATEADD(DAY, -30, CAST(GETDATE() AS DATE))" : "fecha >= '2026-01-01'";
    const result = await db.request().query(`
        SELECT idPresupuesto, idPaciente, Paciente, NHC, fecha, Observaciones,
               idArticulo, descripcion, cantidad, importeUnitario,
               [Importe Total Linea], [Importe Cobrado], Aceptado,
               FechaCaducidad, Presup_descripcion
        FROM VLISE_Presupuestos
        WHERE ${dateFilter}
    `);
    console.log(`   📥 ${result.recordset.length} filas extraídas`);

    // Agrupar por idPresupuesto
    const grouped = {};
    let skippedNoPatient = 0;

    for (const r of result.recordset) {
        if (!r.idPaciente) { skippedNoPatient++; continue; }
        if (!r.idPresupuesto) continue;

        const budgetKey = String(r.idPresupuesto);
        if (!grouped[budgetKey]) {
            grouped[budgetKey] = {
                id_presupuesto: parseInt(budgetKey, 10),
                id_paciente: String(r.idPaciente).trim(),
                nhc: r.NHC ? String(r.NHC).trim() : null,
                paciente: r.Paciente?.trim() || null,
                fecha: formatDate(r.fecha),
                observaciones: r.Observaciones?.trim() || null,
                aceptado: r.Aceptado ? String(r.Aceptado).trim().toLowerCase() : null,
                fecha_caducidad: formatDate(r.FechaCaducidad),
                presup_descripcion: r.Presup_descripcion?.trim() || null,
                items: [],
                lineCounter: 0,
            };
        }
        grouped[budgetKey].lineCounter++;
        grouped[budgetKey].items.push({
            id_presupuesto: parseInt(budgetKey, 10),
            linea: grouped[budgetKey].lineCounter,
            id_articulo: r.idArticulo ? String(r.idArticulo).trim() : `ITEM_${grouped[budgetKey].lineCounter}`,
            descripcion: r.descripcion?.trim() || null,
            cantidad: r.cantidad || 1,
            importe_unitario: Number(r.importeUnitario) || 0,
            importe_total: Number(r['Importe Total Linea']) || 0,
            importe_cobrado: Number(r['Importe Cobrado']) || 0,
        });
    }

    const presupuestos = Object.values(grouped).map(p => ({
        ...p,
        total_items: p.items.length,
        importe_total: p.items.reduce((s, i) => s + i.importe_total, 0),
        importe_cobrado: p.items.reduce((s, i) => s + i.importe_cobrado, 0),
    }));

    console.log(`   📦 ${presupuestos.length} presupuestos agrupados`);

    // Upsert cabeceras en lotes
    let insertedHeaders = 0;
    const BATCH = 500;
    for (let i = 0; i < presupuestos.length; i += BATCH) {
        const batch = presupuestos.slice(i, i + BATCH).map(({ items, lineCounter, ...header }) => header);
        const { data, error } = await supabase
            .from('presupuestos')
            .upsert(batch, { onConflict: 'id_presupuesto', ignoreDuplicates: false })
            .select('id_presupuesto');
        if (!error && data) insertedHeaders += data.length;
        else if (error) console.error('   â Œ Presupuesto header error:', error.message);
    }

    // Upsert ítems: limpiar y reinsertar
    let insertedItems = 0;
    const budgetIds = presupuestos.map(p => p.id_presupuesto);

    if (budgetIds.length > 0) {
        // Borrar ítems existentes para los presupuestos que se actualizan
        for (let i = 0; i < budgetIds.length; i += BATCH) {
            const batchIds = budgetIds.slice(i, i + BATCH);
            await supabase.from('presupuesto_items').delete().in('id_presupuesto', batchIds);
        }

        // Insertar todos los ítems
        const allItems = presupuestos.flatMap(p => p.items);
        for (let i = 0; i < allItems.length; i += BATCH) {
            const batch = allItems.slice(i, i + BATCH);
            const { data, error } = await supabase.from('presupuesto_items').insert(batch).select('id');
            if (!error && data) insertedItems += data.length;
            else if (error) console.error('   âŒ Presupuesto items error:', error.message);
        }
    }

    const summary = { total: result.recordset.length, presupuestos: presupuestos.length, headers: insertedHeaders, items: insertedItems, skippedNoPatient };
    console.log(`   –… Presupuestos: ${insertedHeaders} cabeceras, ${insertedItems} ítems`);
    return summary;
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// SYNC DEUDAS — SQL Server â†’ Supabase
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
async function syncDeudas(db, fastSync = false) {
    const syncStartTime = new Date().toISOString();
    console.log(`📊 [3/7] Extrayendo deudas de SALUS... (fastSync: ${fastSync})`);
    const req = db.request();
    req.timeout = 120000;
    const dateFilter = fastSync ? "T.[Fecha albaran] >= DATEADD(DAY, -30, CAST(GETDATE() AS DATE))" : "T.[Fecha albaran] >= '2025-05-01'";
    const result = await req.query(`
        SELECT
            T.[Fecha albaran], T.Paciente, T.Paciente_NHC, T.Paciente_NIF,
            T.Tarifa, T.Concepto, T.[Numero folio], T.[Cobrado linea],
            T.[Deuda linea], T.[Núm.Admisión], T.HOSP_Habitacion
        FROM [TABLEAU_Detalle de ventas Facturadas con Gastos y Honorarios] AS T
        WHERE T.Tarifa LIKE '042%'
          AND T.[Deuda linea] > 0
          AND T.Paciente IS NOT NULL
          AND ${dateFilter}
    `);
    console.log(`   📥 ${result.recordset.length} filas brutas extraídas`);

    // Filtrar folios B 00028 en JS para evitar bloqueo en vista de SALUS
    const matchingRows = result.recordset.filter(r => {
        const folio = r['Numero folio'] ? String(r['Numero folio']).trim() : '';
        return folio.startsWith('B 00028');
    });

    // Lookup teléfonos y mutua en VIS_Pacientes para solo los NHCs únicos
    const uniqueNhcs = [...new Set(matchingRows.map(r => r.Paciente_NHC ? String(r.Paciente_NHC).trim() : null).filter(Boolean))];
    const pacienteInfoMap = new Map();
    if (uniqueNhcs.length > 0) {
        const nhcList = uniqueNhcs.map(n => `'${n}'`).join(',');
        const pRes = await db.request().query(`
            SELECT NHC, telefono1, email, mutua
            FROM VIS_Pacientes
            WHERE NHC IN (${nhcList})
        `);
        for (const p of pRes.recordset) {
            const nhc = String(p.NHC).trim();
            const phone = normalizePhone(p.telefono1 ? String(p.telefono1) : '');
            pacienteInfoMap.set(nhc, {
                telefono: phone.normalized || '',
                telefono_original: phone.original || '',
                email: p.email ? String(p.email).trim() : null,
                mutua: p.mutua ? String(p.mutua).trim() : null,
            });
        }
    }

    // Agrupar por folio
    const facturasMap = new Map();
    for (const r of matchingRows) {
        const nhc = r.Paciente_NHC ? String(r.Paciente_NHC).trim() : '';
        const folio = r['Numero folio'] ? String(r['Numero folio']).trim() : '';
        if (!nhc || !folio) continue;

        const deuda = Number(r['Deuda linea']) || 0;
        const cobrado = Number(r['Cobrado linea']) || 0;

        const lineItem = {
            tarifa: String(r.Tarifa || '').trim(),
            concepto: String(r.Concepto || '').trim(),
            deuda, cobrado,
            fecha_albaran: formatDate(r['Fecha albaran']) || '',
            habitacion: String(r.HOSP_Habitacion || '').trim(),
            nAdmision: String(r['Núm.Admisión'] || '').trim(),
        };

        if (!facturasMap.has(folio)) {
            const info = pacienteInfoMap.get(nhc) || {};
            const tel = info.telefono || '';
            const telValido = tel.length === 13 && tel.startsWith('549');

            const dni = r.Paciente_NIF ? String(r.Paciente_NIF).trim() : null;
            facturasMap.set(folio, {
                nombre: r.Paciente, nhc, dni, folio, codigo: folio,
                telefono: tel, telefono_invalido: !telValido && tel !== '',
                obra_social: info.mutua || null,
                pendiente: deuda, cobrado, total: deuda + cobrado,
                lineas: [lineItem],
            });
        } else {
            const ex = facturasMap.get(folio);
            ex.pendiente += deuda;
            ex.cobrado += cobrado;
            ex.total += deuda + cobrado;
            ex.lineas.push(lineItem);
        }
    }

    // Filtrar facturas con deuda > $1
    const registros = [...facturasMap.values()].filter(f => f.pendiente > 1);
    console.log(`   📦 ${registros.length} facturas con deuda > $1`);

    // Procesar cada paciente (agrupado por NHC)
    const porNhc = {};
    for (const r of registros) {
        if (!porNhc[r.nhc]) {
            porNhc[r.nhc] = { nombre: r.nombre, dni: r.dni, obra_social: r.obra_social, facturas: [], telefono: r.telefono, telefono_invalido: r.telefono_invalido };
        } else if (!porNhc[r.nhc].telefono && r.telefono) {
            porNhc[r.nhc].telefono = r.telefono;
            porNhc[r.nhc].telefono_invalido = r.telefono_invalido;
        }
        porNhc[r.nhc].facturas.push(r);
    }

    // Prefetch de Supabase: pacientes existentes
    const nhcsToQuery = Object.keys(porNhc);
    const { data: existPacientes } = await supabase
        .from('deudas_pacientes')
        .select('id, nhc, telefono, categoria')
        .in('nhc', nhcsToQuery);
    const existPacientesMap = new Map((existPacientes || []).map(p => [p.nhc, p]));

    let pacientesNuevos = 0, pacientesActualizados = 0, filasImportadas = 0;
    const facturasToUpsert = [];

    for (const [nhc, grupo] of Object.entries(porNhc)) {
        const deudaTotal = grupo.facturas.reduce((s, f) => s + f.pendiente, 0);

        // Fecha más reciente
        let fechaMasReciente = null;
        for (const f of grupo.facturas) {
            for (const l of f.lineas) {
                if (l.fecha_albaran) {
                    const d = new Date(l.fecha_albaran);
                    if (!isNaN(d.getTime()) && (!fechaMasReciente || d > fechaMasReciente)) fechaMasReciente = d;
                }
            }
        }

        const existente = existPacientesMap.get(nhc);
        let pacienteId;
        if (existente) {
            const upd = {
                nombre: grupo.nombre,
                dni: grupo.dni || null,
                obra_social: grupo.obra_social || null,
                deuda_total: deudaTotal,
                cantidad_facturas: grupo.facturas.length,
                fecha_ultima_factura: fechaMasReciente?.toISOString() || null,
                updated_at: new Date().toISOString(),
            };

            let reactivado = false;
            if (existente.categoria === 'deuda_cancelada' && deudaTotal > 0) {
                upd.categoria = 'sin_gestionar';
                upd.deuda_cancelada_at = null;
                upd.deuda_cancelada_por = null;
                reactivado = true;
            }

            if (!existente.telefono && grupo.telefono) {
                upd.telefono = grupo.telefono;
                upd.telefono_invalido = grupo.telefono_invalido;
            }
            await supabase.from('deudas_pacientes').update(upd).eq('id', existente.id);
            pacienteId = existente.id;
            pacientesActualizados++;

            if (reactivado) {
                await supabase.from('deudas_seguimiento').insert({
                    paciente_id: existente.id,
                    usuario: 'Sistema',
                    descripcion: '⚠️ Paciente reingresa a gestión por nueva deuda sincronizada desde SALUS.',
                    tipo: 'cambio_categoria',
                });
            }
        } else {
            const { data: nuevo } = await supabase
                .from('deudas_pacientes')
                .insert({
                    nhc, nombre: grupo.nombre, dni: grupo.dni || null,
                    obra_social: grupo.obra_social || null,
                    deuda_total: deudaTotal,
                    cantidad_facturas: grupo.facturas.length,
                    telefono: grupo.telefono || null,
                    telefono_invalido: grupo.telefono_invalido || false,
                    fecha_ultima_factura: fechaMasReciente?.toISOString() || null,
                })
                .select('id').single();
            pacienteId = nuevo?.id;
            if (pacienteId) pacientesNuevos++;
        }

        // Preparar líneas de factura para batch upsert
        if (pacienteId) {
            for (const f of grupo.facturas) {
                for (let i = 0; i < f.lineas.length; i++) {
                    const linea = f.lineas[i];
                    const cod = f.lineas.length > 1 ? `${f.codigo}::${i}` : f.codigo;
                    facturasToUpsert.push({
                        paciente_id: pacienteId,
                        codigo: cod,
                        documento: f.folio, folio: f.folio,
                        total: (linea.deuda || 0) + (linea.cobrado || 0),
                        cobrado: linea.cobrado || 0,
                        pendiente: linea.deuda || 0,
                        servicio: linea.tarifa || null,
                        responsable: linea.concepto || null,
                        n_admision: linea.nAdmision || null,
                        fecha_hospitalizacion: linea.fecha_albaran || null,
                        tipo_hospitalizacion: linea.habitacion || null,
                        updated_at: new Date().toISOString(),
                    });
                }
            }
        }
    }

    // Batch upsert facturas (lotes de 500)
    const BATCH_FACTURAS = 500;
    for (let i = 0; i < facturasToUpsert.length; i += BATCH_FACTURAS) {
        const batch = facturasToUpsert.slice(i, i + BATCH_FACTURAS);
        const { error } = await supabase.from('deudas_facturas').upsert(batch, { onConflict: 'codigo' });
        if (!error) filasImportadas += batch.length;
        else console.error('Error upserting facturas batch:', error.message);
    }

    // ==========================================
    // LIMPIEZA DE FACTURAS PAGADAS/ANULADAS
    // ==========================================
    const cutoffDate = fastSync
        ? new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
        : new Date('2025-05-01T00:00:00Z');

    const { data: facturasHuerfanas } = await supabase
        .from('deudas_facturas')
        .select('id, paciente_id, fecha_hospitalizacion')
        .lt('updated_at', syncStartTime)
        .gt('pendiente', 0);

    let facturasLimpiadas = 0;
    if (facturasHuerfanas && facturasHuerfanas.length > 0) {
        const idsALimpiar = [];
        const pacientesAfectados = new Set();

        for (const f of facturasHuerfanas) {
            let entraEnRango = false;
            if (f.fecha_hospitalizacion) {
                const d = new Date(f.fecha_hospitalizacion);
                if (!isNaN(d.getTime()) && d >= cutoffDate) {
                    entraEnRango = true;
                }
            } else {
                if (!fastSync) entraEnRango = true;
            }

            if (entraEnRango) {
                idsALimpiar.push(f.id);
                pacientesAfectados.add(f.paciente_id);
            }
        }

        if (idsALimpiar.length > 0) {
            console.log(`   🧹 Limpiando ${idsALimpiar.length} facturas que ya no tienen deuda en SALUS...`);

            for (let i = 0; i < idsALimpiar.length; i += 500) {
                const batch = idsALimpiar.slice(i, i + 500);
                await supabase
                    .from('deudas_facturas')
                    .update({ pendiente: 0, updated_at: new Date().toISOString() })
                    .in('id', batch);
            }

            facturasLimpiadas = idsALimpiar.length;

            for (const pid of pacientesAfectados) {
                // 1. Obtener deuda anterior para el registro
                const { data: pacienteViejo } = await supabase
                    .from('deudas_pacientes')
                    .select('deuda_total, categoria')
                    .eq('id', pid)
                    .single();

                // 2. Calcular nueva deuda
                const { data: facturasActivas } = await supabase
                    .from('deudas_facturas')
                    .select('pendiente')
                    .eq('paciente_id', pid)
                    .gt('pendiente', 0);

                const nuevaDeudaTotal = (facturasActivas || []).reduce((s, f) => s + f.pendiente, 0);
                const nuevaCantidad = (facturasActivas || []).length;

                if (nuevaDeudaTotal === 0 && pacienteViejo && pacienteViejo.categoria !== 'deuda_cancelada') {
                    // Borrar al paciente si ya no tiene deuda en SALUS (excepto canceladas)
                    const [{ count: planesCount }, { count: segCount }] = await Promise.all([
                        supabase.from('deudas_planes_pago').select('id', { count: 'exact', head: true }).eq('paciente_id', pid),
                        supabase.from('deudas_seguimiento').select('id', { count: 'exact', head: true }).eq('paciente_id', pid),
                    ]);
                    const fueGestionado = pacienteViejo.categoria !== 'sin_gestionar' || (planesCount || 0) > 0 || (segCount || 0) > 0;
                    if (fueGestionado) {
                        await supabase.from('deudas_pacientes').update({
                            categoria: 'deuda_cancelada',
                            deuda_cancelada_at: new Date().toISOString(),
                            deuda_cancelada_por: 'SALUS Sync (Saldo $0)',
                            updated_at: new Date().toISOString(),
                        }).eq('id', pid);
                        await supabase.from('deudas_seguimiento').insert({
                            paciente_id: pid,
                            usuario: 'Sistema',
                            descripcion: '✅ Saldo en SALUS llegó a $0 tras pagos/cuotas. Se preserva el paciente e historial como Deuda Cancelada.',
                            tipo: 'cambio_categoria',
                        });
                        continue;
                    }
                    await supabase.from('deudas_pacientes').delete().eq('id', pid);
                    continue;
                }

                if (nuevaDeudaTotal === 0 && pacienteViejo && pacienteViejo.categoria === 'deuda_cancelada') {
                    // Preservar el monto histórico de la deuda cancelada cuando las facturas pasan a saldo 0 en SALUS
                    continue;
                }

                // Si aún queda deuda parcial, actualizar montos y registrar reducción
                const updPaciente = {
                    deuda_total: nuevaDeudaTotal,
                    cantidad_facturas: nuevaCantidad,
                    updated_at: new Date().toISOString()
                };

                const viejaDeuda = pacienteViejo?.deuda_total || 0;
                if (viejaDeuda > nuevaDeudaTotal) {
                    const reduccion = viejaDeuda - nuevaDeudaTotal;
                    const formateado = reduccion.toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
                    await supabase.from('deudas_seguimiento').insert({
                        paciente_id: pid,
                        usuario: 'Sistema',
                        descripcion: `📉 Reducción parcial en SALUS. Se descontaron $${formateado} de facturas pagadas.`,
                        tipo: 'nota',
                    });
                }

                await supabase.from('deudas_pacientes').update(updPaciente).eq('id', pid);
            }
            console.log(`   ✨ Limpieza OK: ${pacientesAfectados.size} pacientes recalculados.`);
        }
    }

    // Registrar importación
    await supabase.from('deudas_importaciones').insert({
        archivo_nombre: 'SALUS Sync Automático',
        total_filas: result.recordset.length,
        filas_importadas: filasImportadas,
        filas_ignoradas: result.recordset.length - filasImportadas,
        pacientes_nuevos: pacientesNuevos,
        pacientes_actualizados: pacientesActualizados,
        usuario: 'SALUS Sync',
    });

    const summary = { total: result.recordset.length, pacientesNuevos, pacientesActualizados, filasImportadas };
    console.log(`   –… Deudas: ${pacientesNuevos} nuevos, ${pacientesActualizados} actualizados, ${filasImportadas} líneas`);
    return summary;
}

// ═══════════════════════════════════════════════════
// SYNC COBROS — SQL Server -> Supabase (BATCH)
// ═══════════════════════════════════════════════════
async function syncCobros(db, fastSync = false) {
    console.log(`💰 [3b/10] Extrayendo cobros de SALUS... (fastSync: ${fastSync})`);
    const req = db.request();
    req.timeout = 300000;
    const dateFilter = fastSync ? "t.[FechaCobro] >= DATEADD(DAY, -30, CAST(GETDATE() AS DATE))" : "t.[FechaCobro] >= '2025-01-01'";
    const result = await req.query(`
        SELECT t.[IdCobro], t.[nombre], t.[nombreFiscal], t.[NIF], t.[descripcion],
               t.[importe2], t.[comentario],
               CONVERT(VARCHAR(10), t.[fecha], 103) AS [fecha],
               t.[FechaCobro], t.[Entidad_telefono1], t.[Centro_Nombre],
               t.[Paciente], t.[Paciente_NHC], t.[FormaPago], t.[Caja],
               t.[Clasificacion], t.[UsuarioCobro],
               v.[idTipoCobro],
               ISNULL(u.[TotalUsado], 0) AS [TotalUsado],
               ISNULL(reint.[TotalReintegrado], 0) AS [TotalReintegrado]
          FROM [SALUS].[dbo].[PR_COBROS_QRY] AS t
          LEFT JOIN [SALUS].[dbo].[VLISE_Cobros] AS v ON v.[idCobro] = t.[IdCobro]
          LEFT JOIN (
              SELECT [idcobroOrigenaCuenta], SUM([ImporteCobro]) AS [TotalUsado]
              FROM [SALUS].[dbo].[VLISE_Cobros]
              WHERE [idTipoCobro] = 3 AND [idcobroOrigenaCuenta] IS NOT NULL
              GROUP BY [idcobroOrigenaCuenta]
          ) AS u ON u.[idcobroOrigenaCuenta] = t.[IdCobro]
          LEFT JOIN (
              SELECT [idcobroOrigenaCuenta], SUM(ABS([ImporteCobro])) AS [TotalReintegrado]
              FROM [SALUS].[dbo].[VLISE_Cobros]
              WHERE [idTipoCobro] = 2 AND [ImporteCobro] < 0 AND [idcobroOrigenaCuenta] IS NOT NULL
              GROUP BY [idcobroOrigenaCuenta]
          ) AS reint ON reint.[idcobroOrigenaCuenta] = t.[IdCobro]
          WHERE ${dateFilter}
          ORDER BY t.[fecha] DESC
    `);
    console.log('   ' + result.recordset.length + ' cobros extraidos');

    // Prefetch: NHC -> paciente_id (una sola query)
    const { data: allPacientes } = await supabase
        .from('deudas_pacientes').select('id, nhc');
    const nhcMap = {};
    for (const p of (allPacientes || [])) nhcMap[p.nhc] = p.id;

    // Preparar registros y acumular totales por NHC
    const porNhc = {};
    const rows = [];
    const now = new Date().toISOString();

    for (const r of result.recordset) {
        const nhc = r.Paciente_NHC ? String(r.Paciente_NHC).trim() : '';
        const idCobro = r.IdCobro ? String(r.IdCobro).trim() : '';
        if (!nhc || !idCobro) continue;

        const importe = Number(r.importe2) || 0;
        if (importe <= 0) continue;

        let fechaParsed = null;
        if (r.fecha) {
            const parts = String(r.fecha).split('/');
            if (parts.length === 3) fechaParsed = parts[2] + '-' + parts[1] + '-' + parts[0];
        }

        const pacienteId = nhcMap[nhc] || null;
        if (!porNhc[nhc]) porNhc[nhc] = { pacienteId, total: 0, count: 0 };
        porNhc[nhc].total += importe;
        porNhc[nhc].count++;

        const isDepositoSinImputar = Number(r.idTipoCobro) === 2
            && Number(r.TotalUsado || 0) === 0
            && Number(r.TotalReintegrado || 0) === 0;
        const baseClasif = (r.Clasificacion || 'DEPOSITO').trim();
        const clasificacion = isDepositoSinImputar
            ? `${baseClasif} [SIN_IMPUTAR]`
            : (r.Clasificacion || null);

        rows.push({
            paciente_id: pacienteId, nhc, id_cobro: idCobro,
            nombre: r.nombre || null, nombre_fiscal: r.nombreFiscal || null,
            nif: r.NIF || null, descripcion: r.descripcion || null, importe,
            comentario: r.comentario || null, fecha: fechaParsed,
            fecha_cobro: r.FechaCobro || null, telefono: r.Entidad_telefono1 || null,
            centro: r.Centro_Nombre || null, paciente_nombre: r.Paciente || null,
            forma_pago: r.FormaPago || null, caja: r.Caja || null,
            clasificacion, usuario_cobro: r.UsuarioCobro || null,
            updated_at: now,
        });
    }

    // Batch upsert en lotes de 500
    const BATCH = 500;
    let cobrosUpserted = 0;
    for (let i = 0; i < rows.length; i += BATCH) {
        const batch = rows.slice(i, i + BATCH);
        const { error } = await supabase.from('deudas_cobros')
            .upsert(batch, { onConflict: 'id_cobro' });
        if (!error) cobrosUpserted += batch.length;
        else console.error('   Error batch cobros ' + i + ': ' + error.message);
    }
    console.log('   ' + cobrosUpserted + '/' + rows.length + ' cobros upserted en ' + Math.ceil(rows.length / BATCH) + ' batches');

    // Actualizar totales por paciente
    let pacientesActualizados = 0;
    for (const [nhc, data] of Object.entries(porNhc)) {
        if (!data.pacienteId) continue;
        await supabase.from('deudas_pacientes').update({
            total_cobros: data.total, cantidad_cobros: data.count,
            updated_at: now,
        }).eq('id', data.pacienteId);
        pacientesActualizados++;
    }

    console.log('   Cobros OK: ' + pacientesActualizados + ' pacientes actualizados');
    return { total: result.recordset.length, cobrosUpserted, pacientesActualizados };
}

// ═══════════════════════════════════════════════════
// SYNC NOTAS DE CREDITO — SQL Server -> Supabase (BATCH)
// ═══════════════════════════════════════════════════
async function syncNotasCredito(db, fastSync = false) {
    console.log(`📝 [3c/10] Extrayendo notas de credito de SALUS... (fastSync: ${fastSync})`);
    const req = db.request();
    req.timeout = 300000;
    const dateFilter = fastSync ? "t.[fecha] >= DATEADD(DAY, -30, CAST(GETDATE() AS DATE))" : "t.[fecha] >= '2025-01-01'";
    const result = await req.query(`
        WITH FacturasUnicas AS (
            SELECT t.[id], t.[fecha] AS FechaOriginal,
                   CONVERT(VARCHAR(10), t.[fecha], 103) AS [fecha],
                   t.[Paciente_Nombre], t.[Paciente_NHC], t.[descripcion],
                   t.[idPaciente], t.[Centro_Alias], t.[Paciente_NIF], t.[NombreSerie],
                   CAST(ABS(t.[ImporteTotal]) AS FLOAT) AS [ImporteTotal],
                   ROW_NUMBER() OVER(PARTITION BY t.[id] ORDER BY t.[fecha] DESC) AS NumeroDeFila
              FROM [SALUS].[dbo].[PR_FACTURAS_QRY] AS t
              WHERE ${dateFilter}
                AND t.[NombreSerie] LIKE '%Nota Cr%dito%'
                AND t.[Paciente_Nombre] IS NOT NULL
        )
        SELECT [id],[fecha],[Paciente_Nombre],[Paciente_NHC],[descripcion],
               [idPaciente],[Centro_Alias],[Paciente_NIF],[NombreSerie],[ImporteTotal]
          FROM FacturasUnicas WHERE NumeroDeFila = 1
          ORDER BY FechaOriginal DESC
    `);
    console.log('   ' + result.recordset.length + ' notas de credito extraidas');

    // Prefetch: NHC -> paciente_id
    const { data: allPacientes } = await supabase
        .from('deudas_pacientes').select('id, nhc');
    const nhcMap = {};
    for (const p of (allPacientes || [])) nhcMap[p.nhc] = p.id;

    const porNhc = {};
    const rows = [];
    const now = new Date().toISOString();

    for (const r of result.recordset) {
        const nhc = r.Paciente_NHC ? String(r.Paciente_NHC).trim() : '';
        const idFactura = r.id ? String(r.id).trim() : '';
        if (!nhc || !idFactura) continue;

        const importe = Number(r.ImporteTotal) || 0;
        if (importe <= 0) continue;

        let fechaParsed = null;
        if (r.fecha) {
            const parts = String(r.fecha).split('/');
            if (parts.length === 3) fechaParsed = parts[2] + '-' + parts[1] + '-' + parts[0];
        }

        const pacienteId = nhcMap[nhc] || null;
        if (!porNhc[nhc]) porNhc[nhc] = { pacienteId, total: 0, count: 0 };
        porNhc[nhc].total += importe;
        porNhc[nhc].count++;

        rows.push({
            paciente_id: pacienteId, nhc, id_factura: idFactura,
            fecha: fechaParsed, paciente_nombre: r.Paciente_Nombre || null,
            descripcion: r.descripcion || null,
            id_paciente_salus: r.idPaciente ? String(r.idPaciente) : null,
            centro: r.Centro_Alias || null, nif: r.Paciente_NIF || null,
            nombre_serie: r.NombreSerie || null, importe_total: importe,
            updated_at: now,
        });
    }

    // Batch upsert en lotes de 500
    const BATCH = 500;
    let ncUpserted = 0;
    for (let i = 0; i < rows.length; i += BATCH) {
        const batch = rows.slice(i, i + BATCH);
        const { error } = await supabase.from('deudas_notas_credito')
            .upsert(batch, { onConflict: 'id_factura' });
        if (!error) ncUpserted += batch.length;
        else console.error('   Error batch NC ' + i + ': ' + error.message);
    }
    console.log('   ' + ncUpserted + '/' + rows.length + ' NC upserted en ' + Math.ceil(rows.length / BATCH) + ' batches');

    // Actualizar totales por paciente
    let pacientesActualizados = 0;
    for (const [nhc, data] of Object.entries(porNhc)) {
        if (!data.pacienteId) continue;
        await supabase.from('deudas_pacientes').update({
            total_notas_credito: data.total, cantidad_notas_credito: data.count,
            updated_at: now,
        }).eq('id', data.pacienteId);
        pacientesActualizados++;
    }

    console.log('   NC OK: ' + pacientesActualizados + ' pacientes actualizados');
    return { total: result.recordset.length, ncUpserted, pacientesActualizados };
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// SYNC ALTAS ADMINISTRATIVAS — SQL Server â†’ Supabase
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
async function syncAltasAdministrativas(db, fastSync = false) {
    console.log(`📋 [4/7] Extrayendo altas administrativas de SALUS... (fastSync: ${fastSync})`);

    const daysBack = fastSync ? 45 : 90;
    const openIngresoFilter = fastSync
        ? "TA.[Fecha ingreso] >= DATEADD(DAY, -60, CAST(GETDATE() AS DATE))"
        : "TA.[Fecha ingreso] >= '2025-01-01'";

    const result = await db.request().query(`
        SELECT 
            TA.[Número admisión],
            TA.[Fecha ingreso],
            CAST(TA.[Fecha alta] AS DATE) AS [Fecha alta],
            TA.[Paciente],
            TA.[Cliente],
            TA.[Especialidad],
            TA.[Proceso],
            TA.[Doctor],
            TA.[Motivo de alta],
            TA.[Control ADM finalizado],
            P.Nombre AS [Operador],
            (
                SELECT STUFF((
                    SELECT CHAR(13) + CHAR(10) + '---' + CHAR(13) + CHAR(10) + CAST(O.ValorM AS NVARCHAR(MAX))
                    FROM [PR InstRespHospi] O
                    WHERE O.idHospi = TA.idAdmision
                        AND O.activo = 1
                        AND O.ValorM IS NOT NULL
                        AND O.idPreguntaPr = 6175
                        AND LEN(LTRIM(RTRIM(CAST(O.ValorM AS NVARCHAR(MAX))))) > 0
                    FOR XML PATH(''), TYPE
                ).value('.', 'NVARCHAR(MAX)'), 1, 7, '')
            ) AS [Observaciones]
        FROM [SALUS].[dbo].[TABLEAU_Admisiones] TA
        LEFT JOIN [SALUS].[dbo].[HP_Hospitalizacion] HP ON HP.id = TA.idAdmision
        LEFT JOIN [SALUS].[dbo].[Personal] P ON P.id = HP.idUsuarioCreacion
        WHERE 
            (
                TA.[Fecha ingreso] >= DATEADD(DAY, -${daysBack}, CAST(GETDATE() AS DATE))
                OR TA.[Fecha alta] >= DATEADD(DAY, -${daysBack}, CAST(GETDATE() AS DATE))
                OR (TA.[Fecha alta] IS NULL AND ${openIngresoFilter})
            )
            AND TA.[Fecha ingreso] < DATEADD(DAY, 1, CAST(GETDATE() AS DATE))
    `);
    console.log(`   📥 ${result.recordset.length} registros extraídos`);

    const records = [];
    for (const r of result.recordset) {
        const numAdmision = r['Número admisión'] ? String(r['Número admisión']).trim() : null;
        if (!numAdmision) continue;

        // Limpiar RTF de las observaciones si viene con formato
        const rawObs = r.Observaciones?.trim() || null;
        const cleanObs = rawObs ? stripRtf(rawObs) : null;

        // Si cliente no empieza con código de obra social (2-3 dígitos) o es nulo, es Particular (SALUS pone nombre del paciente)
        const rawCliente = r.Cliente?.trim() || null;
        const isParticular = !rawCliente || !/^\d{2,3}/.test(rawCliente) || rawCliente.includes('042') || rawCliente.toUpperCase().includes('PARTICULAR');
        const finalCliente = isParticular ? '042 - PARTICULARES' : rawCliente;

        records.push({
            numero_admision: numAdmision,
            paciente: r.Paciente?.trim() || 'Sin nombre',
            cliente: finalCliente,
            especialidad: r.Especialidad?.trim() || null,
            proceso: r.Proceso?.trim() || null,
            doctor: r.Doctor?.trim() || null,
            operador: r.Operador?.trim() || null,
            motivo_alta: r['Motivo de alta']?.trim() || null,
            control_adm_finalizado: r['Control ADM finalizado']?.trim() || null,
            observaciones: cleanObs,
            fecha_ingreso: formatDate(r['Fecha ingreso']),
            fecha_alta: formatDate(r['Fecha alta']),
            estado: isParticular ? 'Particular' : null,
        });
    }

    // Deduplicar por numero_admision (último gana)
    const deduped = new Map();
    for (const row of records) {
        deduped.set(row.numero_admision, row);
    }
    const uniqueRecords = [...deduped.values()];
    console.log(`   📦 ${uniqueRecords.length} registros únicos`);

    // Obtener estados existentes para preservarlos
    const ESTADO_FIELD = 'estado';
    const FIELDS_TO_PRESERVE = ['estado', 'operador', 'notas_internas', 'fecha_alta_adm'];
    const existingMap = new Map();

    const admNums = uniqueRecords.map(r => r.numero_admision);
    const FETCH_BATCH = 500;
    for (let i = 0; i < admNums.length; i += FETCH_BATCH) {
        const batch = admNums.slice(i, i + FETCH_BATCH);
        const { data: existing } = await supabase
            .from('altas_administrativas')
            .select(`numero_admision, ${FIELDS_TO_PRESERVE.join(', ')}, control_adm_finalizado`)
            .in('numero_admision', batch);

        if (existing) {
            for (const row of existing) {
                const preserved = {};
                for (const f of FIELDS_TO_PRESERVE) {
                    if (row[f] != null) {
                        // No preservar 'Procesada' — era el default viejo, ahora es null
                        if (f === 'estado' && row[f] === 'Procesada') continue;
                        preserved[f] = row[f];
                    }
                }
                // Guardar también el estado previo de control_adm para detectar transición
                preserved._prev_control_adm = row.control_adm_finalizado;
                if (Object.keys(preserved).length > 0) {
                    existingMap.set(row.numero_admision, preserved);
                }
            }
        }
    }
    console.log(`   🔒 ${existingMap.size} registros con estados a preservar`);

    // Upsert en lotes
    let inserted = 0, updated = 0, skipped = 0;
    const BATCH = 200;

    for (let i = 0; i < uniqueRecords.length; i += BATCH) {
        const batch = uniqueRecords.slice(i, i + BATCH).map(row => {
            const preserved = existingMap.get(row.numero_admision);
            const merged = preserved ? { ...row, ...preserved } : row;
            // Priorizar operador de SALUS (usuario creación de la admisión) si está disponible
            if (row.operador) {
                merged.operador = row.operador;
            }

            // Auto-mapear Particular si cliente es 042 - PARTICULARES o no empieza con número
            const isPart = !merged.cliente || !/^\d{2,3}/.test(merged.cliente.trim()) || merged.cliente.includes('042') || merged.cliente.toUpperCase().includes('PARTICULAR');
            if (isPart) {
                merged.cliente = '042 - PARTICULARES';
                if (!merged.estado) {
                    merged.estado = 'Particular';
                }
            }

            // Limpiar campo interno antes de enviar
            delete merged._prev_control_adm;

            // ── Detectar transición a "Alta Adm" para setear timestamp ──
            const prevControl = preserved?._prev_control_adm;
            const newControl = row.control_adm_finalizado;

            if (newControl === 'Sí' && !merged.fecha_alta_adm) {
                // Primera vez que control_adm_finalizado pasa a 'Sí' â†’ marcar timestamp
                merged.fecha_alta_adm = new Date().toISOString();
            }

            return merged;
        });

        const { data, error } = await supabase
            .from('altas_administrativas')
            .upsert(batch, { onConflict: 'numero_admision', ignoreDuplicates: false })
            .select('id, created_at, updated_at');

        if (error) {
            console.error('   âŒ Batch error:', error.message);
            skipped += batch.length;
        } else if (data) {
            data.forEach(d => {
                d.created_at === d.updated_at ? inserted++ : updated++;
            });
        }
    }

    // Propagar fecha_alta y motivo_alta desde admisiones base SALUS hacia sus hijos de Corte de Mes (-P1, -P2, etc.)
    let cortesPropagados = 0;
    try {
        const { data: rpcCount, error: rpcErr } = await supabase.rpc('propagar_altas_a_cortes_mes', { p_base_admision: null });
        if (!rpcErr && Number.isFinite(Number(rpcCount))) {
            cortesPropagados = Number(rpcCount);
            if (cortesPropagados > 0) {
                console.log(`   ✂️ Cortes de mes (-P*): ${cortesPropagados} fichas sincronizadas con fecha_alta del padre`);
            }
        }
    } catch (e) {
        console.warn('   ⚠️ Error propagando altas a cortes de mes (-P*):', e.message);
    }

    const summary = { total: result.recordset.length, inserted, updated, skipped, cortesPropagados };
    console.log(`   –… Altas: ${inserted} nuevas, ${updated} actualizadas, ${skipped} errores`);
    return summary;
}

// ═══════════════════════════════════════════════════
// SYNC FOJA QUIRÚRGICA — SQL Server → Supabase
// Fuente: TABLEAU_FojaQuirurgica
// Extrae procedimientos quirúrgicos y calcula triage
// de facturación (Fácil/Media/Difícil) por admisión
// ═══════════════════════════════════════════════════
async function syncFojaQuirurgica(db, fastSync = false) {
    console.log(`🔪 [4a/10] Extrayendo foja quirúrgica de SALUS... (fastSync: ${fastSync})`);

    const dateClause = fastSync
        ? "[Fecha visita] >= CONVERT(VARCHAR(8), DATEADD(DAY, -15, GETDATE()), 112)"
        : "[Fecha visita] >= '20260401'";

    const result = await db.request().query(`
        SELECT 
            [Núm. Admisión],
            [idadmision],
            [Procedimiento quirúrgico],
            [Procedimiento quirúrgico 2],
            [Procedimiento quirúrgico 3],
            [Procedimiento quirúrgico 4]
        FROM [SALUS].[dbo].[TABLEAU_FojaQuirurgica]
        WHERE ${dateClause}
        ORDER BY [Fecha visita] DESC
    `);
    console.log(`   📥 ${result.recordset.length} registros de foja extraídos`);

    if (result.recordset.length === 0) {
        return { total: 0, actualizadas: 0, skipped: 0 };
    }

    // Agrupar por numero_admision (una admisión puede tener múltiples fojas)
    // Tomamos la unión de todos los procedimientos
    const fojaMap = new Map();
    for (const r of result.recordset) {
        const numAdm = r['Núm. Admisión'] ? String(r['Núm. Admisión']).trim() : null;
        if (!numAdm) continue;

        const procs = [
            r['Procedimiento quirúrgico'],
            r['Procedimiento quirúrgico 2'],
            r['Procedimiento quirúrgico 3'],
            r['Procedimiento quirúrgico 4'],
        ].filter(p => p && String(p).trim().length > 0)
            .map(p => String(p).trim());

        if (!fojaMap.has(numAdm)) {
            fojaMap.set(numAdm, new Set());
        }
        // Agregar procedimientos únicos
        for (const p of procs) {
            fojaMap.get(numAdm).add(p);
        }
    }

    console.log(`   📦 ${fojaMap.size} admisiones con foja quirúrgica`);

    // Calcular triage y actualizar altas_administrativas
    const entries = Array.from(fojaMap.entries());
    let actualizadas = 0, skipped = 0;
    const CHUNK = 50;

    for (let i = 0; i < entries.length; i += CHUNK) {
        const chunk = entries.slice(i, i + CHUNK);
        const promises = chunk.map(([numAdm, procsSet]) => {
            const procs = [...procsSet];
            return supabase
                .from('altas_administrativas')
                .update({
                    cantidad_procedimientos: procs.length,
                    procedimientos_detalle: procs,
                })
                .eq('numero_admision', numAdm);
        });

        const responses = await Promise.all(promises);
        for (const res of responses) {
            if (res.error) skipped++;
            else actualizadas++;
        }
    }

    const summary = { total: result.recordset.length, admisiones: fojaMap.size, actualizadas, skipped };
    console.log(`   ✅ Foja: ${actualizadas} altas enriquecidas con triage, ${skipped} errores`);
    return summary;
}

// ═══════════════════════════════════════════════════
// SYNC FACTURACIÓN INTERNADA — SQL Server → Supabase
// Fuente: TABLEAU_Detalle de ventas Facturadas con Gastos y Honorarios
// Filtra PDV 21 y 31 (facturación internada)
// Cruza con altas_administrativas por numero_admision
// ═══════════════════════════════════════════════════
async function syncFacturacionInternada(db, fastSync = false) {
    console.log(`🧾 [4b/10] Extrayendo facturación internada (PDV 21/31) de SALUS... (fastSync: ${fastSync})`);

    const daysBack = fastSync ? 45 : 90;
    const result = await db.request().query(`
        SELECT 
            [Fecha factura],
            [Fecha albaran],
            [Paciente],
            [Paciente_NHC],
            [Paciente_NIF],
            [Cliente],
            [Concepto],
            [Numero factura],
            [Serie Facturación],
            ISNULL([Total importe], 0) AS [Total importe],
            [Nº Admision],
            [Usuario creación factura]
        FROM 
            [SALUS].[dbo].[TABLEAU_Detalle de ventas Facturadas con Gastos y Honorarios]
        WHERE 
            [Fecha albaran] >= DATEADD(DAY, -${daysBack}, CAST(GETDATE() AS DATE))
            AND [Nº Admision] IS NOT NULL
        ORDER BY 
            [Fecha albaran] ASC
    `);
    console.log(`   📥 ${result.recordset.length} líneas de facturación extraídas`);

    if (result.recordset.length === 0) {
        return { total: 0, upserted: 0, skipped: 0, altasActualizadas: 0, anuladasRevertidas: 0 };
    }

    // Evaluar por admisión el importe neto facturado (descontando Notas de Crédito)
    const admNetoMap = new Map();
    const allPositiveRecords = [];
    for (const r of result.recordset) {
        const numAdmision = r['Nº Admision'] ? String(r['Nº Admision']).trim() : null;
        const numFactura = r['Numero factura'] ? String(r['Numero factura']).trim() : null;
        if (!numAdmision || !numFactura) continue;

        let pdv = null;
        if (numFactura.startsWith('00021') || numFactura.startsWith('21')) pdv = '21';
        else if (numFactura.startsWith('00031') || numFactura.startsWith('31')) pdv = '31';
        else continue;

        const concepto = r.Concepto ? String(r.Concepto).trim() : null;
        if (!concepto) continue;

        const serie = String(r['Serie Facturación'] || '').toUpperCase();
        const importe = Number(r['Total importe']) || 0;
        const isNotaCredito = serie.includes('NOTA CR') || serie.includes('NC ') || importe < 0;

        if (!admNetoMap.has(numAdmision)) {
            admNetoMap.set(numAdmision, { neto: 0, hasNC: false, posCount: 0 });
        }
        const st = admNetoMap.get(numAdmision);
        st.neto += importe;
        if (isNotaCredito) {
            st.hasNC = true;
            continue; // Nunca guardar Notas de Crédito como "facturas" en facturacion_internada
        }
        st.posCount++;

        allPositiveRecords.push({
            numero_admision: numAdmision,
            numero_factura: numFactura,
            fecha_factura: formatDate(r['Fecha factura'] || r['Fecha albaran']),
            paciente: r.Paciente?.trim() || null,
            paciente_nhc: r.Paciente_NHC ? String(r.Paciente_NHC).trim() : null,
            paciente_nif: r.Paciente_NIF ? String(r.Paciente_NIF).trim() : null,
            cliente: r.Cliente?.trim() || null,
            concepto,
            usuario_factura: r['Usuario creación factura']?.trim() || null,
            pdv,
        });
    }

    // Separar admisiones con facturación vigente (neto > 0.01) vs anuladas por Nota de Crédito (neto <= 0.01)
    const admisionesAnuladas = [];
    for (const [numAdm, st] of admNetoMap.entries()) {
        if (st.hasNC && st.neto <= 0.01) {
            admisionesAnuladas.push(numAdm);
        }
    }
    const anuladasSet = new Set(admisionesAnuladas);
    const records = allPositiveRecords.filter(r => !anuladasSet.has(r.numero_admision));

    console.log(`   📦 ${records.length} registros válidos vigentes (PDV 21/31) · ${admisionesAnuladas.length} admisiones anuladas por Nota de Crédito`);

    // Revertir admisiones cuyas facturas fueron anuladas 100% con Nota de Crédito
    let anuladasRevertidas = 0;
    if (admisionesAnuladas.length > 0) {
        for (let i = 0; i < admisionesAnuladas.length; i += 50) {
            const batchAdms = admisionesAnuladas.slice(i, i + 50);
            await supabase
                .from('facturacion_internada')
                .delete()
                .in('numero_admision', batchAdms);

            const { data: currAltas } = await supabase
                .from('altas_administrativas')
                .select('numero_admision, estado_fac, facturada')
                .in('numero_admision', batchAdms)
                .eq('facturada', true);

            for (const a of (currAltas || [])) {
                const revertPayload = {
                    facturada: false,
                    facturada_at: null,
                    usuario_facturo: null,
                    cantidad_facturas: 0,
                };
                if (a.estado_fac === 'Facturada') {
                    revertPayload.estado_fac = 'Pendiente';
                }
                const { error: revErr } = await supabase
                    .from('altas_administrativas')
                    .update(revertPayload)
                    .eq('numero_admision', a.numero_admision);
                if (!revErr) anuladasRevertidas++;
            }
        }
        console.log(`   ↩️ ${anuladasRevertidas} admisiones anuladas por Nota de Crédito revertidas a Pendiente`);
    }

    // Deduplicar por clave única (numero_factura + numero_admision + concepto)
    const dedupMap = new Map();
    for (const r of records) {
        const key = `${r.numero_factura}|${r.numero_admision}|${r.concepto}`;
        dedupMap.set(key, r);
    }
    const dedupedRecords = [...dedupMap.values()];
    if (dedupedRecords.length < records.length) {
        console.log(`   🔄 Deduplicados: ${records.length} → ${dedupedRecords.length} (${records.length - dedupedRecords.length} duplicados removidos)`);
    }

    let upserted = 0, skipped = 0;
    const BATCH = 500;

    for (let i = 0; i < dedupedRecords.length; i += BATCH) {
        const batch = dedupedRecords.slice(i, i + BATCH);
        const { data, error } = await supabase
            .from('facturacion_internada')
            .upsert(batch, {
                onConflict: 'numero_factura,numero_admision,concepto',
                ignoreDuplicates: false,
            })
            .select('id');

        if (error) {
            console.error(`   ❌ Batch ${Math.floor(i / BATCH) + 1} error:`, error.message);
            skipped += batch.length;
        } else if (data) {
            upserted += data.length;
        }
    }

    console.log(`   ✅ Facturación internada: ${upserted} upserted, ${skipped} errores`);

    // ── Cruce automático con altas_administrativas ──
    const facturadoMap = new Map();
    for (const r of records) {
        if (!facturadoMap.has(r.numero_admision)) {
            facturadoMap.set(r.numero_admision, {
                facturas: new Set(),
                usuario: r.usuario_factura,
                fecha: r.fecha_factura,
            });
        }
        const entry = facturadoMap.get(r.numero_admision);
        entry.facturas.add(r.numero_factura);
        if (r.fecha_factura && (!entry.fecha || r.fecha_factura < entry.fecha)) {
            entry.fecha = r.fecha_factura;
        }
    }

    console.log(`   🔗 ${facturadoMap.size} admisiones con factura, cruzando con altas...`);

    const entries = [...facturadoMap.entries()];
    const CHUNK_SIZE = 50;
    let altasActualizadas = 0;
    const estadosPreservar = new Set(['Parcial', 'Falta biopsia', 'Sin alta adm', 'Hc incompleta', 'Suspendida']);

    for (let i = 0; i < entries.length; i += CHUNK_SIZE) {
        const chunk = entries.slice(i, i + CHUNK_SIZE);
        const chunkAdms = chunk.map(([adm]) => adm);

        // Consultar el estado actual de las altas para respetar July/August y estados clínicos
        const { data: altasChunk } = await supabase
            .from('altas_administrativas')
            .select('numero_admision, estado_fac, fecha_alta, fecha_ingreso, devuelta_at, paciente')
            .in('numero_admision', chunkAdms);

        const currentMap = new Map((altasChunk || []).map(a => [a.numero_admision, a]));

        await Promise.all(chunk.map(async ([numAdm, info]) => {
            const altaRow = currentMap.get(numAdm);
            const currentEstado = altaRow?.estado_fac;
            const payload = {
                facturada: true,
                facturada_at: info.fecha ? new Date(info.fecha + 'T12:00:00').toISOString() : new Date().toISOString(),
                usuario_facturo: info.usuario,
                cantidad_facturas: info.facturas.size,
            };

            // Proteger Julio y Agosto si ya fueron modificados manualmente por el usuario
            const fechaRef = altaRow?.fecha_alta || altaRow?.fecha_ingreso;
            const isJulioAgosto = fechaRef && fechaRef >= '2026-07-01' && fechaRef < '2026-09-01';

            if (!isJulioAgosto) {
                // Para Septiembre en adelante: si fue Devuelta y posteriormente facturada en SALUS -> Facturada
                if (currentEstado === 'Devuelta') {
                    const devueltaFechaStr = altaRow?.devuelta_at ? altaRow.devuelta_at.split('T')[0] : null;
                    if (!devueltaFechaStr || !info.fecha || info.fecha >= devueltaFechaStr) {
                        payload.estado_fac = 'Facturada';
                    }
                } else if (!estadosPreservar.has(currentEstado)) {
                    payload.estado_fac = 'Facturada';
                }
            }

            const { error } = await supabase
                .from('altas_administrativas')
                .update(payload)
                .eq('numero_admision', numAdm);
            if (!error) {
                altasActualizadas++;
                // Propagar también a admisiones hermanas/gemelas (ej: PED00001655 y T008847) del mismo paciente y fecha
                if (altaRow?.paciente && altaRow?.fecha_ingreso) {
                    await supabase
                        .from('altas_administrativas')
                        .update(payload)
                        .eq('paciente', altaRow.paciente)
                        .eq('fecha_ingreso', altaRow.fecha_ingreso)
                        .eq('facturada', false);
                }
            }
        }));
    }

    console.log(`   🔗 ${altasActualizadas} altas marcadas como facturadas (con estado_fac actualizado a Facturada)`);
    return { total: result.recordset.length, upserted, skipped, altasActualizadas };
}


// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// SYNC FACTURACIÃ“N SEDE — SQL Server â†’ Supabase
// Fuente: PR_FACTURAS_QRY (dedup por idVisita)
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
async function syncFacturacionSede(db) {
    console.log('💰 [5/7] Extrayendo facturación Sede Santa Fe de SALUS...');

    // Rango: mes en curso (formato seguro YYYYMMDD)
    const hoy = new Date();
    const y = hoy.getFullYear();
    const m = String(hoy.getMonth() + 1).padStart(2, '0');
    const primerDiaMes = `${y}${m}01`;
    const primerDiaMesFmt = `${y}-${m}-01`;

    const result = await db.request().query(`
        WITH Deduped AS (
            SELECT [idVisita], [Paciente_Nombre], [Paciente_NHC], [descripcion],
                   CAST([cantidad] AS INT) AS [cantidad],
                   CAST([importeUnitario] AS DECIMAL(18,2)) AS [ImporteUnitario],
                   CAST([ImporteTotal] AS DECIMAL(18,2)) AS [ImporteTotal],
                   [idPaciente], [Factura_FechaActualizacion],
                   CAST([Factura_FechaActualizacion] AS DATE) AS [Fecha],
                   CAST([Factura_FechaActualizacion] AS TIME(0)) AS [Hora],
                   [Centro_Alias], [Familia], [Servicio], [FormaDePago],
                   [Responsable], [Visita_TipoVisita], [Tarifa],
                   [UsuarioFactura], [Paciente_Telf1],
                   ROW_NUMBER() OVER(PARTITION BY [idVisita], [descripcion] ORDER BY [Factura_FechaActualizacion] DESC) as DupFila
            FROM [SALUS].[dbo].[PR_FACTURAS_QRY]
            WHERE [Factura_FechaActualizacion] >= '${primerDiaMes}'
              AND [Centro_Alias] = 'SANTA FE'
        )
        SELECT d.[idVisita], d.[Paciente_Nombre], d.[Paciente_NHC], d.[descripcion],
               d.[cantidad], d.[ImporteUnitario], d.[ImporteTotal],
               d.[idPaciente], d.[Fecha], d.[Hora],
               d.[Centro_Alias], d.[Familia], d.[Servicio], d.[FormaDePago],
               d.[Responsable], d.[Visita_TipoVisita], d.[Tarifa],
               d.[UsuarioFactura], d.[Paciente_Telf1]
        FROM Deduped d
        WHERE d.DupFila = 1
        ORDER BY d.[Fecha] DESC, d.[Hora] DESC
    `);
    console.log(`   📥 ${result.recordset.length} líneas extraídas (desde ${primerDiaMesFmt})`);

    if (result.recordset.length === 0) {
        return { total: 0, deleted: 0, inserted: 0, skipped: 0 };
    }

    // Transformar filas
    const records = [];
    for (const r of result.recordset) {
        const usuario = r.UsuarioFactura?.trim();
        if (!usuario) continue;

        const fecha = formatDate(r.Fecha);
        if (!fecha) continue;

        // Extraer hora y calcular turno
        let hora = null;
        let turno = null;
        if (r.Hora) {
            if (r.Hora instanceof Date) {
                const h = r.Hora.getUTCHours();
                const mn = r.Hora.getUTCMinutes();
                const s = r.Hora.getUTCSeconds();
                hora = `${String(h).padStart(2, '0')}:${String(mn).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
                turno = h < 15 ? 'mañana' : 'tarde';
            } else {
                const timeStr = String(r.Hora);
                const hMatch = timeStr.match(/(\d{1,2}):(\d{2})/);
                if (hMatch) {
                    hora = timeStr.substring(0, 8);
                    turno = parseInt(hMatch[1], 10) < 15 ? 'mañana' : 'tarde';
                }
            }
        }

        // ImporteTotal es el total de TODA la visita
        // Si hay N líneas en la visita, dividir el importe entre N
        // Usar importeUnitario (por práctica) en lugar de ImporteTotal (por visita)
        const importeLinea = Number(r.ImporteUnitario) || 0;

        records.push({
            id_visita: r.idVisita ? String(r.idVisita).trim() : null,
            id_paciente: r.idPaciente ? String(r.idPaciente).trim() : null,
            paciente: r.Paciente_Nombre?.trim() || null,
            paciente_nhc: r.Paciente_NHC ? String(r.Paciente_NHC).trim() : null,
            paciente_telefono: r.Paciente_Telf1 ? String(r.Paciente_Telf1).trim() : null,
            descripcion: r.descripcion?.trim() || null,
            cantidad: Number(r.cantidad) || 1,
            total_importe: importeLinea,
            fecha,
            hora,
            turno,
            familia: r.Familia?.trim() || null,
            servicio: r.Servicio?.trim() || null,
            forma_de_pago: r.FormaDePago?.trim() || null,
            responsable: r.Responsable?.trim() || null,
            visita_tipo: r.Visita_TipoVisita?.trim() || null,
            tarifa: r.Tarifa?.trim() || null,
            usuario_factura: usuario,
        });
    }

    console.log(`   📦 ${records.length} registros válidos`);

    // Estrategia: delete-insert (el mes completo)
    // Más confiable que upsert con idVisita que puede ser NULL
    const { error: delError } = await supabase
        .from('facturacion_sede')
        .delete()
        .gte('fecha', primerDiaMesFmt);

    if (delError) {
        console.error(`   âš ï¸ Error al limpiar mes:`, delError.message);
    } else {
        console.log(`   🖑ï¸ Datos del mes limpiados para refresh`);
    }

    // Insert en lotes
    let inserted = 0, skipped = 0;
    const BATCH = 100;

    for (let i = 0; i < records.length; i += BATCH) {
        const batch = records.slice(i, i + BATCH);
        const { data, error } = await supabase
            .from('facturacion_sede')
            .insert(batch)
            .select('id');

        if (error) {
            console.error(`   âŒ Batch ${Math.floor(i / BATCH) + 1} error:`, error.message);
            skipped += batch.length;
        } else if (data) {
            inserted += data.length;
        }
    }

    const summary = { total: result.recordset.length, deleted: 'mes completo', inserted, skipped };
    console.log(`   –… Facturación Sede: ${inserted} registros sincronizados, ${skipped} errores`);
    return summary;
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// SYNC VISITAS SEDE — SQL Server â†’ Supabase
// Fuente: VLISE_Visitas (Centro SANTA FE, Asistencia = Presente)
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
async function syncVisitasSede(db) {
    console.log('🏥 [6/7] Extrayendo visitas Sede Santa Fe de SALUS...');

    // Rango: mes en curso
    const hoy = new Date();
    const y = hoy.getFullYear();
    const m = String(hoy.getMonth() + 1).padStart(2, '0');
    const primerDiaMes = `${y}${m}01`;
    const primerDiaMesFmt = `${y}-${m}-01`;

    const result = await db.request().query(`
        SELECT 
            v.[idVisita],
            CAST(v.[Fecha Visita] AS DATE) AS [Fecha],
            v.[IdPaciente],
            v.[Paciente],
            v.[Cliente],
            v.[Responsable],
            v.[Tipo Visita],
            v.[Centro],
            v.[Visita_Especialidad],
            LimpiezaUsuario.[UsuarioReal]
        FROM [SALUS].[dbo].[VLISE_Visitas] v
        OUTER APPLY (
            SELECT CAST('<x>' + 
                REPLACE(
                    REPLACE(
                        REPLACE(ISNULL(v.[UsuarioCita], ''), '<', '&lt;'), 
                    '>', '&gt;'), 
                '|', '</x><x>') 
            + '</x>' AS XML) AS xmlData
        ) AS XmlConv
        OUTER APPLY (
            SELECT TOP 1 
                LTRIM(RTRIM(SUBSTRING(Node.Valor, 1, CHARINDEX('(', Node.Valor) - 1))) AS [UsuarioReal]
            FROM (
                SELECT Split.a.value('.', 'VARCHAR(MAX)') AS Valor
                FROM XmlConv.xmlData.nodes('/x') AS Split(a)
            ) AS Node
            WHERE 
                CHARINDEX('(', Node.Valor) > 0 
                AND LEN(Node.Valor) >= CHARINDEX('(', Node.Valor) + 19 
            ORDER BY 
                CASE 
                    WHEN ISDATE(SUBSTRING(Node.Valor, CHARINDEX('(', Node.Valor) + 1, 19)) = 1 
                    THEN CONVERT(DATETIME, SUBSTRING(Node.Valor, CHARINDEX('(', Node.Valor) + 1, 19), 103)
                    ELSE CAST('1900-01-01' AS DATETIME) 
                END DESC
        ) AS LimpiezaUsuario
        WHERE 
            CAST(v.[Fecha Visita] AS DATE) >= '${primerDiaMes}'
            AND v.[Asistencia] = 'Presente'
            AND v.[Centro] = 'SANTA FE'
        ORDER BY v.[Fecha Visita] DESC
    `);
    console.log(`   📥 ${result.recordset.length} visitas extraídas (desde ${primerDiaMesFmt})`);

    if (result.recordset.length === 0) {
        return { total: 0, deleted: 0, inserted: 0, skipped: 0 };
    }

    // Transformar filas — el SQL ya devuelve UsuarioReal limpio via XML splitting
    const records = [];
    for (const r of result.recordset) {
        const usuario = r.UsuarioReal?.trim();
        if (!usuario) continue;

        const fecha = formatDate(r.Fecha);
        if (!fecha) continue;

        records.push({
            id_visita: r.idVisita ? String(r.idVisita).trim() : null,
            fecha,
            id_paciente: r.IdPaciente ? String(r.IdPaciente).trim() : null,
            paciente: r.Paciente?.trim() || null,
            cliente: r.Cliente?.trim() || null,
            responsable: r.Responsable?.trim() || null,
            tipo_visita: r['Tipo Visita']?.trim() || null,
            especialidad: r.Visita_Especialidad?.trim() || null,
            usuario_creacion: usuario,
            centro: 'SANTA FE',
        });
    }

    console.log(`   📦 ${records.length} registros válidos`);

    // Estrategia: delete-insert (mes completo)
    const { error: delError } = await supabase
        .from('visitas_sede')
        .delete()
        .gte('fecha', primerDiaMesFmt);

    if (delError) {
        console.error(`   âš ï¸ Error al limpiar mes:`, delError.message);
    } else {
        console.log(`   🖑ï¸ Datos del mes limpiados para refresh`);
    }

    // Insert en lotes
    let inserted = 0, skipped = 0;
    const BATCH = 500;

    for (let i = 0; i < records.length; i += BATCH) {
        const batch = records.slice(i, i + BATCH);
        const { data, error } = await supabase
            .from('visitas_sede')
            .insert(batch)
            .select('id');

        if (error) {
            console.error(`   âŒ Batch ${Math.floor(i / BATCH) + 1} error:`, error.message);
            skipped += batch.length;
        } else if (data) {
            inserted += data.length;
        }
    }

    const summary = { total: result.recordset.length, deleted: 'mes completo', inserted, skipped };
    console.log(`   –… Visitas Sede: ${inserted} registros sincronizados, ${skipped} errores`);
    return summary;
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// ═══════════════════════════════════════════════════
// SYNC CIRUGÍAS, SUTURAS Y ADMISIONES ASOCIACIONES — SQL Server → Supabase
// Fuentes: TABLEAU_Cirugias + VLISE_Visitas (Todas las Suturas) + TABLEAU_Admisiones
// ═══════════════════════════════════════════════════
const ESPECIALIDAD_ASOCIACION = {
    'CIRUGIA': 'Asociación de Cirujanos',
    'CIRUGIA PLASTICA': 'Asociación de Cirujanos',
    'CIRUGIA CARDIOVASCULAR': 'Asociación de Cirujanos',
    'CIRUGIA MAXILOFACIAL': 'Asociación de Cirujanos',
    'GINECOLOGIA': 'Asociación de Ginecólogos',
    'OBSTETRICIA': 'Asociación de Ginecólogos',
    'FERTILIDAD': 'Asociación de Ginecólogos',
    'ORTOPEDIA / TRAUMATOLOGIA': 'Asociación de Traumatólogos',
    'CIRUGIA PEDIATRICA': 'Asociación de Cirujanos Pediatras',
    'PEDIATRIA': 'Asociación de Cirujanos Pediatras',
    'OTORRINOLARINGOLOGIA': 'ORL (Particular)',
};

async function syncAsociacionesCirugias(db, fastSync = false) {
    console.log(`📦 [7/7] Extrayendo cirugías, suturas y admisiones para asociaciones de SALUS... (fastSync: ${fastSync})`);

    const dateFilterCx = fastSync
        ? "CONVERT(DATE, LEFT(TC.[Fecha realización], 10), 103) >= DATEADD(DAY, -15, CAST(GETDATE() AS DATE))"
        : "CONVERT(DATE, LEFT(TC.[Fecha realización], 10), 103) >= '20260301'";

    // 1. Todas las Cirugías realizadas (vinculadas con su Número de Admisión si existe)
    const resultCx = await db.request().query(`
        SELECT 
            CONVERT(VARCHAR(10), CONVERT(DATE, LEFT(TC.[Fecha realización], 10), 103), 23) AS [Fecha realización],
            TC.[Nombre Paciente],
            TC.[Cliente],
            TC.[DNI],
            TC.[Especialidad],
            TC.[Nombre cirugía],
            TC.[Estado],
            TC.[Cirujano],
            LTRIM(RTRIM(TA.[Número admisión])) AS [Número admisión],
            'CIRUGIA' AS [Fuente]
        FROM [SALUS].[dbo].[TABLEAU_Cirugias] TC
        LEFT JOIN [SALUS].[dbo].[VLISE_Visitas] V ON V.idVisita = TC.idvisita
        LEFT JOIN [SALUS].[dbo].[TABLEAU_Admisiones] TA ON TA.idAdmision = V.IdHospitalizacion
        WHERE 
            TC.[Fecha realización] IS NOT NULL
            AND LEN(TC.[Fecha realización]) >= 10 
            AND ${dateFilterCx}
            AND TC.[Estado] IN (
                'Presente', 
                'NO PROGRAMADA', 
                'No Programada',
                'URGENCIA',
                'Urgencia',
                'Realizada',
                'REALIZADA',
                'REALIZADO',
                'Realizado',
                'FINALIZADO',
                'Finalizada',
                'Finalizado'
            )
        ORDER BY CONVERT(DATE, LEFT(TC.[Fecha realización], 10), 103) ASC
    `);
    console.log(`   📥 ${resultCx.recordset.length} cirugías extraídas de TABLEAU_Cirugias`);

    // 2. TODAS las Suturas en VLISE_Visitas (sin restringir por especialidad ni texto exacto)
    const suturasDateFilter = fastSync
        ? "CAST(V.[Fecha Visita] AS DATE) >= DATEADD(DAY, -15, CAST(GETDATE() AS DATE))"
        : "CAST(V.[Fecha Visita] AS DATE) >= '2026-03-01'";

    const resultSuturas = await db.request().query(`
        SELECT 
            CONVERT(VARCHAR(10), CAST(V.[Fecha Visita] AS DATE), 23) AS [Fecha realización],
            V.[Paciente] AS [Nombre Paciente],
            V.[Cliente] AS [Cliente],
            V.[NIF] AS [DNI],
            V.[Visita_Especialidad] AS [Especialidad],
            ISNULL(NULLIF(LTRIM(RTRIM(V.[Tipo Visita])), ''), V.[Agenda]) AS [Nombre cirugía],
            ISNULL(NULLIF(LTRIM(RTRIM(V.[Asistencia])), ''), 'Presente') AS [Estado],
            V.[Responsable] AS [Cirujano],
            LTRIM(RTRIM(TA.[Número admisión])) AS [Número admisión],
            'SUTURA' AS [Fuente]
        FROM [SALUS].[dbo].[VLISE_Visitas] V
        LEFT JOIN [SALUS].[dbo].[TABLEAU_Admisiones] TA ON TA.idAdmision = V.IdHospitalizacion
        WHERE 
            (V.[Tipo Visita] LIKE '%sutura%' OR V.[Agenda] LIKE '%sutura%')
            AND ISNULL(V.[Asistencia], '') NOT IN ('Ausente', 'Anulada', 'Cancelada', 'Suspendida')
            AND ${suturasDateFilter}
    `);
    console.log(`   📥 ${resultSuturas.recordset.length} suturas extraídas de VLISE_Visitas`);

    // 3. Admisiones en TABLEAU_Admisiones (para poder buscar cualquier admisión aunque no esté en TABLEAU_Cirugias)
    const admDateFilter = fastSync
        ? "CAST(TA.[Fecha ingreso] AS DATE) >= DATEADD(DAY, -15, CAST(GETDATE() AS DATE))"
        : "CAST(TA.[Fecha ingreso] AS DATE) >= '2026-03-01'";

    const resultAdm = await db.request().query(`
        SELECT 
            CONVERT(VARCHAR(10), CAST(TA.[Fecha ingreso] AS DATE), 23) AS [Fecha realización],
            TA.[Paciente] AS [Nombre Paciente],
            TA.[Cliente] AS [Cliente],
            TA.[NIF] AS [DNI],
            TA.[Especialidad] AS [Especialidad],
            ISNULL(NULLIF(LTRIM(RTRIM(TA.[Proceso])), ''), ISNULL(NULLIF(LTRIM(RTRIM(TA.[Tipo ingreso])), ''), 'ADMISIÓN')) AS [Nombre cirugía],
            ISNULL(NULLIF(LTRIM(RTRIM(TA.[Motivo de alta])), ''), 'Admisión') AS [Estado],
            TA.[Doctor] AS [Cirujano],
            LTRIM(RTRIM(TA.[Número admisión])) AS [Número admisión],
            'ADMISION' AS [Fuente]
        FROM [SALUS].[dbo].[TABLEAU_Admisiones] TA
        WHERE 
            ${admDateFilter}
            AND TA.[Fecha ingreso] < DATEADD(DAY, 1, CAST(GETDATE() AS DATE))
    `);
    console.log(`   📥 ${resultAdm.recordset.length} admisiones extraídas de TABLEAU_Admisiones`);

    // Evitar duplicar admisiones que ya tienen su cirugía o sutura detallada en Fuente 1 o 2
    const admConCirugiaOSutura = new Set();
    for (const r of [...resultCx.recordset, ...resultSuturas.recordset]) {
        const numAdm = r['Número admisión']?.trim();
        if (numAdm) admConCirugiaOSutura.add(numAdm);
    }

    const admisionesSinCirugia = resultAdm.recordset.filter(r => {
        const numAdm = r['Número admisión']?.trim();
        return !numAdm || !admConCirugiaOSutura.has(numAdm);
    });
    console.log(`   📥 ${admisionesSinCirugia.length} admisiones adicionales sin fila previa en Cirugías/Suturas`);

    const combinedRecords = [...resultCx.recordset, ...resultSuturas.recordset, ...admisionesSinCirugia];

    if (combinedRecords.length === 0) {
        return { total: 0, inserted: 0, updated: 0, skipped: 0 };
    }

    // Campos a preservar durante upsert (estados manuales del frontend)
    const FIELDS_TO_PRESERVE = [
        'docs_completos', 'en_carrito', 'constancia_id',
        'operador', 'checked_at', 'entregado_at',
        'carrito_por', 'carrito_at', 'asociacion_manual',
    ];

    // Transformar filas
    const records = [];
    let skippedSinNombre = 0;
    let skippedFecha = 0;

    for (const r of combinedRecords) {
        const nombre = r['Nombre Paciente']?.trim();
        const especialidad = r.Especialidad?.trim() || 'GENERAL';
        if (!nombre) { skippedSinNombre++; continue; }

        const asociacion = ESPECIALIDAD_ASOCIACION[especialidad] || 'Sin Asignar';

        const fechaRaw = r['Fecha realización'];
        const fecha = formatDate(fechaRaw);
        if (!fecha) { skippedFecha++; continue; }

        const nombreCirugia = r['Nombre cirugía']?.trim() || 'ADMISIÓN';
        const esSutura = r.Fuente === 'SUTURA' || nombreCirugia.toUpperCase().includes('SUTURA');
        const tipoOrigen = esSutura ? 'SUTURA' : (r.Fuente || 'CIRUGIA');
        const numeroAdmision = r['Número admisión'] ? String(r['Número admisión']).trim() : null;

        records.push({
            fecha_realizacion: fecha,
            nombre_paciente: nombre,
            cliente: r.Cliente?.trim() || null,
            dni: r.DNI ? String(r.DNI).trim() : null,
            especialidad,
            nombre_cirugia: nombreCirugia,
            estado: r.Estado?.trim() || null,
            cirujano: r.Cirujano?.trim() || null,
            asociacion,
            numero_admision: numeroAdmision,
            es_sutura: esSutura,
            tipo_origen: tipoOrigen,
        });
    }

    // Deduplicar (priorizando registros que tengan numero_admision o sean CIRUGIA/SUTURA sobre ADMISION genérica)
    const makeKey = (f, n, c) => `${f}|${(n || '').replace(/\s+/g, ' ').trim()}|${(c || '').replace(/\s+/g, ' ').trim()}`;

    // 1) Detectar admisiones que ya tienen cirugía o sutura en este lote para descartar ADMISION preliminar
    const admConCx = new Set();
    for (const r of records) {
        if (r.numero_admision && r.tipo_origen !== 'ADMISION') {
            admConCx.add(r.numero_admision);
        }
    }

    const filteredRecords = records.filter(r => {
        if (r.tipo_origen === 'ADMISION' && r.numero_admision && admConCx.has(r.numero_admision)) {
            return false;
        }
        return true;
    });

    const deduped = new Map();
    for (const row of filteredRecords) {
        const key = makeKey(row.fecha_realizacion, row.nombre_paciente, row.nombre_cirugia);
        const prev = deduped.get(key);
        if (!prev) {
            deduped.set(key, row);
        } else {
            // Conservar numero_admision y cirujano si el nuevo o el anterior lo tienen
            deduped.set(key, {
                ...prev,
                ...row,
                numero_admision: row.numero_admision || prev.numero_admision || null,
                cirujano: row.cirujano || prev.cirujano || null,
                es_sutura: row.es_sutura || prev.es_sutura || false,
            });
        }
    }
    const uniqueRecords = [...deduped.values()];
    console.log(`   📦 ${uniqueRecords.length} registros únicos listos para sincronizar`);

    // Obtener estados existentes para preservarlos (paginado sobre todos los registros con gestión manual)
    const existingMap = new Map();
    const PAGE_SIZE = 1000;
    let from = 0;
    let hasMore = true;

    while (hasMore) {
        const { data: existing, error: fetchExistingErr } = await supabase
            .from('asociaciones_cirugias')
            .select(`fecha_realizacion, nombre_paciente, nombre_cirugia, asociacion, ${FIELDS_TO_PRESERVE.join(', ')}`)
            .or('docs_completos.eq.true,en_carrito.eq.true,constancia_id.not.is.null,asociacion_manual.eq.true')
            .range(from, from + PAGE_SIZE - 1);

        if (fetchExistingErr) {
            console.error('   ⚠️ Error obteniendo estados previos:', fetchExistingErr.message);
            break;
        }

        if (existing) {
            for (const row of existing) {
                const key = makeKey(row.fecha_realizacion, row.nombre_paciente, row.nombre_cirugia);
                const preserved = {};
                for (const f of FIELDS_TO_PRESERVE) {
                    if (row[f] != null) preserved[f] = row[f];
                }
                if (row.asociacion && (row.asociacion_manual || row.docs_completos || row.en_carrito || row.constancia_id)) {
                    preserved.asociacion = row.asociacion;
                }
                if (Object.keys(preserved).length > 0) existingMap.set(key, preserved);
            }
        }
        hasMore = (existing || []).length === PAGE_SIZE;
        from += PAGE_SIZE;
    }
    console.log(`   🔒 ${existingMap.size} registros con estados a preservar`);

    // Limpiar en Supabase cualquier fila preliminar de tipo 'ADMISION' que ahora tenga su fila oficial de 'CIRUGIA'/'SUTURA'
    const admisionesConCirugia = uniqueRecords
        .filter(r => r.numero_admision && r.tipo_origen !== 'ADMISION')
        .map(r => r.numero_admision);

    if (admisionesConCirugia.length > 0) {
        const CHUNK = 200;
        for (let i = 0; i < admisionesConCirugia.length; i += CHUNK) {
            const chunk = admisionesConCirugia.slice(i, i + CHUNK);
            await supabase
                .from('asociaciones_cirugias')
                .delete()
                .in('numero_admision', chunk)
                .eq('tipo_origen', 'ADMISION');
        }
    }

    // Upsert en lotes
    let inserted = 0, updated = 0, skipped = 0;
    const BATCH = 200;

    for (let i = 0; i < uniqueRecords.length; i += BATCH) {
        const batch = uniqueRecords.slice(i, i + BATCH).map(row => {
            const key = makeKey(row.fecha_realizacion, row.nombre_paciente, row.nombre_cirugia);
            const preserved = existingMap.get(key);
            return preserved ? { ...row, ...preserved } : row;
        });

        const { data, error } = await supabase
            .from('asociaciones_cirugias')
            .upsert(batch, {
                onConflict: 'fecha_realizacion,nombre_paciente,nombre_cirugia',
                ignoreDuplicates: false,
            })
            .select('id, created_at, updated_at');

        if (error) {
            console.error('   ❌ Batch error:', error.message);
            skipped += batch.length;
        } else if (data) {
            data.forEach(d => {
                d.created_at === d.updated_at ? inserted++ : updated++;
            });
        }
    }

    const summary = { total: combinedRecords.length, inserted, updated, skipped };
    console.log(`   ✅ Asociaciones: ${inserted} nuevos, ${updated} actualizados, ${skipped} errores`);
    return summary;
}

// ═══════════════════════════════════════════════════
// SYNC LABORATORIOS (Anatomía Patológica) — SQL Server → Supabase
// ═══════════════════════════════════════════════════
async function syncLaboratorios(db, fastSync = false) {
    console.log(`🔬 [8/8] Extrayendo laboratorios de anatomía patológica de SALUS... (fastSync: ${fastSync})`);

    const dateFilter = fastSync
        ? "AP.[Fecha visita] >= CONVERT(VARCHAR(8), DATEADD(DAY, -15, GETDATE()), 112)"
        : "AP.[Fecha visita] >= '20260301'";

    const result = await db.request().query(`
        SELECT 
              AP.[idvisita]
              ,PP.[N.Admision]
              ,AP.[Fecha visita]
              ,AP.[Paciente]
              ,V.[NIF]
              ,V.[Cliente]
              ,AP.[Laboratorio]
              ,AP.[Biopsia por congelación]
              ,AP.[Biopsia simple]
              ,AP.[Material Remitido (Biopsia simple)]
              ,AP.[Biopsia ampliada]
              ,AP.[Material remitido (Biopsia ampliada)]
          FROM [SALUS].[dbo].[VLIS_AnatomiaPatologica] AS AP
          LEFT JOIN [SALUS].[dbo].[VLISE_Visitas] AS V 
              ON AP.[idvisita] = V.[idVisita]
          OUTER APPLY (
              SELECT TOP 1 PP_Sub.[N.Admision] 
              FROM [SALUS].[dbo].[VLISE_PeticionesPruebas] AS PP_Sub
              WHERE PP_Sub.[idVisita] = AP.[idvisita]
                AND PP_Sub.[N.Admision] IS NOT NULL
          ) AS PP
          WHERE ${dateFilter}
          ORDER BY AP.[Fecha visita] DESC;
    `);
    console.log(`   📥 ${result.recordset.length} registros extraídos`);

    if (result.recordset.length === 0) {
        return { total: 0, inserted: 0, updated: 0, skipped: 0 };
    }

    // Campos a preservar durante upsert (estados manuales del frontend)
    const FIELDS_TO_PRESERVE = [
        'modulo_asignado', 'clasificado_at', 'clasificado_por'
    ];

    // Transformar filas
    const records = [];
    for (const r of result.recordset) {
        const idVisita = r.idvisita ? String(r.idvisita).trim() : null;
        if (!idVisita) continue;

        const fechaRaw = r['Fecha visita'];
        const fecha = formatDate(fechaRaw);
        if (!fecha) continue;

        records.push({
            id_visita: idVisita,
            n_admision: r['N.Admision'] ? String(r['N.Admision']).trim() : null,
            fecha_visita: fecha,
            paciente: r.Paciente ? String(r.Paciente).trim() : null,
            dni: r.NIF ? String(r.NIF).trim() : null,
            cliente: r.Cliente ? String(r.Cliente).trim() : null,
            laboratorio: r.Laboratorio ? String(r.Laboratorio).trim() : null,
            biopsia_congelacion: r['Biopsia por congelación'] ? String(r['Biopsia por congelación']).trim() : null,
            biopsia_simple: r['Biopsia simple'] ? String(r['Biopsia simple']).trim() : null,
            material_biopsia_simple: r['Material Remitido (Biopsia simple)'] ? String(r['Material Remitido (Biopsia simple)']).trim() : null,
            biopsia_ampliada: r['Biopsia ampliada'] ? String(r['Biopsia ampliada']).trim() : null,
            material_biopsia_ampliada: r['Material remitido (Biopsia ampliada)'] ? String(r['Material remitido (Biopsia ampliada)']).trim() : null,
        });
    }

    // Deduplicar (último gana por key: id_visita)
    const deduped = new Map();
    for (const row of records) {
        deduped.set(row.id_visita, row);
    }
    const uniqueRecords = [...deduped.values()];
    console.log(`   📦 ${uniqueRecords.length} registros únicos`);

    // Obtener estados existentes para preservarlos
    const existingMap = new Map();
    const FETCH_BATCH_SIZE = 200;

    const ids = uniqueRecords.map(r => r.id_visita);
    const FETCH_BATCH_SIZE_LABS = 500;
    for (let i = 0; i < ids.length; i += FETCH_BATCH_SIZE_LABS) {
        const batchIds = ids.slice(i, i + FETCH_BATCH_SIZE);
        const { data: existing } = await supabase
            .from('laboratorios_anatomia_patologica')
            .select(`id_visita, ${FIELDS_TO_PRESERVE.join(', ')}`)
            .in('id_visita', batchIds);

        if (existing) {
            for (const row of existing) {
                const preserved = {};
                for (const f of FIELDS_TO_PRESERVE) {
                    if (row[f] != null) preserved[f] = row[f];
                }
                if (Object.keys(preserved).length > 0) existingMap.set(row.id_visita, preserved);
            }
        }
    }
    console.log(`   🔒 ${existingMap.size} registros con estados a preservar`);

    // Upsert en lotes
    let inserted = 0, updated = 0, skipped = 0;
    const BATCH = 200;

    for (let i = 0; i < uniqueRecords.length; i += BATCH) {
        const batch = uniqueRecords.slice(i, i + BATCH).map(row => {
            const preserved = existingMap.get(row.id_visita);
            return preserved ? { ...row, ...preserved } : row;
        });

        const { data, error } = await supabase
            .from('laboratorios_anatomia_patologica')
            .upsert(batch, {
                onConflict: 'id_visita',
                ignoreDuplicates: false,
            })
            .select('id, created_at, updated_at');

        if (error) {
            console.error('   ❌ Batch error:', error.message);
            skipped += batch.length;
        } else if (data) {
            data.forEach(d => {
                d.created_at === d.updated_at ? inserted++ : updated++;
            });
        }
    }

    const summary = { total: result.recordset.length, inserted, updated, skipped };
    console.log(`   ✅ Laboratorios: ${inserted} nuevos, ${updated} actualizados, ${skipped} errores`);
    return summary;
}

// ═══════════════════════════════════════════════
// SYNC CONSULTAS GUARDIA — SQL Server → Supabase
// Fuente: VLISE_Visitas con categoria (mes en curso dinámico)
// ═══════════════════════════════════════════════
async function syncConsultasGuardia(db, targetMonthStr = null) {
    console.log('\n\ud83c\udfe5 [CONSULTAS] Extrayendo consultas de guardia de SALUS...');

    let y, m;
    if (targetMonthStr) {
        [y, m] = targetMonthStr.split('-');
        y = parseInt(y, 10);
        m = m.padStart(2, '0');
    } else {
        const hoy = new Date();
        y = hoy.getFullYear();
        m = String(hoy.getMonth() + 1).padStart(2, '0');
    }
    const primerDia = `${y}${m}01`;
    // Primer día del próximo mes
    const currentMonthNum = parseInt(m, 10);
    const nextMonth = currentMonthNum + 1 > 12 ? 1 : currentMonthNum + 1;
    const nextYear = nextMonth === 1 ? y + 1 : y;
    const primerDiaSiguiente = `${nextYear}${String(nextMonth).padStart(2, '0')}01`;
    const mesPeriodo = `${y}-${m}`;

    console.log(`   \ud83d\udcc5 Rango: ${primerDia} a ${primerDiaSiguiente} (mes_periodo: ${mesPeriodo})`);

    const req = db.request();
    req.timeout = 120000;
    const result = await req.query(`
        WITH VisitasFiltradas AS (
            SELECT 
                [idVisita],
                [IdPaciente],
                [Cliente],
                [Asistencia],
                [Paciente],
                [NHC],
                [NIF],
                [Agenda],
                CASE 
                    WHEN [Agenda] LIKE '(NEO)%' THEN 'NEO'
                    WHEN [Agenda] LIKE 'GYM%' THEN 'GYM'
                    ELSE [Agenda] 
                END AS [Agrupacion_Agenda],
                [Grupo Agenda],
                [Tipo Visita],
                [TiempoPred],
                [Fecha Visita], 
                [Visita_Especialidad],
                [Hora Inicio Visita Formato Texto] AS [Hora_Visita],
                ROW_NUMBER() OVER(PARTITION BY [idVisita] ORDER BY [Fecha Visita] DESC) AS rn
            FROM [SALUS].[dbo].[VLISE_Visitas con categoria]
            WHERE 
                [Fecha Visita] >= '${primerDia}' 
                AND [Fecha Visita] < '${primerDiaSiguiente}'
                AND LOWER(LTRIM(RTRIM([Asistencia]))) = 'presente' 
                AND [Agenda] IN (
                    'GUARDIA CARDIOLOGICA', 'GUARDIAS CLINICA', 'GUARDIAS GINECOLOGIA', 'GUARDIAS PEDIATRÍA',
                    '(NEO) ROSALES TORRES SILVANA', '(NEO) CASTRO MONICA', '(NEO) VALDEZ MARIA', 
                    '(NEO) DRA. RUARTE, SONIA', '(NEO) DRA. SVRIZ WUCHERER NATALIA ELIZABETH', 
                    '(NEO) DRA. CLAVEL MARISA ANALIA', '(NEO) DR. HERNANDEZ, EDUARDO RAFAEL', 
                    '(NEO) GOMEZ ANDREA', '(NEO) HERNANDEZ, MARIA BELEN', '(NEO) DR. LUNA, HORACIO', 
                    '(NEO) JOFRE, GASTON MARCELO', '(NEO) DRA. CORREA, ANDREA', '(NEO) POSATINI MARIA FERNANDA', 
                    '(NEO) MORAN PATRICIA', '(NEO) MALOSCH, GABRIELA', '(NEO) TEJADA, JOSE LUIS', 
                    '(NEO) DR. RAMELLA, FERNANDO JOSE', '(NEO) DRA. AGUIRRE, VERONICA', 
                    '(NEO) DRA. CORREA, ANDREA-Baja', '(NEO) URIZAR ANALIA', '(NEO) AGUILAR, MARIA EUGENIA', 
                    '(NEO)URIZAR ANALIA', '(NEO) MOLINA, BERTHA BEATRIZ', '(NEO) DOMINGUEZ, GLADYS', 
                    '(NEO) DRA. MATEU MARTA EDITH', '(NEO) DR. FONT GERMAN ALBERTO ', 
                    '(NEO) MANRIQUE CLAUDIA', '(NEO)  DRA.RAMOS GABRIELA', '(NEO) MARTIN, AGUSTINA', 
                    'GYM PREPARTO', 'GYM BARIATRICA'
                )
        )
        SELECT 
            [idVisita],
            [IdPaciente],
            [Cliente],
            [Asistencia],
            [Paciente],
            [NHC],
            [NIF],
            [Agenda],             
            [Agrupacion_Agenda],  
            [Grupo Agenda],
            [Tipo Visita],
            [TiempoPred],
            [Fecha Visita],
            [Visita_Especialidad],
            [Hora_Visita]
        FROM 
            VisitasFiltradas
        WHERE 
            rn = 1
    `);
    console.log(`   \ud83d\udce5 ${result.recordset.length} registros extra\u00eddos`);

    if (result.recordset.length === 0) {
        return { total: 0, inserted: 0, updated: 0, skipped: 0, mesPeriodo };
    }

    // Crear/actualizar registro de importaci\u00f3n
    const { data: importRec } = await supabase
        .from('consultas_imports')
        .upsert({ mes: mesPeriodo, archivo: 'SALUS Sync Autom\u00e1tico', total_registros: result.recordset.length }, { onConflict: 'mes' })
        .select('id')
        .single();
    const importId = importRec?.id || null;

    // Transformar filas
    const records = [];
    for (const r of result.recordset) {
        const idVisita = r.idVisita ? Number(r.idVisita) : null;
        if (!idVisita) continue;

        const fecha = formatDate(r['Fecha Visita']);
        if (!fecha) continue;

        records.push({
            import_id: importId,
            id_visita: idVisita,
            id_paciente: r.IdPaciente ? Number(r.IdPaciente) : null,
            cliente: (r.Cliente || '').trim(),
            asistencia: (r.Asistencia || '').trim(),
            paciente: (r.Paciente || '').trim(),
            nhc: r.NHC || null,
            nif: r.NIF ? String(r.NIF).trim() : null,
            agenda: (r.Agenda || '').trim(),
            agrupacion_agenda: (r.Agrupacion_Agenda || '').trim(),
            grupo_agenda: (r['Grupo Agenda'] || '').trim(),
            tipo_visita: (r['Tipo Visita'] || '').trim(),
            tiempo_pred: r.TiempoPred || null,
            fecha_visita: fecha,
            hora_visita: (r.Hora_Visita || '').trim() || null,
            visita_especialidad: (r.Visita_Especialidad || '').trim(),
            mes_periodo: mesPeriodo,
        });
    }

    // Deduplicar por id_visita
    const deduped = new Map();
    for (const row of records) deduped.set(row.id_visita, row);
    const uniqueRecords = [...deduped.values()];
    console.log(`   \ud83d\udce6 ${uniqueRecords.length} registros \u00fanicos`);

    // Batch upsert
    let inserted = 0, updated = 0, skipped = 0;
    const BATCH = 500;

    for (let i = 0; i < uniqueRecords.length; i += BATCH) {
        const batch = uniqueRecords.slice(i, i + BATCH);
        const { data, error } = await supabase
            .from('consultas_guardia')
            .upsert(batch, { onConflict: 'id_visita', ignoreDuplicates: false })
            .select('id');

        if (error) {
            console.error(`   \u274c Batch ${i} error:`, error.message);
            skipped += batch.length;
        } else if (data) {
            inserted += data.length;
        }
    }

    // Actualizar total en import
    if (importId) {
        await supabase.from('consultas_imports').update({ total_registros: uniqueRecords.length }).eq('id', importId);
    }

    const summary = { total: result.recordset.length, inserted, updated, skipped, mesPeriodo };
    console.log(`   \u2705 Consultas Guardia: ${inserted} nuevas, ${updated} actualizadas, ${skipped} errores (${mesPeriodo})`);
    return summary;
}

// ═══════════════════════════════════════════════════
// SYNC CONVERSIÓN WHATSAPP → TURNOS SALUS (Recepciones)
// Fuente: VLISE_Visitas con categoria (Fecha Hora Creacion + Edad + Asistencia)
// ═══════════════════════════════════════════════════
async function syncSalusTurnosConversion(db, fastSync = false) {
    const daysBack = fastSync ? 7 : 30;
    const desde = new Date();
    desde.setDate(desde.getDate() - daysBack);
    const desdeStr = desde.toISOString().split('T')[0].replace(/-/g, '');

    console.log(`\n📊 [CONVERSION WA] Sincronizando turnos SALUS para embudo WhatsApp (desde ${desdeStr})...`);

    const phoneSet7 = new Set();
    let offset = 0;
    while (true) {
        const { data: batch, error } = await supabase
            .from('whatsapp_messages')
            .select('phone')
            .eq('line_id', 'line_recepciones')
            .range(offset, offset + 999);
        if (error || !batch || batch.length === 0) break;
        for (const row of batch) {
            const d = String(row.phone || '').replace(/\D/g, '');
            if (d.length >= 7) phoneSet7.add(d.slice(-7));
        }
        if (batch.length < 1000) break;
        offset += 1000;
    }

    if (phoneSet7.size === 0) return { matched: 0 };

    const req = db.request();
    req.timeout = 120000;
    const res = await req.query(`
        SELECT
            idVisita, IdPaciente, Paciente, NIF, Edad, Sexo,
            Cliente, Centro, Visita_Especialidad, Responsable,
            [Tipo Visita], [Fecha Visita], [Hora Inicio Visita Formato Texto],
            [Fecha Hora Creacion], [Usuario Creacion Nombre],
            Asistencia, telefono1, telefono2
        FROM [SALUS].[dbo].[VLISE_Visitas con categoria]
        WHERE [Fecha Visita] >= '${desdeStr}' OR [Fecha Hora Creacion] >= '${desdeStr}'
    `);

    const dedup = new Map();
    for (const r of res.recordset) {
        const t1 = String(r.telefono1 || '').replace(/\D/g, '');
        const t2 = String(r.telefono2 || '').replace(/\D/g, '');
        const l1 = t1.length >= 7 ? t1.slice(-7) : null;
        const l2 = t2.length >= 7 ? t2.slice(-7) : null;
        if (!(l1 && phoneSet7.has(l1)) && !(l2 && phoneSet7.has(l2))) continue;
        if (!r.idVisita || !r['Fecha Visita']) continue;

        const tv = String(r['Tipo Visita'] || '').toUpperCase();
        const categoria = tv.includes('CHEQUEO PREVENTIVO') ? 'Chequeo Preventivo'
            : tv.includes('CHEQUEO INFORME') ? 'Chequeo Informe'
                : (tv.includes('(ECO)') || tv.includes('ECOGRAF')) ? 'Ecografía'
                    : 'Otros Ambulatorios';

        dedup.set(Number(r.idVisita), {
            id_visita: Number(r.idVisita),
            id_paciente: r.IdPaciente ? Number(r.IdPaciente) : null,
            paciente: String(r.Paciente || '').trim(),
            dni: r.NIF ? String(r.NIF).trim() : null,
            edad: typeof r.Edad === 'number' && r.Edad >= 0 && r.Edad <= 120 ? r.Edad : null,
            sexo: r.Sexo ? String(r.Sexo).trim() : null,
            obra_social: r.Cliente ? String(r.Cliente).trim() : null,
            centro: r.Centro ? String(r.Centro).trim() : null,
            especialidad: r.Visita_Especialidad ? String(r.Visita_Especialidad).trim() : null,
            medico: r.Responsable ? String(r.Responsable).trim() : null,
            tipo_visita: r['Tipo Visita'] ? String(r['Tipo Visita']).trim() : null,
            categoria_turno: categoria,
            fecha_visita: r['Fecha Visita'] instanceof Date ? r['Fecha Visita'].toISOString().slice(0, 10) : String(r['Fecha Visita']).slice(0, 10),
            hora_visita: r['Hora Inicio Visita Formato Texto'] ? String(r['Hora Inicio Visita Formato Texto']).slice(0, 5) : null,
            fecha_creacion: r['Fecha Hora Creacion'] instanceof Date ? r['Fecha Hora Creacion'].toISOString() : (r['Fecha Hora Creacion'] ? String(r['Fecha Hora Creacion']) : null),
            usuario_creacion: r['Usuario Creacion Nombre'] ? String(r['Usuario Creacion Nombre']).trim() : null,
            asistencia: r.Asistencia ? String(r.Asistencia).trim() : null,
            telefono1: t1.length >= 7 ? t1 : null,
            telefono2: t2.length >= 7 ? t2 : null,
            tel1_last7: l1,
            tel2_last7: l2,
            synced_at: new Date().toISOString(),
        });
    }

    const rows = [...dedup.values()];
    for (let i = 0; i < rows.length; i += 500) {
        const chunk = rows.slice(i, i + 500);
        const { error } = await supabase
            .from('salus_turnos_conversion')
            .upsert(chunk, { onConflict: 'id_visita' });
        if (error) console.error('   ❌ Error upsert salus_turnos_conversion:', error.message);
    }
    console.log(`   ✅ [CONVERSION WA] ${rows.length} turnos sincronizados.`);
    return { matched: rows.length };
}

// ═══════════════════════════════════════════════════
// SYNC RECEPCIONES VISITAS — SQL Server → Supabase
// Fuente: TABLEAU_Visitas ordenadas por agenda (CHQ + ECO)
// ═══════════════════════════════════════════════════
async function syncRecepcionesVisitas(db, fastSync = false) {
    console.log(`\n🏥 [RECEPCIONES] Extrayendo visitas CHQ/ECO de SALUS... (fastSync: ${fastSync})`);

    const daysBack = fastSync ? 7 : 30;
    const desde = new Date();
    desde.setDate(desde.getDate() - daysBack);
    const desdeStr = desde.toISOString().split('T')[0].replace(/-/g, '');

    const hastaClause = fastSync
        ? "AND [FECHA] <= CONVERT(VARCHAR(8), DATEADD(DAY, 15, GETDATE()), 112)"
        : "";

    const req = db.request();
    req.timeout = 120000;
    const result = await req.query(`
        SELECT 
              [TIPO AGENDA]
              ,[FECHA]
              ,[HORA]
              ,REPLACE(REPLACE([TIPO VISITA], CHAR(13), ' '), CHAR(10), ' ') AS [TIPO VISITA]
              ,[NHC]
              ,[NIF] AS [DNI]
              ,[PACIENTE]
              ,[CLIENTE] AS [Obra Social]
              ,REPLACE(REPLACE([MOTIVO], CHAR(13), ' '), CHAR(10), ' ') AS [MOTIVO]
              
              -- LÓGICA DE ASISTENCIA: si ayer y nula → Ausente
              ,CASE 
                  WHEN CAST([FECHA] AS DATE) = CAST(DATEADD(day, -1, GETDATE()) AS DATE) AND [ASISTENCIA] IS NULL THEN 'Ausente'
                  ELSE [ASISTENCIA] 
               END AS [ASISTENCIA]

              ,[MEDICO]
              ,[DIRECCION PACIENTE]
              ,[POBLACION PACIENTE] AS [Departamento]
              
              -- LIMPIEZA TELEFONO 1
              ,CASE 
                  WHEN NULLIF(LTRIM(RTRIM([TELEFONO1 PACIENTE])), '') IS NULL THEN [TELEFONO1 PACIENTE] 
                  WHEN [TELEFONO1 PACIENTE] LIKE '549%' THEN [TELEFONO1 PACIENTE] 
                  WHEN [TELEFONO1 PACIENTE] LIKE '15%' THEN STUFF([TELEFONO1 PACIENTE], 1, 2, '549264') 
                  ELSE '549' + [TELEFONO1 PACIENTE] 
               END AS [TELEFONO1 PACIENTE]
               
              -- LIMPIEZA TELEFONO 2
              ,CASE 
                  WHEN NULLIF(LTRIM(RTRIM([TELEFONO2 PACIENTE])), '') IS NULL THEN [TELEFONO2 PACIENTE] 
                  WHEN [TELEFONO2 PACIENTE] LIKE '549%' THEN [TELEFONO2 PACIENTE] 
                  WHEN [TELEFONO2 PACIENTE] LIKE '15%' THEN STUFF([TELEFONO2 PACIENTE], 1, 2, '549264') 
                  ELSE '549' + [TELEFONO2 PACIENTE] 
               END AS [TELEFONO2 PACIENTE]

              ,REPLACE(REPLACE([COMENTARIOS], CHAR(13), ' '), CHAR(10), ' ') AS [COMENTARIOS]
              ,[ESPECIALIDAD]
              ,[Centro]
          FROM [SALUS].[dbo].[TABLEAU_Visitas ordenadas por agenda]
          WHERE [FECHA] >= '${desdeStr}'
            ${hastaClause}
            AND (
                  [TIPO VISITA] LIKE '%(CHQ) CHEQUEO PREVENTIVO%' 
                  OR [TIPO VISITA] LIKE '%(CHQ) CHEQUEO INFORME%'
                  OR [TIPO VISITA] LIKE '%(ECO)%'
                );
    `);
    console.log(`   📥 ${result.recordset.length} registros extraídos (desde ${desdeStr})`);

    if (result.recordset.length === 0) {
        return { total: 0, inserted: 0, skipped: 0 };
    }

    // Transformar filas
    const records = [];
    for (const r of result.recordset) {
        const paciente = r.PACIENTE?.trim();
        if (!paciente) continue;

        const fecha = formatDate(r.FECHA);
        if (!fecha) continue;

        // Normalizar teléfonos (ya vienen limpios del SQL, pero aseguramos formato)
        const tel1Raw = r['TELEFONO1 PACIENTE'] ? String(r['TELEFONO1 PACIENTE']).replace(/\D/g, '') : null;
        const tel2Raw = r['TELEFONO2 PACIENTE'] ? String(r['TELEFONO2 PACIENTE']).replace(/\D/g, '') : null;

        // Extraer hora como string
        let hora = null;
        if (r.HORA) {
            if (r.HORA instanceof Date) {
                const h = r.HORA.getUTCHours();
                const mn = r.HORA.getUTCMinutes();
                hora = `${String(h).padStart(2, '0')}:${String(mn).padStart(2, '0')}`;
            } else {
                const timeStr = String(r.HORA);
                const hMatch = timeStr.match(/(\d{1,2}):(\d{2})/);
                if (hMatch) hora = `${hMatch[1].padStart(2, '0')}:${hMatch[2]}`;
            }
        }

        records.push({
            tipo_agenda: r['TIPO AGENDA']?.trim() || null,
            fecha,
            hora,
            tipo_visita: r['TIPO VISITA']?.trim() || null,
            nhc: r.NHC ? String(r.NHC).trim() : null,
            dni: r.DNI ? String(r.DNI).trim() : null,
            paciente,
            obra_social: r['Obra Social']?.trim() || null,
            motivo: r.MOTIVO?.trim() || null,
            asistencia: r.ASISTENCIA?.trim() || null,
            medico: r.MEDICO?.trim() || null,
            direccion: r['DIRECCION PACIENTE']?.trim() || null,
            departamento: r.Departamento?.trim() || null,
            telefono1: tel1Raw || null,
            telefono2: tel2Raw || null,
            comentarios: r.COMENTARIOS?.trim() || null,
            especialidad: r.ESPECIALIDAD?.trim() || null,
            centro: r.Centro?.trim() || null,
        });
    }

    console.log(`   📦 ${records.length} registros válidos`);

    // Estrategia: delete-insert para el rango de fechas activo
    // Detectar rango de fechas en los datos
    const fechas = [...new Set(records.map(r => r.fecha))].sort();
    const fechaMin = fechas[0];
    const fechaMax = fechas[fechas.length - 1];

    const { error: delError } = await supabase
        .from('recepciones_visitas')
        .delete()
        .gte('fecha', fechaMin)
        .lte('fecha', fechaMax);

    if (delError) {
        console.error(`   ⚠️ Error al limpiar rango:`, delError.message);
    } else {
        console.log(`   🗑️ Datos limpiados (${fechaMin} a ${fechaMax})`);
    }

    // Insert en lotes
    let inserted = 0, skipped = 0;
    const BATCH = 500;

    for (let i = 0; i < records.length; i += BATCH) {
        const batch = records.slice(i, i + BATCH);
        const { data, error } = await supabase
            .from('recepciones_visitas')
            .insert(batch)
            .select('id');

        if (error) {
            console.error(`   ❌ Batch ${Math.floor(i / BATCH) + 1} error:`, error.message);
            skipped += batch.length;
        } else if (data) {
            inserted += data.length;
        }
    }

    const summary = { total: result.recordset.length, inserted, skipped, fechaMin, fechaMax };
    console.log(`   ✅ Recepciones: ${inserted} registros sincronizados, ${skipped} errores (${fechaMin} a ${fechaMax})`);
    return summary;
}

// ENDPOINT PRINCIPAL: SYNC TODO
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// ═══════════════════════════════════════════════════
// CÁLCULO DE TRIAGE AVANZADO
// Evalúa las reglas de facturación (Rojo > Amarillo > Verde)
// ═══════════════════════════════════════════════════
async function calcularTriageAvanzado() {
    console.log('\n🚦 [TRIAGE] Recalculando triage de facturación...');

    // Obtenemos todas las altas desde mayo 2026 (con paginación para evitar el límite de 1000)
    let altas = [];
    let from = 0;
    const step = 1000;
    let fetchMore = true;

    while (fetchMore) {
        const { data, error } = await supabase
            .from('altas_administrativas')
            .select('id, numero_admision, especialidad, doctor, fecha_ingreso, fecha_alta, cantidad_procedimientos, triage_facturacion')
            .gte('fecha_ingreso', '2026-05-01')
            .range(from, from + step - 1);

        if (error) {
            console.error('   ❌ Error obteniendo altas para triage:', error.message);
            return { error: error.message };
        }

        altas = altas.concat(data);
        if (data.length < step) {
            fetchMore = false;
        } else {
            from += step;
        }
    }

    let actualizadas = 0;
    const batchUpdates = [];

    for (const alta of altas) {
        const esp = (alta.especialidad || '').toUpperCase();
        const doc = (alta.doctor || '').toUpperCase();
        const procs = alta.cantidad_procedimientos || 0;

        let diasInternacion = 0;
        if (alta.fecha_ingreso && alta.fecha_alta) {
            const a = new Date(alta.fecha_ingreso + 'T12:00:00');
            const b = new Date(alta.fecha_alta + 'T12:00:00');
            diasInternacion = Math.max(0, Math.round((b - a) / (1000 * 60 * 60 * 24)));
        }

        let nuevoTriage = 'Verde'; // Default

        // 🔴 Reglas ROJO
        const esTerapia = esp.includes('TERAPIA INTENSIVA');
        if (esp.includes('NEUROCIRUGIA') || esp.includes('NEUROCIRUGÍA')) {
            if (doc.includes('PONS')) nuevoTriage = 'Rojo';
        } else if (esp.includes('CARDIOVASCULAR')) {
            nuevoTriage = 'Rojo';
        } else if (esTerapia && diasInternacion > 20) {
            nuevoTriage = 'Rojo';
        } else if (esTerapia && procs >= 1) {
            nuevoTriage = 'Rojo';
        } else if (procs > 2) {
            nuevoTriage = 'Rojo';
        }
        // 🟢 Regla Excepción GINECOLOGIA (prioridad sobre amarillo)
        else if ((esp.includes('GINECOLOGIA') || esp.includes('GINECOLOGÍA')) && procs <= 2) {
            nuevoTriage = 'Verde';
        }
        // 🟡 Reglas AMARILLO
        else if (esp.includes('HEMODINAMIA') || esp.includes('MAXILOFACIAL') || esp.includes('PLASTICA') || esp.includes('PLÁSTICA')) {
            nuevoTriage = 'Amarillo';
        } else if (esTerapia && diasInternacion >= 5 && diasInternacion <= 20) {
            nuevoTriage = 'Amarillo';
        } else if (procs === 1 || procs === 2) {
            nuevoTriage = 'Amarillo';
        }
        // 🟢 Reglas VERDE (resto cae por defecto en Verde, pero explicitamos por legibilidad)
        else if (esp.includes('CLINICA MEDICA') || esp.includes('CLÍNICA MÉDICA') || esp.includes('SHOCK ROOM')) {
            nuevoTriage = 'Verde';
        } else if (esTerapia && diasInternacion < 5) {
            nuevoTriage = 'Verde';
        }

        if (alta.triage_facturacion !== nuevoTriage) {
            batchUpdates.push({ id: alta.id, triage_facturacion: nuevoTriage });
        }
    }

    if (batchUpdates.length > 0) {
        console.log(`   🔄 Actualizando triage en ${batchUpdates.length} altas...`);
        const CHUNK = 25;
        for (let i = 0; i < batchUpdates.length; i += CHUNK) {
            const chunk = batchUpdates.slice(i, i + CHUNK);
            const promises = chunk.map(update =>
                supabase
                    .from('altas_administrativas')
                    .update({ triage_facturacion: update.triage_facturacion })
                    .eq('id', update.id)
            );
            const responses = await Promise.all(promises);
            for (const res of responses) {
                if (res.error) {
                    console.error(`   ❌ Error update triage:`, res.error.message);
                } else {
                    actualizadas++;
                }
            }
        }
    }

    console.log(`   ✅ Triage avanzado calculado: ${actualizadas} altas actualizadas`);
    return { actualizadas };
}

let syncInProgress = false;
let lastSyncCompletedAt = null;
let currentSyncTask = 'Inactivo';

async function updateServerTask(taskName) {
    currentSyncTask = taskName;
    try {
        await supabase.from('salus_sync_server_status').update({
            current_task: taskName
        }).eq('id', 'primary');
    } catch (_) { }
}

async function performFullSync(fastSync = false) {
    if (syncInProgress) {
        throw new Error('Ya hay una sincronización en curso. Espere a que termine.');
    }

    syncInProgress = true;
    const startTime = Date.now();
    console.log(`\n🚀 ▬▬▬ SINCRONIZACIÓN ${fastSync ? 'RÁPIDA' : 'COMPLETA'} INICIADA ▬▬▬ `);

    const results = {};

    try {
        const getDb = async () => await getPool();

        // Prioridad 0: Turnos Activos (Chatbot Contact Center) y Altas Administrativas (tardan ~4s y son tiempo real)
        try {
            console.log('🔄 [Turnos Activos & Online] Sincronizando prioritariamente turnos próximos con Supabase...');
            results.turnosActivos = await syncTurnosActivos(await getDb(), supabase);
        } catch (err) {
            console.error('❌ Error en sincronización prioritaria de turnos activos:', err.message);
            results.turnosActivos = { error: err.message };
        }

        try {
            results.cirugias = await syncCirugias(await getDb());
        } catch (err) {
            console.error('âŒ Error en cirugías:', err.message);
            results.cirugias = { error: err.message };
        }

        try {
            results.presupuestos = await syncPresupuestos(await getDb(), fastSync);
        } catch (err) {
            console.error('âŒ Error en presupuestos:', err.message);
            results.presupuestos = { error: err.message };
        }

        try {
            results.deudas = await syncDeudas(await getDb(), fastSync);
        } catch (err) {
            console.error('âŒ Error en deudas:', err.message);
            results.deudas = { error: err.message };
        }

        try {
            results.cobros = await syncCobros(await getDb(), fastSync);
        } catch (err) {
            console.error('Error en cobros:', err.message);
            results.cobros = { error: err.message };
        }

        try {
            results.notasCredito = await syncNotasCredito(await getDb(), fastSync);
        } catch (err) {
            console.error('Error en notas de credito:', err.message);
            results.notasCredito = { error: err.message };
        }

        try {
            results.altas = await syncAltasAdministrativas(await getDb(), fastSync);
        } catch (err) {
            console.error('❌ Error en altas administrativas:', err.message);
            results.altas = { error: err.message };
        }

        try {
            results.uci = await syncUci(await getDb(), fastSync);
        } catch (err) {
            console.error('❌ Error en UCI:', err.message);
            results.uci = { error: err.message };
        }

        try {
            results.fojaQuirurgica = await syncFojaQuirurgica(await getDb(), fastSync);
        } catch (err) {
            console.error('❌ Error en foja quirúrgica:', err.message);
            results.fojaQuirurgica = { error: err.message };
        }

        try {
            results.facturacionInternada = await syncFacturacionInternada(await getDb(), fastSync);
        } catch (err) {
            console.error('❌ Error en facturación internada:', err.message);
            results.facturacionInternada = { error: err.message };
        }

        try {
            results.facturacion = await syncFacturacionSede(await getDb());
        } catch (err) {
            console.error('❌ Error en facturación sede:', err.message);
            results.facturacion = { error: err.message };
        }

        try {
            results.visitas = await syncVisitasSede(await getDb());
        } catch (err) {
            console.error('❌ Error en visitas sede:', err.message);
            results.visitas = { error: err.message };
        }

        try {
            results.asociaciones = await syncAsociacionesCirugias(await getDb(), fastSync);
        } catch (err) {
            console.error('Error en asociaciones:', err.message);
            results.asociaciones = { error: err.message };
        }

        try {
            results.laboratorios = await syncLaboratorios(await getDb(), fastSync);
        } catch (err) {
            console.error('Error en laboratorios:', err.message);
            results.laboratorios = { error: err.message };
        }

        try {
            results.consultasGuardia = await syncConsultasGuardia(await getDb());
        } catch (err) {
            console.error('Error en consultas guardia:', err.message);
            results.consultasGuardia = { error: err.message };
        }

        try {
            results.recepciones = await syncRecepcionesVisitas(await getDb(), fastSync);
        } catch (err) {
            console.error('Error en recepciones:', err.message);
            results.recepciones = { error: err.message };
        }

        try {
            results.salusTurnosConversion = await syncSalusTurnosConversion(await getDb(), fastSync);
        } catch (err) {
            console.error('Error en salus_turnos_conversion:', err.message);
            results.salusTurnosConversion = { error: err.message };
        }

        try {
            results.triage = await calcularTriageAvanzado();
        } catch (err) {
            console.error('❌ Error en cálculo de triage:', err.message);
            results.triage = { error: err.message };
        }

        try {
            results.censoCamas = await syncCensoCamas();
        } catch (err) {
            console.error('❌ Error en censo de camas:', err.message);
            results.censoCamas = { error: err.message };
        }

        try {
            const d15 = new Date();
            d15.setDate(d15.getDate() - 15);
            const dynamicDate = d15.toISOString().split('T')[0];
            const fromKine = fastSync ? dynamicDate : '2026-08-01';
            results.kinesiologiaUci = await syncKinesiologiaUci(fromKine);
        } catch (err) {
            console.error('❌ Error en kinesiología UCI:', err.message);
            results.kinesiologiaUci = { error: err.message };
        }

        try {
            const d15 = new Date();
            d15.setDate(d15.getDate() - 15);
            const dynamicDate = d15.toISOString().split('T')[0];
            const fromDiag = fastSync ? dynamicDate : '2026-02-01';
            results.diagnosticos = await syncDiagnosticos(fromDiag);
        } catch (err) {
            console.error('❌ Error en diagnósticos:', err.message);
            results.diagnosticos = { error: err.message };
        }

        try {
            console.log('🔄 [Turnos Online] Sincronizando alertas de turnos duplicados con SALUS...');
            results.turnosOnline = await syncTurnosOnlineToSupabase(await getDb(), { days: fastSync ? 2 : 4, supabaseClient: supabase });
        } catch (err) {
            console.error('❌ Error en sincronización de turnos online:', err.message);
            results.turnosOnline = { error: err.message };
        }

        try {
            console.log('🔄 [Turnos Activos & Online] Sincronizando todos los turnos próximos y citas online con Supabase...');
            results.turnosActivos = await syncTurnosActivos(await getDb(), supabase);
        } catch (err) {
            console.error('❌ Error en sincronización de turnos activos:', err.message);
            results.turnosActivos = { error: err.message };
        }

        try {
            console.log('🔄 [Censo Camas UCI] Sincronizando censo y ocupación de camas con SALUS...');
            results.censoCamas = await syncCensoCamas();
        } catch (err) {
            console.error('❌ Error en sincronización de censo de camas:', err.message);
            results.censoCamas = { error: err.message };
        }

        try {
            console.log('🔄 [Gobernanza UCI / Guardia / Camas / VLISE] Sincronizando indicadores de Gobernanza con SALUS...');
            results.gobernanza = await runDailySync({ skipDoctors: true });
        } catch (err) {
            console.error('❌ Error en sincronización de Gobernanza:', err.message);
            results.gobernanza = { error: err.message };
        }

        const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
        console.log(`\n–… ▬▬▬▬▬ SINCRONIZACIÓN COMPLETADA en ${elapsed}s ▬▬▬▬▬ \n`);

        console.log(`
         ___  _____
       .'/,-Y"     "~-.
       l.Y             ^.
       /\\               _\\_
      i            ___/"   "\\
      |          /"   "\\   o !
      l         ]     o !__./
       \\ _  _    \\.___./    "~\\
        X \\/ \\            ___./
       ( \\ ___.   _..--~~"   ~\\\`-.
        \\\` Z,--   /               \\
          \\__.  (   /       ______)
            \\   l  /-----~~" /
             Y   \\          /
             |    "x______.^
             |           \\
             j            Y

    –¨ "Â¡Mmm... Deudas y Presupuestos frescos!" –¨
        `);

        lastSyncCompletedAt = new Date().toISOString();
        return {
            success: true,
            elapsed: `${elapsed}s`,
            timestamp: lastSyncCompletedAt,
            results,
        };
    } finally {
        syncInProgress = false;
        await updateServerTask('Inactivo');
    }
}

app.get('/api/salus/sync-all', async (req, res) => {
    if (syncInProgress) {
        return res.status(429).json({ success: false, error: 'Ya hay una sincronización en curso. Espere a que termine.' });
    }

    try {
        const fastSync = req.query.fast === 'true';
        const responseData = await performFullSync(fastSync);
        res.json(responseData);
    } catch (err) {
        console.error('❌ Error en sync-all:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// â”€â”€ Endpoints individuales â”€â”€
app.get('/api/salus/sync/uci', async (req, res) => {
    try { const db = await getPool(); res.json({ success: true, results: await syncUci(db, req.query.fast === 'true') }); }
    catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

app.get('/api/salus/sync/altas', async (req, res) => {
    try { const db = await getPool(); res.json({ success: true, results: await syncAltasAdministrativas(db, req.query.fast === 'true') }); }
    catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

app.get('/api/salus/sync/foja', async (req, res) => {
    try { const db = await getPool(); res.json({ success: true, results: await syncFojaQuirurgica(db, req.query.fast === 'true') }); }
    catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

app.get('/api/salus/sync/cirugias', async (req, res) => {
    try { const db = await getPool(); res.json({ success: true, results: await syncCirugias(db) }); }
    catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

app.get('/api/salus/sync/presupuestos', async (req, res) => {
    try { const db = await getPool(); res.json({ success: true, results: await syncPresupuestos(db, req.query.fast === 'true') }); }
    catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

app.get('/api/salus/sync/deudas', async (req, res) => {
    try { const db = await getPool(); res.json({ success: true, results: await syncDeudas(db, req.query.fast === 'true') }); }
    catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

app.get('/api/salus/sync/cobros', async (req, res) => {
    try { const db = await getPool(); res.json({ success: true, results: await syncCobros(db, req.query.fast === 'true') }); }
    catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

app.get('/api/salus/sync/notas-credito', async (req, res) => {
    try { const db = await getPool(); res.json({ success: true, results: await syncNotasCredito(db, req.query.fast === 'true') }); }
    catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

app.get('/api/salus/sync/facturacion-internada', async (req, res) => {
    try { const db = await getPool(); res.json({ success: true, results: await syncFacturacionInternada(db, req.query.fast === 'true') }); }
    catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

app.get('/api/salus/sync/facturacion', async (req, res) => {
    try { const db = await getPool(); res.json({ success: true, results: await syncFacturacionSede(db) }); }
    catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

app.get('/api/salus/sync/visitas', async (req, res) => {
    try { const db = await getPool(); res.json({ success: true, results: await syncVisitasSede(db) }); }
    catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

app.get('/api/salus/sync/asociaciones', async (req, res) => {
    try { const db = await getPool(); res.json({ success: true, results: await syncAsociacionesCirugias(db, req.query.fast === 'true') }); }
    catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

app.get('/api/salus/sync/laboratorios', async (req, res) => {
    try { const db = await getPool(); res.json({ success: true, results: await syncLaboratorios(db, req.query.fast === 'true') }); }
    catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

app.get('/api/salus/sync/consultas-guardia', async (req, res) => {
    try { const db = await getPool(); res.json({ success: true, results: await syncConsultasGuardia(db) }); }
    catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

app.get('/api/salus/sync/consultas', async (req, res) => {
    try {
        const db = await getPool();
        const result = await syncConsultasGuardia(db, req.query.month);
        res.json({ success: true, data: result });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get('/api/salus/sync/recepciones', async (req, res) => {
    try { const db = await getPool(); res.json({ success: true, results: await syncRecepcionesVisitas(db, req.query.fast === 'true') }); }
    catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

app.get('/api/salus/sync/facturacion-internada', async (req, res) => {
    try { const db = await getPool(); res.json({ success: true, results: await syncFacturacionInternada(db, req.query.fast === 'true') }); }
    catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

app.get('/api/salus/sync/diagnosticos', async (req, res) => {
    try {
        const { syncDiagnosticos } = await import('./sync_diagnosticos.mjs');
        const fromDate = req.query.from || '2026-06-01';
        const result = await syncDiagnosticos(fromDate);
        res.json({ success: true, results: result });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get('/api/salus/sync/censo-camas', async (req, res) => {
    try {
        const result = await syncCensoCamas();
        res.json({ success: true, results: result });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get('/api/salus/sync/kinesiologia-uci', async (req, res) => {
    try {
        const fromDate = req.query.from || (req.query.fast === 'true' ? '2026-09-01' : '2026-08-01');
        const result = await syncKinesiologiaUci(fromDate);
        res.json({ success: true, results: result });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get('/api/salus/sync/pacientes', async (req, res) => {
    try {
        const days = req.query.days ? Number(req.query.days) : (req.query.fast === 'true' ? 7 : 30);
        const fromDate = req.query.from || (req.query.all === 'true' ? '2026-06-01' : null);
        const result = await syncPacientes({ days, fromDate, all: req.query.all === 'true' });
        res.json({ success: true, results: result });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get('/api/salus/sync/paciente/:ident', async (req, res) => {
    try {
        const result = await syncSinglePaciente(req.params.ident);
        res.json(result);
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// â”€â”€ Health check â”€â”€
app.get('/api/salus/health', async (req, res) => {
    try {
        const db = await getPool();
        await db.request().query('SELECT 1 AS ok');
        res.json({ success: true, connected: true, server: '128.223.16.29:2450', supabase: supabaseUrl ? 'configured' : 'missing' });
    } catch (err) {
        res.json({ success: false, connected: false, error: err.message });
    }
});

// ── Búsqueda de Paciente en Tiempo Real (Kiosco / Tótem / Contact Center) ──
app.get('/api/salus/paciente/:dni', async (req, res) => {
    try {
        const rawDni = String(req.params.dni || '').trim();
        const cleanDni = rawDni.replace(/\D/g, '');
        if (!cleanDni || cleanDni.length < 5) {
            return res.status(400).json({ success: false, error: 'DNI inválido' });
        }

        const db = await getPool();
        const result = await db.request()
            .input('dni', sql.VarChar(50), cleanDni)
            .query(`
                SELECT TOP 1
                    id,
                    nombre,
                    nombre1,
                    nombre2,
                    NIF,
                    NHC,
                    mutua,
                    telefono1,
                    FechaNacimiento,
                    DATEDIFF(hour, FechaNacimiento, GETDATE())/8766 AS edad
                FROM PR_FICHA_PACIENTE_QRY
                WHERE tipoEntidad = 1
                  AND (NIF = @dni OR NIF LIKE '%' + @dni)
            `);

        if (result.recordset && result.recordset.length > 0) {
            const p = result.recordset[0];
            const paciente = {
                id: p.id,
                id_paciente: p.id,
                nombre: p.nombre,
                nombre1: p.nombre1,
                nombre2: p.nombre2,
                dni: p.NIF,
                nhc: p.NHC,
                mutua: p.mutua,
                coseguro: p.mutua,
                telefono: p.telefono1,
                fecha_nacimiento: p.FechaNacimiento,
                edad: p.edad
            };

            // Cachear en Supabase hospital_pacientes en segundo plano
            try {
                await supabase.from('hospital_pacientes').upsert({
                    id_paciente: p.id,
                    nombre: p.nombre,
                    dni: cleanDni,
                    nhc: p.NHC,
                    telefono: p.telefono1,
                    coseguro: p.mutua,
                    fecha_nacimiento: p.FechaNacimiento,
                    edad: p.edad,
                    updated_at: new Date().toISOString()
                }, { onConflict: 'id_paciente' });
            } catch (cacheErr) {
                console.warn('Error cacheando en hospital_pacientes:', cacheErr.message);
            }

            return res.json({ success: true, paciente });
        }

        return res.json({ success: true, paciente: null });
    } catch (err) {
        console.error('Error buscando paciente en SALUS:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── Búsqueda de Grupo Familiar / Pacientes por Teléfono en Tiempo Real (SALUS) ──
app.get('/api/salus/familiares/:telefono', async (req, res) => {
    try {
        const rawTel = String(req.params.telefono || '').trim();
        let cleanTel = rawTel.replace(/\D/g, '');
        if (cleanTel.startsWith('549')) cleanTel = cleanTel.slice(3);
        else if (cleanTel.startsWith('54')) cleanTel = cleanTel.slice(2);

        // Tomar los últimos 7 dígitos centrales para coincidencia de teléfono local (ej: 5438114)
        const coreTel = cleanTel.slice(-7);
        if (!coreTel || coreTel.length < 6) {
            return res.status(400).json({ success: false, error: 'Teléfono inválido' });
        }

        const db = await getPool();
        const result = await db.request()
            .input('tel', sql.VarChar(50), coreTel)
            .query(`
                SELECT 
                    id,
                    nombre,
                    nombre1,
                    nombre2,
                    NIF AS dni,
                    NHC AS nhc,
                    mutua AS coseguro,
                    telefono1 AS telefono,
                    telefono2,
                    FechaNacimiento,
                    DATEDIFF(hour, FechaNacimiento, GETDATE())/8766 AS edad
                FROM PR_FICHA_PACIENTE_QRY
                WHERE tipoEntidad = 1
                  AND (telefono1 LIKE '%' + @tel + '%' OR telefono2 LIKE '%' + @tel + '%')
                ORDER BY FechaNacimiento ASC
            `);

        if (result.recordset && result.recordset.length > 0) {
            const seen = new Set();
            const familiares = [];
            for (const p of result.recordset) {
                const key = p.dni || p.id;
                if (key && !seen.has(key)) {
                    seen.add(key);
                    familiares.push({
                        id_paciente: p.id,
                        nombre: p.nombre,
                        nombre1: p.nombre1,
                        nombre2: p.nombre2,
                        dni: p.dni,
                        nhc: p.nhc,
                        coseguro: p.coseguro,
                        telefono: p.telefono || p.telefono2,
                        fecha_nacimiento: p.FechaNacimiento,
                        edad: p.edad
                    });
                }
            }

            // Ordenar: primero adultos de 18+ (priorizando titulares), luego menores
            familiares.sort((a, b) => {
                const edadA = a.edad || 0;
                const edadB = b.edad || 0;
                const isAdultA = edadA >= 18;
                const isAdultB = edadB >= 18;
                if (isAdultA && !isAdultB) return -1;
                if (!isAdultA && isAdultB) return 1;
                if (isAdultA && isAdultB) return edadA - edadB;
                return edadB - edadA;
            });

            // Auto-upsert de cada familiar en Supabase hospital_pacientes en segundo plano
            (async () => {
                for (const f of familiares) {
                    try {
                        await supabase.from('hospital_pacientes').upsert({
                            id_paciente: f.id_paciente,
                            nombre: f.nombre,
                            dni: f.dni,
                            nhc: f.nhc,
                            telefono: f.telefono,
                            coseguro: f.coseguro,
                            fecha_nacimiento: f.fecha_nacimiento,
                            edad: f.edad,
                            updated_at: new Date().toISOString()
                        }, { onConflict: 'id_paciente' });
                    } catch (e) {
                        console.warn('Cache familiar error:', e.message);
                    }
                }
            })().catch(() => { });

            return res.json({ success: true, familiares });
        }

        return res.json({ success: true, familiares: [] });
    } catch (err) {
        console.error('Error buscando familiares en SALUS:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// Sincronización de notas diarias, honorarios y consultorios de prestadores para Contact Center
app.get('/api/contact-center/sync-doctor-parameters', async (req, res) => {
    try {
        console.log('🔄 Disparando sincronización de parámetros de médicos (Contact Center)...');
        const result = await syncDoctorParameters();
        res.json({ success: true, ...result });
    } catch (err) {
        console.error('Error sincronizando parámetros de médicos:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// Limpieza de duplicados de asociaciones por fecha inconsistente
app.get('/api/salus/cleanup/asociaciones-dups', async (req, res) => {
    try {
        console.log('Buscando duplicados de asociaciones por fecha inconsistente...');

        const { data: all, error } = await supabase
            .from('asociaciones_cirugias')
            .select('id, fecha_realizacion, nombre_paciente, nombre_cirugia, dni, docs_completos, en_carrito, constancia_id, created_at')
            .order('created_at', { ascending: false });

        if (error) throw error;

        // Agrupar por nombre_paciente + nombre_cirugia + dni (sin fecha)
        const groups = new Map();
        for (const row of all) {
            const key = `${(row.nombre_paciente || '').toUpperCase()}|${(row.nombre_cirugia || '').toUpperCase()}|${row.dni || ''}`;
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(row);
        }

        // Detectar duplicados: mismo key con fechas donde dia y mes estan invertidos
        const toDelete = [];
        const dupsFound = [];

        for (const [key, rows] of groups) {
            if (rows.length < 2) continue;

            for (let i = 0; i < rows.length; i++) {
                for (let j = i + 1; j < rows.length; j++) {
                    const a = rows[i], b = rows[j];
                    const [aY, aM, aD] = (a.fecha_realizacion || '').split('-');
                    const [bY, bM, bD] = (b.fecha_realizacion || '').split('-');

                    // Verificar si las fechas son inversion de dia/mes
                    if (aY === bY && aM === bD && aD === bM && aM !== aD) {
                        const aHasWork = a.docs_completos || a.en_carrito || a.constancia_id;
                        const bHasWork = b.docs_completos || b.en_carrito || b.constancia_id;

                        let keep, remove;
                        if (aHasWork && !bHasWork) {
                            keep = a; remove = b;
                        } else if (bHasWork && !aHasWork) {
                            keep = b; remove = a;
                        } else {
                            keep = new Date(a.created_at) > new Date(b.created_at) ? a : b;
                            remove = keep === a ? b : a;
                        }

                        dupsFound.push({
                            paciente: a.nombre_paciente,
                            cirugia: a.nombre_cirugia,
                            fecha_keep: keep.fecha_realizacion,
                            fecha_remove: remove.fecha_realizacion,
                            id_keep: keep.id,
                            id_remove: remove.id,
                        });
                        toDelete.push(remove.id);
                    }
                }
            }
        }

        console.log(`   ${dupsFound.length} duplicados encontrados`);

        const execute = req.query.execute === 'true';
        let deleted = 0;

        if (execute && toDelete.length > 0) {
            const BATCH = 50;
            for (let i = 0; i < toDelete.length; i += BATCH) {
                const batch = toDelete.slice(i, i + BATCH);
                const { error: delErr } = await supabase
                    .from('asociaciones_cirugias')
                    .delete()
                    .in('id', batch);
                if (delErr) console.error('   Error borrando batch:', delErr.message);
                else deleted += batch.length;
            }
            console.log(`   ${deleted} duplicados eliminados`);
        }

        res.json({
            success: true,
            duplicates_found: dupsFound.length,
            details: dupsFound,
            deleted: execute ? deleted : 0,
            message: execute
                ? `${deleted} duplicados eliminados`
                : `${dupsFound.length} duplicados encontrados. Agrega ?execute=true para eliminarlos.`,
        });
    } catch (err) {
        console.error('Error limpiando duplicados:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── Sincronizador de Métricas de Incentivos Contact Center hacia Supabase ──
export async function syncIncentivosContactCenterToSupabase(periodo) {
    try {
        const poolInst = await getPool();
        const { getIncentivosContactCenter: getIncentivosFresh } = await import(`./incentivos_contact_center.mjs?v=${Date.now()}`);
        const data = await getIncentivosFresh(poolInst, { periodo });
        if (data) {
            await supabase.from('app_config').upsert({
                key: `cc_incentivo_${periodo}`,
                value: JSON.stringify({ ...data, synced_at: new Date().toISOString() }),
                label: `Métricas de Incentivos Contact Center ${periodo}`,
                category: 'incentivos_contact_center',
                updated_at: new Date().toISOString(),
                updated_by: 'salus_sync_server'
            });
            console.log(`🏆 [Incentivos Auto] Sincronizado período ${periodo} a Supabase app_config.`);
        }
        return data;
    } catch (e) {
        console.warn(`⚠️ [Incentivos Auto] Error sincronizando ${periodo}:`, e.message);
        throw e;
    }
}


// ── Sincronizador de Turnos Diarios por Agente (Final de Turno) ──
export async function syncTurnosDiariosContactCenterToSupabase(fecha = null) {
    try {
        const poolInst = await getPool();
        const data = await getTurnosDiariosContactCenter(poolInst, { fecha });
        if (data) {
            await supabase.from('app_config').upsert({
                key: 'cc_turnos_hoy',
                value: JSON.stringify(data),
                label: 'Turnos Creados Contact Center Hoy (SALUS)',
                category: 'contact_center_diario',
                updated_at: new Date().toISOString(),
                updated_by: 'salus_sync_server'
            });
            console.log(`📊 [Turnos Hoy Auto] Sincronizados ${data.total} turnos de hoy a Supabase app_config.`);
        }
        return data;
    } catch (e) {
        console.warn(`⚠️ [Turnos Hoy Auto] Error sincronizando turnos del día:`, e.message);
        throw e;
    }
}

// ── Endpoint HTTP de Turnos Creados Hoy por Agente ──
app.get('/api/salus/turnos-agentes-hoy', async (req, res) => {
    try {
        const fecha = req.query.fecha || null;
        const data = await syncTurnosContactCenter(fecha);
        res.json({ success: true, data });
    } catch (err) {
        console.error('Error obteniendo turnos diarios de SALUS:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── Endpoint HTTP de Guardia Internado: Traumatología y Control Clínico / Interconsultas ──
app.get('/api/salus/guardia-internado', async (req, res) => {
    try {
        const forceRefresh = req.query.refresh === 'true';
        if (!forceRefresh) {
            // Intentar leer de Supabase app_config primero para velocidad instantánea
            const { data: cfg } = await supabase
                .from('app_config')
                .select('value, updated_at')
                .eq('key', 'guardia_internado_cache')
                .maybeSingle();

            if (cfg?.value) {
                try {
                    const parsed = typeof cfg.value === 'string' ? JSON.parse(cfg.value) : cfg.value;
                    return res.json({ success: true, fromCache: true, data: parsed, updated_at: cfg.updated_at });
                } catch (_) { }
            }
        }

        // Si se pide refresh forzado o no hay caché, ejecutar extracción directa
        const freshData = await syncGuardiaInternado();
        res.json({ success: true, fromCache: false, data: freshData });
    } catch (err) {
        console.error('Error en /api/salus/guardia-internado:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get('/api/salus/sync/guardia-internado', async (req, res) => {
    try {
        const data = await syncGuardiaInternado();
        res.json({ success: true, results: data });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── Endpoint HTTP de Guardia Clínica: Admisiones (Dra. Paola García) y Ocupación Proporcional por Horas ──
app.post('/api/salus/guardia-admisiones-ocupacion/sync', async (req, res) => {
    try {
        const startYear = parseInt(req.body?.startYear || '2025', 10);
        const result = await syncGuardiaAdmisionesPaola({ startYear });
        res.json({ success: true, ...result });
    } catch (err) {
        console.error('Error en /api/salus/guardia-admisiones-ocupacion/sync:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── Endpoint HTTP de Guardia Gineco-Obstétrica (GGO) & Cuello de Botella Quirófano ──
app.post('/api/salus/guardia-ggo/sync', async (req, res) => {
    try {
        const startYear = parseInt(req.body?.startYear || '2025', 10);
        const result = await syncGuardiaGGO({ startYear });
        res.json({ success: true, ...result });
    } catch (err) {
        console.error('Error en /api/salus/guardia-ggo/sync:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── Diagnóstico por Imágenes (DxI) — Gobernanza de Datos ──
app.get('/api/salus/dxi-analytics', async (req, res) => {
    try {
        const desde = req.query.desde || req.query.fechaDesde;
        const hasta = req.query.hasta || req.query.fechaHasta;
        const forceRefresh = req.query.refresh === 'true';

        // Si no se fuerza refresh, priorizar siempre el resumen fijo precalculado en Supabase app_config
        if (!forceRefresh) {
            const { data: cfg } = await supabase
                .from('app_config')
                .select('value, updated_at')
                .eq('key', 'dxi_analytics_cache')
                .maybeSingle();

            if (cfg?.value) {
                try {
                    const parsed = typeof cfg.value === 'string' ? JSON.parse(cfg.value) : cfg.value;
                    const cacheDesde = parsed?.rango?.fechaDesde || '2026-01-01';
                    const hasUpdatedSchema = parsed?.schemaVersion === 'dxi_v3_financiador_eco_informadas' || (
                        Array.isArray(parsed?.agendas) &&
                        parsed.agendas.some(r => Boolean(r.TipoFinanciador)) &&
                        Array.isArray(parsed?.ecografiasSinInformar)
                    );
                    if (hasUpdatedSchema && (!desde || desde >= cacheDesde)) {
                        return res.json({ success: true, fromCache: true, data: parsed, updated_at: cfg.updated_at });
                    }
                } catch (_) { }
            }
        }

        const modDxi = await import(`./sync_dxi.mjs?t=${Date.now()}`);
        const data = await modDxi.getDxIAnalytics({
            fechaDesde: forceRefresh ? '2025-01-01' : (desde || '2025-01-01'),
            fechaHasta: forceRefresh ? '2026-12-31' : (hasta || '2026-12-31')
        });

        res.json({ success: true, fromCache: false, data, updated_at: new Date().toISOString() });
    } catch (err) {
        console.error('Error en /api/salus/dxi-analytics:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── Casos Nominales de Diagnóstico por Imágenes (Bajo Demanda — Capa 2) ──
app.get('/api/salus/dxi-casos', async (req, res) => {
    try {
        const modDxi = await import(`./sync_dxi.mjs?t=${Date.now()}`);
        const rows = await modDxi.getDxICasosNominales({
            fechaDesde: req.query.desde || req.query.fechaDesde,
            fechaHasta: req.query.hasta || req.query.fechaHasta,
            modalidad: req.query.modalidad || 'TODAS',
            agenda: req.query.agenda || 'TODAS',
            ambito: req.query.ambito || 'TODOS',
            estadoAsistencia: req.query.estadoAsistencia || 'TODOS',
            tipoFinanciador: req.query.tipoFinanciador || 'TODOS',
            realizador: req.query.realizador || '',
            solicitante: req.query.solicitante || '',
            obraSocial: req.query.obraSocial || '',
            search: req.query.search || '',
            limit: req.query.limit || 400
        });
        res.json({ success: true, data: rows, total: rows.length });
    } catch (err) {
        console.error('Error en /api/salus/dxi-casos:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get('/api/salus/sync/dxi', async (req, res) => {
    try {
        const { desde, hasta } = req.query;
        const modDxi = await import(`./sync_dxi.mjs?t=${Date.now()}`);
        const data = await modDxi.getDxIAnalytics({
            fechaDesde: desde || '2025-01-01',
            fechaHasta: hasta || '2026-12-31'
        });
        res.json({ success: true, results: data });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get('/api/salus/sync/gobernanza', async (req, res) => {
    try {
        await updateServerTask('Sincronizando Gobernanza (UCI, Guardia, VLISE, Camas)');
        const data = await runDailySync({ skipDoctors: true });
        await updateServerTask('Inactivo');
        res.json({ success: true, results: data });
    } catch (err) {
        await updateServerTask('Inactivo');
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── Servidor ──

// ── Heartbeat a Supabase (salus_sync_server_status) ──
async function sendHeartbeat() {
    try {
        await supabase.from('salus_sync_server_status').upsert({
            id: 'primary',
            online: true,
            last_seen: new Date().toISOString(),
            server_ip: '128.223.17.60',
            version: '1.0.0',
            sql_server_connected: pool ? true : false,
            current_task: syncInProgress ? currentSyncTask : 'Inactivo',
            last_sync_completed_at: lastSyncCompletedAt,
            metadata: {
                port: PORT,
                pid: process.pid,
                uptime: process.uptime()
            }
        });
    } catch (_) {
        // Silencioso para no saturar consola ante microcortes
    }
}

// ── Cola rápida exclusiva para Guardia Operativa (ejecuta node sync_guardia_operativa.mjs sin bloquearse por otros syncs) ──
async function processGuardiaOperativaQueue() {
    if (guardiaOpScriptRunning) return;
    try {
        const { data: pending, error } = await supabase
            .from('salus_sync_requests')
            .select('*')
            .eq('status', 'pending')
            .like('mode', 'guardia_operativa%')
            .order('requested_at', { ascending: true })
            .limit(1);

        if (error || !pending || pending.length === 0) return;
        const reqItem = pending[0];
        guardiaOpScriptRunning = true;
        const t0 = Date.now();

        // Formato opcional: "guardia_operativa" | "guardia_operativa:all:2026-11-01:2026-12-03" | "guardia_operativa:dxi:2026-11-01:2026-12-03"
        const parts = String(reqItem.mode || 'guardia_operativa').split(':');
        const subMode = parts[1] || 'all';
        const fechaDesde = parts[2] || undefined;
        const fechaHasta = parts[3] || undefined;

        console.log(`\n⚡ [GUARDIA OPERATIVA SCRIPT] Ejecutando sync_guardia_operativa.mjs (ID: ${reqItem.id}, Submodo: ${subMode}, Por: ${reqItem.requested_by || 'Operador'})...`);
        await supabase.from('salus_sync_requests').update({
            status: 'running',
            started_at: new Date().toISOString(),
        }).eq('id', reqItem.id);

        try {
            const scriptRes = await runGuardiaOperativaNodeScript({ mode: subMode, fechaDesde, fechaHasta, includeCatalog: false });
            const elapsed = `${((Date.now() - t0) / 1000).toFixed(1)}s`;
            await supabase.from('salus_sync_requests').update({
                status: 'completed',
                completed_at: new Date().toISOString(),
                elapsed,
                results: scriptRes,
            }).eq('id', reqItem.id);
            console.log(`✅ [GUARDIA OPERATIVA SCRIPT] Solicitud ${reqItem.id} completada en ${elapsed}.`);
        } catch (scriptErr) {
            await supabase.from('salus_sync_requests').update({
                status: 'error',
                completed_at: new Date().toISOString(),
                error: scriptErr.message,
            }).eq('id', reqItem.id);
            console.error(`❌ [GUARDIA OPERATIVA SCRIPT] Solicitud ${reqItem.id} falló:`, scriptErr.message);
        } finally {
            guardiaOpScriptRunning = false;
        }
    } catch (_) {
        guardiaOpScriptRunning = false;
    }
}

// ── Procesador de Cola de Sincronización Remota (salus_sync_requests) ──
// Permite que otras computadoras o la versión en Vercel (HTTPS)
// soliciten sincronizaciones sin problemas de Mixed Content ni necesidad de abrir .bat
async function processSyncRequestsQueue() {
    if (syncInProgress) return;

    try {
        const { data: pending, error } = await supabase
            .from('salus_sync_requests')
            .select('*')
            .eq('status', 'pending')
            .not('mode', 'like', 'guardia_operativa%')
            .not('mode', 'like', 'portal_live:%')
            .not('mode', 'like', 'portal_pdf:%')
            .order('requested_at', { ascending: true })
            .limit(1);

        if (error || !pending || pending.length === 0) return;

        const reqItem = pending[0];
        console.log(`\n📥 [COLA DE SYNC] Nueva solicitud recibida (ID: ${reqItem.id}, Modo: ${reqItem.mode}, Por: ${reqItem.requested_by || 'Anon'})...`);

        await supabase.from('salus_sync_requests').update({
            status: 'running',
            started_at: new Date().toISOString()
        }).eq('id', reqItem.id);

        try {
            let syncResult;
            if (reqItem.mode === 'pacientes') {
                await updateServerTask('Sincronizando Padrón de Pacientes');
                const pRes = await syncPacientes({ days: 30 });
                syncResult = {
                    elapsed: `${((pRes?.durationMs || 0) / 1000).toFixed(1)}s`,
                    results: pRes
                };
            } else if (reqItem.mode === 'altas') {
                await updateServerTask('Sincronizando Altas Administrativas (Fichas)');
                const t0 = Date.now();
                syncInProgress = true;
                let aRes;
                try {
                    aRes = await syncAltasAdministrativas(await getPool(), true);
                } finally {
                    syncInProgress = false;
                }
                syncResult = {
                    elapsed: `${((Date.now() - t0) / 1000).toFixed(1)}s`,
                    results: { altas: aRes }
                };
            } else if (reqItem.mode === 'auditoria_hc') {
                await updateServerTask('Sincronizando Auditoría de Historias Clínicas (SALUS)');
                const t0 = Date.now();
                const hcRes = await syncAuditoriaHC({ daysBack: 60, existingPool: await getPool() });
                syncResult = {
                    elapsed: `${((Date.now() - t0) / 1000).toFixed(1)}s`,
                    results: { auditoria_hc: hcRes }
                };
            } else if (reqItem.mode === 'gobernanza') {
                await updateServerTask('Sincronizando Gobernanza (UCI, Guardia, VLISE, Camas)');
                const t0 = Date.now();
                syncInProgress = true;
                let gRes;
                try {
                    gRes = await runDailySync({ skipDoctors: true });
                } finally {
                    syncInProgress = false;
                }
                syncResult = {
                    elapsed: `${((Date.now() - t0) / 1000).toFixed(1)}s`,
                    results: { gobernanza: gRes }
                };
            } else {
                syncResult = await performFullSync(reqItem.mode === 'fast');
            }

            await supabase.from('salus_sync_requests').update({
                status: 'completed',
                completed_at: new Date().toISOString(),
                elapsed: syncResult.elapsed,
                results: syncResult.results
            }).eq('id', reqItem.id);
            console.log(`✅ [COLA DE SYNC] Solicitud ${reqItem.id} completada exitosamente (${syncResult.elapsed}).`);
        } catch (syncErr) {
            await supabase.from('salus_sync_requests').update({
                status: 'error',
                completed_at: new Date().toISOString(),
                error: syncErr.message
            }).eq('id', reqItem.id);
            console.error(`❌ [COLA DE SYNC] Solicitud ${reqItem.id} falló:`, syncErr.message);
        } finally {
            await updateServerTask('Inactivo');
        }
    } catch (err) {
        console.warn('⚠️ [COLA DE SYNC] Error verificando solicitudes:', err.message);
    }
}

// ── Worker en Tiempo Real para Portal del Paciente (SALUS :2450 -> portal_clinical_cache) ──
let portalLiveBusy = false;
async function querySalusPatientLive(dniRaw) {
    const dni = String(dniRaw || '').replace(/\D/g, '');
    const pool = await getPool();

    const rPat = await pool.request()
        .input('dni', sql.NVarChar(30), dni)
        .query(`SELECT TOP 1 id, nombre, NIF, NHC, fechaNacimiento, edad, sexo, mutua, telefono1, email FROM PR_FICHA_PACIENTE_QRY WHERE NIF = @dni`);
    const pat = rPat.recordset?.[0] || null;
    if (!pat) return { found: false, dni, fetchedAt: new Date().toISOString() };

    const idPac = pat.id;
    const nhc = String(pat.NHC || '').trim();

    const [visRes, hospRes, docsRes, recRes, evoRes, factRes, deudRes, petRes, recursosRes, apRes] = await Promise.all([
        pool.request()
            .input('nhc', sql.NVarChar(40), nhc)
            .input('dni', sql.NVarChar(30), dni)
            .query(`SELECT TOP 30 [FECHA], [HORA], [ESPECIALIDAD], [MEDICO], [TIPO VISITA] AS tipoVisita, [CLIENTE], [ASISTENCIA], [CentroVisita] FROM [TABLEAU_Visitas ordenadas por agenda] WHERE [NHC] = @nhc OR [NIF] = @dni ORDER BY [FECHA] DESC, [HORA] DESC`),
        pool.request()
            .input('idPac', sql.Int, idPac)
            .query(`SELECT TOP 15 h.id, h.FechaHoraIngreso, h.FechaHoraAlta, c.nombre AS Cliente FROM HP_Hospitalizacion h LEFT JOIN FE_Entidades c ON c.id = h.IdCliente WHERE h.IdPaciente = @idPac ORDER BY h.FechaHoraIngreso DESC`),
        pool.request()
            .input('idPac', sql.Int, idPac)
            .query(`SELECT TOP 20 id, fechaEmision, documento, nombreFichero FROM DOC_DocumentosPaciente WHERE idPaciente = @idPac ORDER BY fechaEmision DESC`),
        pool.request()
            .input('idPac', sql.Int, idPac)
            .query(`SELECT TOP 15 id, fecha FROM ME_Recetas WHERE idPaciente = @idPac ORDER BY fecha DESC`).catch(() => ({ recordset: [] })),
        pool.request()
            .input('idPac', sql.Int, idPac)
            .query(`
                SELECT TOP 150
                    r.id, r.idVisita, r.fecha, pr.Descripcion AS protocolo, pq.Descripcion AS parametro,
                    CAST(r.valorM AS NVARCHAR(MAX)) AS texto, r.valorN, rt.Descripcion AS combo,
                    v.Responsable AS profesional, v.[Tipo Visita] AS visitaTipo
                FROM [PR InstRespVisitaPaciente] r
                JOIN [PR PreguntasProtocolo] pp ON r.idPreguntaPr = pp.id
                JOIN [PR Preguntas] pq ON pp.idPregunta = pq.id
                JOIN [PR GruposProtocolo] g ON pp.idGrupoProtocolo = g.id
                JOIN [PR Protocolos] pr ON g.idProtocolo = pr.id
                LEFT JOIN [PR RespuestasProtocolo] rp ON r.idRT = rp.id
                LEFT JOIN [PR Respuestas] rt ON rp.idRespuesta = rt.id
                LEFT JOIN [VLISE_Visitas] v ON r.idVisita = v.idVisita
                WHERE r.idPaciente = @idPac
                ORDER BY r.fecha DESC, r.id DESC
            `).catch(() => ({ recordset: [] })),
        pool.request()
            .input('idPac', sql.Int, idPac)
            .input('nhc', sql.VarChar(50), nhc)
            .query(`
                SELECT TOP 120
                    id, fecha, NombreSerie, descripcion, Centro_Alias,
                    CAST(ImporteTotal AS FLOAT) AS ImporteTotal
                FROM [SALUS].[dbo].[PR_FACTURAS_QRY]
                WHERE idPaciente = @idPac OR Paciente_NHC = @nhc
                ORDER BY fecha DESC, id DESC
            `).catch(() => ({ recordset: [] })),
        pool.request()
            .input('nhc', sql.VarChar(50), nhc)
            .input('dni', sql.VarChar(50), String(pat.NIF || dni).trim())
            .query(`
                SELECT TOP 120
                    [Fecha albaran] AS fecha,
                    Tarifa AS tarifa,
                    Concepto AS concepto,
                    [Numero folio] AS folio,
                    CAST(ISNULL([Cobrado linea], 0) AS FLOAT) AS cobrado,
                    CAST(ISNULL([Deuda linea], 0) AS FLOAT) AS deuda,
                    [Núm.Admisión] AS admision
                FROM [TABLEAU_Detalle de ventas Facturadas con Gastos y Honorarios]
                WHERE (Paciente_NHC = @nhc OR Paciente_NIF = @dni)
                  AND (Tarifa LIKE '042%' OR [Numero folio] LIKE 'B 00028%' OR ISNULL([Deuda linea], 0) > 0)
                ORDER BY [Fecha albaran] DESC
            `).catch(() => ({ recordset: [] })),
        pool.request()
            .input('idPac', sql.Int, idPac)
            .query(`
                SELECT TOP 150
                    IdPeticionDePrueba AS idPeticion,
                    idVisita,
                    [Fecha Solicitud] AS fecha,
                    Solicitante AS solicitante,
                    Origen AS origen,
                    [Tipo Visita] AS tipoVisita,
                    [Tipo Articulo] AS tipoArticulo,
                    ISNULL(NULLIF(LTRIM(RTRIM(Descripcion1)), ''), NULLIF(LTRIM(RTRIM(Prueba)), '')) AS estudio,
                    Articulo_Sección AS seccion,
                    Validado AS validado
                FROM [SALUS].[dbo].[VLISE_PeticionesPruebas]
                WHERE IdPaciente = @idPac
                ORDER BY [Fecha Solicitud] DESC, IdPeticionDePrueba DESC
            `).catch(() => ({ recordset: [] })),
        pool.request()
            .input('idPac', sql.Int, idPac)
            .input('rutaPac', sql.VarChar(80), `PAC_${idPac}\\`)
            .query(`
                SELECT TOP 100
                    r.idImagen, r.fecha, r.Descripcion, r.NombreFichero, r.RutaFichero, r.RutaEntidad,
                    r.F2, r.F3, r.TamanoBytes, DATALENGTH(r.Imagen) AS imgBytes,
                    v.[Tipo Visita] AS visitaTipo, v.Responsable AS visitaProfesional
                FROM [SALUS].[dbo].[Recursos] r WITH (NOLOCK)
                LEFT JOIN [SALUS].[dbo].[VLISE_Visitas] v WITH (NOLOCK) ON v.idVisita = r.F3 AND r.F3 > 0
                WHERE (r.F1 = @idPac OR r.RutaEntidad = @rutaPac)
                  AND ISNULL(r.Activo, 1) = 1
                  AND (r.NombreFichero LIKE '%.pdf' OR r.NombreFichero LIKE '%.PDF' OR r.NombreFichero LIKE '%.jpg' OR r.NombreFichero LIKE '%.png')
                ORDER BY r.fecha DESC, r.idImagen DESC
            `).catch(() => ({ recordset: [] })),
        pool.request()
            .input('idPac', sql.Int, idPac)
            .query(`
                SELECT TOP 30
                    idVisita, Visita_Fecha, Visita_Responsable, nombreProtocolo,
                    [Biopsia por congelación] AS biopsiaCongelacion,
                    [Biopsia simple] AS biopsiaSimple,
                    [Material Remitido (Biopsia simple)] AS materialSimple,
                    [Biopsia ampliada] AS biopsiaAmpliada,
                    [Material remitido (Biopsia ampliada)] AS materialAmpliada,
                    [Observaciones] AS observaciones,
                    [Resumen de historia clínica] AS resumenClinico,
                    [Laboratorio] AS laboratorio
                FROM [SALUS].[dbo].[PR_IMPRIMIR_HC_ANATOMIA_PATOLOGICA] WITH (NOLOCK)
                WHERE idPaciente = @idPac
                ORDER BY Visita_Fecha DESC, idVisita DESC
            `).catch(() => ({ recordset: [] })),
    ]);

    const todayIso = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
    const allVisits = (visRes.recordset || []).map((v) => {
        const iso = v.FECHA ? new Date(v.FECHA).toISOString().slice(0, 10) : '';
        return {
            fecha: iso,
            hora: String(v.HORA || '').slice(0, 5),
            especialidad: String(v.ESPECIALIDAD || '').trim(),
            medico: String(v.MEDICO || '').trim(),
            tipoVisita: String(v.tipoVisita || '').trim(),
            cobertura: String(v.CLIENTE || '').trim(),
            asistencia: String(v.ASISTENCIA || '').trim(),
            sede: String(v.CentroVisita || '').trim(),
        };
    });

    const evoluciones = (evoRes.recordset || [])
        .map((e) => {
            const valor = (e.texto && String(e.texto).trim())
                || (e.combo && String(e.combo).trim())
                || (e.valorN !== null && e.valorN !== undefined && Number(e.valorN) !== 0 ? String(e.valorN) : '');
            return {
                id: e.id,
                idVisita: e.idVisita || null,
                fecha: e.fecha ? new Date(e.fecha).toISOString() : null,
                protocolo: String(e.protocolo || 'Evolución').trim(),
                parametro: String(e.parametro || '').trim(),
                valor,
                profesional: String(e.profesional || '').trim(),
                visitaTipo: String(e.visitaTipo || '').trim(),
            };
        })
        .filter((e) => Boolean(e.valor));

    // Agrupar informes de estudios escritos en Protocolos HC (Holter/MAPA, EEG/EMG/Espiro, ECG, etc.)
    const STUDY_HC_REGEX = /(HOLTER|MAPA|PRESUROM|ELECTROCARDIO|\bECG\b|ERGOMET|ESPIROMET|ELECTROMIO|\bEMG\b|ELECTROENCEF|\bEEG\b|POLISOMN|ECODOPPLER|ECOCARD|AUDIOMET|ENDOSCOP|COLPOSCOP|CAMPO\s+VISUAL|ANATOM[IÍ]A\s+PATOL|BIOPSIA|\bPAP\b)/i;
    const studyHcMap = new Map();
    for (const ev of evoluciones) {
        const probe = `${ev.protocolo} ${ev.visitaTipo}`;
        if (!STUDY_HC_REGEX.test(probe)) continue;
        const fechaDay = ev.fecha ? ev.fecha.slice(0, 10) : '';
        const key = `${ev.idVisita || fechaDay}|${ev.protocolo.toUpperCase()}`;
        if (!studyHcMap.has(key)) {
            const cleanTitle = (ev.visitaTipo ? ev.visitaTipo.replace(/^\([^)]+\)\s*/, '').trim() : '') || ev.protocolo;
            const upperP = probe.toUpperCase();
            const categoria = /ANATOM|BIOPSIA|\bPAP\b/.test(upperP)
                ? 'Anatomía Patológica'
                : (/HOLTER|MAPA|PRESUROM/.test(upperP)
                    ? 'Holter / MAPA'
                    : (/ECG|ELECTROCARDIO|ERGOMET|ECOCARD|ECODOPPLER/.test(upperP)
                        ? 'Cardiología'
                        : 'Estudio Diagnóstico'));
            studyHcMap.set(key, {
                id: `hc_${key}`,
                origen: 'protocolo_hc',
                fecha: fechaDay || null,
                titulo: cleanTitle,
                protocolo: ev.protocolo,
                categoria,
                profesional: ev.profesional || 'Equipo Médico',
                items: [],
            });
        }
        studyHcMap.get(key).items.push({ parametro: ev.parametro || 'Informe', valor: ev.valor });
    }

    // Sumar registros de Anatomía Patológica (PR_IMPRIMIR_HC_ANATOMIA_PATOLOGICA)
    const apSeen = new Set();
    for (const ap of (apRes.recordset || [])) {
        const fechaDay = ap.Visita_Fecha ? new Date(ap.Visita_Fecha).toISOString().slice(0, 10) : null;
        const apKey = `ap_${ap.idVisita || fechaDay || Math.random()}`;
        if (apSeen.has(apKey)) continue;
        apSeen.add(apKey);
        const items = [];
        if (ap.materialSimple) items.push({ parametro: 'Material remitido (Biopsia simple)', valor: String(ap.materialSimple).trim() });
        if (ap.materialAmpliada) items.push({ parametro: 'Material remitido (Biopsia ampliada)', valor: String(ap.materialAmpliada).trim() });
        if (ap.biopsiaCongelacion && String(ap.biopsiaCongelacion).trim().toUpperCase() !== 'NO') {
            items.push({ parametro: 'Biopsia por congelación', valor: String(ap.biopsiaCongelacion).trim() });
        }
        if (ap.resumenClinico) items.push({ parametro: 'Resumen clínico', valor: String(ap.resumenClinico).trim() });
        if (ap.observaciones) items.push({ parametro: 'Observaciones', valor: String(ap.observaciones).trim() });
        if (ap.laboratorio) items.push({ parametro: 'Laboratorio asignado', valor: String(ap.laboratorio).trim() });
        if (items.length === 0) continue;
        studyHcMap.set(apKey, {
            id: apKey,
            origen: 'anatomia_patologica',
            fecha: fechaDay,
            titulo: String(ap.nombreProtocolo || 'Anatomía Patológica / Biopsia').trim(),
            protocolo: String(ap.nombreProtocolo || 'Anatomía Patológica').trim(),
            categoria: 'Anatomía Patológica',
            profesional: String(ap.Visita_Responsable || 'Equipo Médico').trim(),
            items,
        });
    }

    const informesEstudiosHc = Array.from(studyHcMap.values())
        .sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')))
        .slice(0, 60);

    // Agrupar facturas de PR_FACTURAS_QRY por id de comprobante
    const factMap = new Map();
    for (const f of (factRes.recordset || [])) {
        const fid = String(f.id);
        if (!factMap.has(fid)) {
            factMap.set(fid, {
                id: f.id,
                fecha: f.fecha ? new Date(f.fecha).toISOString().slice(0, 10) : null,
                serie: String(f.NombreSerie || 'Factura').trim(),
                sede: String(f.Centro_Alias || 'Sanatorio Argentino').trim(),
                importeTotal: Number(f.ImporteTotal || 0),
                esNotaCredito: /nota\s*cr[eé]dito/i.test(String(f.NombreSerie || '')),
                conceptos: [],
            });
        }
        const desc = String(f.descripcion || '').trim();
        const entry = factMap.get(fid);
        if (desc && !entry.conceptos.includes(desc)) entry.conceptos.push(desc);
    }
    const facturas = Array.from(factMap.values()).slice(0, 40);

    // Agrupar historial de deudas/movimientos particulares por folio+fecha
    const deudMap = new Map();
    for (const d of (deudRes.recordset || [])) {
        const fecha = d.fecha ? new Date(d.fecha).toISOString().slice(0, 10) : '';
        const folio = String(d.folio || '').trim();
        const tarifa = String(d.tarifa || '').trim();
        const key = `${folio || 'SIN-FOLIO'}|${fecha}|${tarifa}`;
        if (!deudMap.has(key)) {
            deudMap.set(key, {
                id: key,
                fecha,
                folio: folio || 'Sin folio',
                tarifa,
                admision: String(d.admision || '').trim(),
                cobrado: 0,
                deuda: 0,
                conceptos: [],
            });
        }
        const entry = deudMap.get(key);
        entry.cobrado += Number(d.cobrado || 0);
        entry.deuda += Number(d.deuda || 0);
        const c = String(d.concepto || '').trim();
        if (c && !entry.conceptos.includes(c)) entry.conceptos.push(c);
    }
    const deudasSalus = Array.from(deudMap.values())
        .map((d) => ({
            ...d,
            esParticular: d.tarifa.startsWith('042') || d.folio.startsWith('B 00028'),
            estado: d.deuda > 0.5 ? 'pendiente' : 'saldada',
        }))
        .slice(0, 40);

    // Agrupar peticiones de pruebas (Laboratorios + Diagnóstico por Imágenes + Prácticas) por IdPeticionDePrueba
    const petMap = new Map();
    for (const p of (petRes.recordset || [])) {
        const pid = String(p.idPeticion || `${p.fecha}_${p.tipoArticulo}`);
        const tipoArt = String(p.tipoArticulo || '').trim();
        const seccion = String(p.seccion || '').trim();
        const tipoVis = String(p.tipoVisita || '').trim();
        const est = String(p.estudio || '').trim();
        const isLab = /lab|analit/i.test(`${tipoArt} ${seccion} ${tipoVis}`);
        const isImg = /radio|imagen|eco|tomo|reson|rx|mamo|densi/i.test(`${tipoArt} ${seccion} ${tipoVis} ${est}`);
        const categoria = isLab ? 'laboratorio' : (isImg ? 'imagenes' : 'practica');

        if (!petMap.has(pid)) {
            petMap.set(pid, {
                id: pid,
                idVisita: p.idVisita || null,
                fecha: p.fecha ? new Date(p.fecha).toISOString().slice(0, 10) : null,
                categoria,
                tipo: tipoArt || seccion || (isLab ? 'Laboratorio' : 'Estudio'),
                titulo: tipoVis || tipoArt || seccion || 'Estudio clínico',
                solicitante: String(p.solicitante || '').trim(),
                origen: String(p.origen || '').trim(),
                determinaciones: [],
            });
        }
        const entry = petMap.get(pid);
        if (est && !entry.determinaciones.includes(est)) {
            entry.determinaciones.push(est);
        }
        if (tipoVis && (!entry.titulo || entry.titulo === entry.tipo)) {
            entry.titulo = tipoVis;
        }
    }
    const peticionesPruebas = Array.from(petMap.values()).slice(0, 50);

    // PDFs / Imágenes adjuntas de estudios en Recursos (\\salusnew\Salus$\imagenes\...)
    const recursosPdf = (recursosRes.recordset || []).map((r) => {
        const rutaBase = String(r.RutaFichero || '\\\\salusnew\\Salus$\\imagenes\\').trim();
        const rutaEnt = String(r.RutaEntidad || '').trim();
        const nombreArch = String(r.NombreFichero || '').trim();
        const fullPath = rutaEnt ? path.join(rutaBase, rutaEnt, nombreArch) : path.join(rutaBase, nombreArch);
        const existsOnDisk = Boolean(nombreArch) && fs.existsSync(fullPath);
        const hasBlob = Number(r.imgBytes || 0) > 0;
        // Soportar prefijos PS3275687, CSL3274972 o numérico directo 3271792_... y cruce por F3 (idVisita)
        const idMatch = nombreArch.match(/^(?:PS|CSL)?(\d{5,9})/i);
        const petMatch = (idMatch ? peticionesPruebas.find((p) => String(p.id) === idMatch[1]) : null)
            || (r.F3 ? peticionesPruebas.find((p) => p.idVisita && Number(p.idVisita) === Number(r.F3)) : null);
        const cleanVisitaTipo = String(r.visitaTipo || '')
            .replace(/^\([^)]+\)\s*/, '')
            .trim();
        const cleanPetDets = (petMatch?.determinaciones || [])
            .filter((d) => !/^\*{2,}/.test(d))
            .slice(0, 3);
        const petTitle = petMatch
            ? `${String(petMatch.titulo || '').replace(/^\([^)]+\)\s*/, '').trim() || 'Estudio clínico'}${cleanPetDets.length ? ` (${cleanPetDets.join(', ')})` : ''}`
            : null;
        const fallbackFromFile = nombreArch.replace(/\.(pdf|jpg|png)$/i, '');
        const isRawNumericName = /^(?:PS|CSL)?\d+[-_]\d{4}[-_]\d{2}[-_]\d{2}/i.test(fallbackFromFile);
        return {
            idImagen: r.idImagen,
            fecha: r.fecha ? new Date(r.fecha).toISOString().slice(0, 10) : null,
            titulo: (r.Descripcion && String(r.Descripcion).trim())
                || petTitle
                || (cleanVisitaTipo ? `${cleanVisitaTipo}${r.visitaProfesional ? ` · ${String(r.visitaProfesional).trim()}` : ''}` : null)
                || (isRawNumericName ? 'Informe / Estudio adjunto' : fallbackFromFile),
            nombreFichero: nombreArch,
            tamanoBytes: Number(r.TamanoBytes || r.imgBytes || 0),
            disponible: existsOnDisk || hasBlob,
        };
    }).filter((r) => r.disponible);

    return {
        found: true,
        source: 'SALUS_LIVE_2450',
        fetchedAt: new Date().toISOString(),
        paciente: {
            idSalus: pat.id,
            dni: pat.NIF,
            nhc,
            nombre: pat.nombre,
            fechaNacimiento: pat.fechaNacimiento ? new Date(pat.fechaNacimiento).toISOString().slice(0, 10) : null,
            edad: pat.edad,
            obraSocial: pat.mutua,
            telefono: pat.telefono1,
        },
        turnosProximos: allVisits.filter((v) => v.fecha >= todayIso && !/cancel|anul|ausen/i.test(v.asistencia)).reverse(),
        historialVisitas: allVisits,
        evoluciones,
        facturas,
        deudasSalus,
        peticionesPruebas,
        recursosPdf,
        informesEstudiosHc,
        internaciones: (hospRes.recordset || []).map((h) => ({
            id: h.id,
            fecha_ingreso: h.FechaHoraIngreso ? new Date(h.FechaHoraIngreso).toISOString().slice(0, 10) : null,
            fecha_alta: h.FechaHoraAlta ? new Date(h.FechaHoraAlta).toISOString().slice(0, 10) : null,
            cliente: h.Cliente || '',
        })),
        documentos: (docsRes.recordset || []).map((d) => ({
            id: d.id,
            fecha: d.fechaEmision ? new Date(d.fechaEmision).toISOString().slice(0, 10) : null,
            documento: d.documento || d.nombreFichero || 'Documento clínico',
            archivo: d.nombreFichero || '',
        })),
        recetas: recRes.recordset || [],
    };
}

let portalPdfBucketReady = false;
async function servePortalSalusPdf(dni, idImagen) {
    const cleanDni = String(dni || '').replace(/\D/g, '');
    const imgId = Number(idImagen);
    if (!cleanDni || !imgId) throw new Error('Parámetros inválidos');

    const dbPool = await getPool();
    // Anti-IDOR estricto: verificar que el recurso pertenezca al idPaciente de ese DNI exacto
    const patRes = await dbPool.request()
        .input('dni', sql.VarChar(50), cleanDni)
        .query(`SELECT TOP 1 id FROM PR_FICHA_PACIENTE_QRY WHERE tipoEntidad = 1 AND REPLACE(REPLACE(ISNULL(NIF,''),'.',''),' ','') = @dni`);
    if (!patRes.recordset?.length) throw new Error('Paciente no encontrado en SALUS');
    const idPac = patRes.recordset[0].id;

    const rRes = await dbPool.request()
        .input('imgId', sql.Int, imgId)
        .input('idPac', sql.Int, idPac)
        .input('rutaPac', sql.VarChar(80), `PAC_${idPac}\\`)
        .query(`
            SELECT TOP 1 idImagen, NombreFichero, RutaFichero, RutaEntidad, Imagen
            FROM [SALUS].[dbo].[Recursos] WITH (NOLOCK)
            WHERE idImagen = @imgId
              AND (F1 = @idPac OR RutaEntidad = @rutaPac)
              AND ISNULL(Activo, 1) = 1
        `);
    if (!rRes.recordset?.length) throw new Error('Estudio no encontrado o no pertenece al paciente');

    const rec = rRes.recordset[0];
    const nombreArch = String(rec.NombreFichero || `estudio_${imgId}.pdf`).trim();
    const rutaBase = String(rec.RutaFichero || '\\\\salusnew\\Salus$\\imagenes\\').trim();
    const rutaEnt = String(rec.RutaEntidad || '').trim();
    const fullPath = rutaEnt ? path.join(rutaBase, rutaEnt, nombreArch) : path.join(rutaBase, nombreArch);

    let fileBuffer = null;
    if (fs.existsSync(fullPath)) {
        fileBuffer = fs.readFileSync(fullPath);
    } else if (rec.Imagen && Buffer.isBuffer(rec.Imagen) && rec.Imagen.length > 0) {
        fileBuffer = rec.Imagen;
    }
    if (!fileBuffer) throw new Error('Archivo físico no disponible en el servidor SALUS');

    if (!portalPdfBucketReady) {
        try {
            await supabase.storage.createBucket('portal-temp-pdfs', { public: false });
        } catch (_) { /* already exists */ }
        portalPdfBucketReady = true;
    }

    const ext = path.extname(nombreArch).toLowerCase() || '.pdf';
    const contentType = ext === '.pdf' ? 'application/pdf' : (ext === '.png' ? 'image/png' : 'image/jpeg');
    const storagePath = `${cleanDni}/${imgId}_${Date.now()}${ext}`;

    const { error: upErr } = await supabase.storage
        .from('portal-temp-pdfs')
        .upload(storagePath, fileBuffer, { contentType, upsert: true });
    if (upErr) throw new Error(`Storage upload error: ${upErr.message}`);

    const { data: signed, error: signErr } = await supabase.storage
        .from('portal-temp-pdfs')
        .createSignedUrl(storagePath, 300); // URL firmada válida por 5 minutos (Zero Trust)
    if (signErr || !signed?.signedUrl) throw new Error('No se pudo firmar la descarga temporal');

    return {
        ok: true,
        signedUrl: signed.signedUrl,
        fileName: nombreArch,
        contentType,
        expiresInSeconds: 300,
    };
}

async function servePortalSalusDocument(dni, docId) {
    const cleanDni = String(dni || '').replace(/\D/g, '');
    const idDocNum = Number(docId);
    if (!cleanDni || !idDocNum) throw new Error('Parámetros inválidos');

    const dbPool = await getPool();
    // Anti-IDOR estricto: verificar que el documento pertenezca al idPaciente de ese DNI exacto
    const patRes = await dbPool.request()
        .input('dni', sql.VarChar(50), cleanDni)
        .query(`SELECT TOP 1 id FROM PR_FICHA_PACIENTE_QRY WHERE tipoEntidad = 1 AND REPLACE(REPLACE(ISNULL(NIF,''),'.',''),' ','') = @dni`);
    if (!patRes.recordset?.length) throw new Error('Paciente no encontrado en SALUS');
    const idPac = patRes.recordset[0].id;

    const dRes = await dbPool.request()
        .input('docId', sql.Int, idDocNum)
        .input('idPac', sql.Int, idPac)
        .query(`
            SELECT TOP 1 id, documento, nombreFichero, NombreFicheroPDF, RutaEntidad, TextoHTML, fechaEmision
            FROM [SALUS].[dbo].[DOC_DocumentosPaciente] WITH (NOLOCK)
            WHERE id = @docId AND idPaciente = @idPac
        `);
    if (!dRes.recordset?.length) throw new Error('Documento no encontrado o no pertenece al paciente');

    const doc = dRes.recordset[0];
    const rutaEnt = String(doc.RutaEntidad || `PAC_${idPac}\\`).trim();
    const rawFileName = String(doc.NombreFicheroPDF || doc.nombreFichero || `documento_${idDocNum}.docx`).trim();
    const baseDirs = ['\\\\salusnew\\Salus$\\Documentos\\', '\\\\salusnew\\Salus$\\Imagenes\\'];
    const candidates = [];
    for (const base of baseDirs) {
        if (doc.NombreFicheroPDF) {
            if (rutaEnt) candidates.push(path.join(base, rutaEnt, String(doc.NombreFicheroPDF).trim()));
            candidates.push(path.join(base, String(doc.NombreFicheroPDF).trim()));
        }
        if (doc.nombreFichero) {
            if (rutaEnt) candidates.push(path.join(base, rutaEnt, String(doc.nombreFichero).trim()));
            candidates.push(path.join(base, String(doc.nombreFichero).trim()));
        }
    }

    let fileBuffer = null;
    let resolvedPath = null;
    for (const cand of candidates) {
        if (cand && fs.existsSync(cand)) {
            fileBuffer = fs.readFileSync(cand);
            resolvedPath = cand;
            break;
        }
    }

    const htmlFallback = doc.TextoHTML ? String(doc.TextoHTML).trim() : '';
    if (!fileBuffer && !htmlFallback) {
        throw new Error('Archivo físico no disponible en el servidor SALUS');
    }

    let previewHtml = null;
    let isPdf = false;
    let outExt = '.docx';
    let contentType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    let uploadBuffer = fileBuffer;

    if (fileBuffer && fileBuffer.length >= 4) {
        const sigHex = fileBuffer.subarray(0, 4).toString('hex');
        const sigAscii = fileBuffer.subarray(0, 5).toString('latin1');
        if (sigAscii.startsWith('%PDF')) {
            isPdf = true;
            outExt = '.pdf';
            contentType = 'application/pdf';
        } else if (sigHex === '504b0304') {
            // DOCX OpenXML (aunque SALUS lo guarde con extensión .doc)
            outExt = '.docx';
            contentType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
            try {
                const { default: mammoth } = await import('mammoth');
                const conv = await mammoth.convertToHtml({ buffer: fileBuffer });
                if (conv?.value) previewHtml = conv.value;
            } catch (mErr) {
                console.warn('[PORTAL-DOC] No se pudo convertir DOCX a HTML:', mErr.message);
            }
        } else if (/^\s*<(!doctype|html|div|p|table)/i.test(fileBuffer.subarray(0, 200).toString('utf8'))) {
            outExt = '.html';
            contentType = 'text/html; charset=utf-8';
            previewHtml = fileBuffer.toString('utf8');
        } else {
            outExt = path.extname(resolvedPath || rawFileName).toLowerCase() || '.doc';
            contentType = outExt === '.pdf' ? 'application/pdf' : 'application/msword';
        }
    } else if (htmlFallback) {
        outExt = '.html';
        contentType = 'text/html; charset=utf-8';
        previewHtml = htmlFallback;
        uploadBuffer = Buffer.from(htmlFallback, 'utf8');
    }

    if (!portalPdfBucketReady) {
        try {
            await supabase.storage.createBucket('portal-temp-pdfs', { public: false });
        } catch (_) { /* already exists */ }
        portalPdfBucketReady = true;
    }

    const cleanBaseName = path.basename(rawFileName, path.extname(rawFileName)).replace(/[^a-zA-Z0-9._\-\s()]/g, '_');
    const downloadFileName = `${cleanBaseName}${outExt}`;
    const storagePath = `${cleanDni}/doc_${idDocNum}_${Date.now()}${outExt}`;

    const { error: upErr } = await supabase.storage
        .from('portal-temp-pdfs')
        .upload(storagePath, uploadBuffer, { contentType, upsert: true });
    if (upErr) throw new Error(`Storage upload error: ${upErr.message}`);

    const { data: signed, error: signErr } = await supabase.storage
        .from('portal-temp-pdfs')
        .createSignedUrl(storagePath, 300);
    if (signErr || !signed?.signedUrl) throw new Error('No se pudo firmar la descarga temporal');

    return {
        ok: true,
        signedUrl: signed.signedUrl,
        fileName: downloadFileName,
        contentType,
        isPdf,
        previewHtml,
        titulo: String(doc.documento || downloadFileName).trim(),
        expiresInSeconds: 300,
    };
}

async function processPortalPatientLiveQueue() {
    if (portalLiveBusy) return;
    portalLiveBusy = true;
    try {
        const { data: pending } = await supabase
            .from('salus_sync_requests')
            .select('*')
            .eq('status', 'pending')
            .like('mode', 'portal_%')
            .order('requested_at', { ascending: true })
            .limit(1);

        if (!pending || pending.length === 0) return;
        const item = pending[0];
        const modeStr = String(item.mode || '');
        const t0 = Date.now();

        await supabase.from('salus_sync_requests').update({ status: 'running', started_at: new Date().toISOString() }).eq('id', item.id);

        if (modeStr.startsWith('portal_doc:')) {
            const [, dniRaw, docRaw] = modeStr.split(':');
            try {
                const res = await servePortalSalusDocument(dniRaw, docRaw);
                await supabase.from('salus_sync_requests').update({
                    status: 'completed',
                    completed_at: new Date().toISOString(),
                    elapsed: `${((Date.now() - t0) / 1000).toFixed(2)}s`,
                    results: res,
                }).eq('id', item.id);
                console.log(`📄 [PORTAL-DOC] Documento #${docRaw} servido para DNI ${dniRaw} en ${Date.now() - t0}ms`);
            } catch (err) {
                await supabase.from('salus_sync_requests').update({
                    status: 'error',
                    completed_at: new Date().toISOString(),
                    error: err.message,
                }).eq('id', item.id);
            }
            return;
        }

        if (modeStr.startsWith('portal_pdf:')) {
            const [, dniRaw, imgRaw] = modeStr.split(':');
            try {
                const res = await servePortalSalusPdf(dniRaw, imgRaw);
                await supabase.from('salus_sync_requests').update({
                    status: 'completed',
                    completed_at: new Date().toISOString(),
                    elapsed: `${((Date.now() - t0) / 1000).toFixed(2)}s`,
                    results: res,
                }).eq('id', item.id);
                console.log(`📄 [PORTAL-PDF] PDF #${imgRaw} servido para DNI ${dniRaw} en ${Date.now() - t0}ms`);
            } catch (err) {
                await supabase.from('salus_sync_requests').update({
                    status: 'error',
                    completed_at: new Date().toISOString(),
                    error: err.message,
                }).eq('id', item.id);
            }
            return;
        }

        const dni = modeStr.replace('portal_live:', '').replace(/\D/g, '');

        try {
            const payload = await querySalusPatientLive(dni);
            if (payload.found) {
                await supabase.from('portal_clinical_cache').upsert({
                    dni,
                    payload,
                    fetched_at: payload.fetchedAt,
                }, { onConflict: 'dni' });

                // También mantener actualizado el padrón maestro hospital_pacientes con los datos vivos de SALUS
                const patLive = payload.paciente || payload.patient;
                if (patLive?.idSalus) {
                    try {
                        await supabase.from('hospital_pacientes').upsert({
                            id_paciente: patLive.idSalus,
                            nombre: patLive.nombre || '',
                            dni: String(patLive.dni || dni).trim(),
                            nhc: patLive.nhc ? String(patLive.nhc).trim() : null,
                            edad: patLive.edad != null ? String(patLive.edad) : null,
                            coseguro: patLive.obraSocial || null,
                            telefono: patLive.telefono || null,
                            fecha_nacimiento: patLive.fechaNacimiento || null,
                            updated_at: new Date().toISOString(),
                        }, { onConflict: 'id_paciente' });
                    } catch (_) { /* ignore */ }
                }
            }
            await supabase.from('salus_sync_requests').update({
                status: 'completed',
                completed_at: new Date().toISOString(),
                elapsed: `${((Date.now() - t0) / 1000).toFixed(2)}s`,
                results: payload,
            }).eq('id', item.id);
            console.log(`⚡ [PORTAL-LIVE] SALUS (:2450) consultado para DNI ${dni} en ${Date.now() - t0}ms`);
        } catch (err) {
            await supabase.from('salus_sync_requests').update({
                status: 'error',
                completed_at: new Date().toISOString(),
                error: err.message,
            }).eq('id', item.id);
        }
    } catch (_) { /* ignore */ } finally {
        portalLiveBusy = false;
    }
}

setInterval(sendHeartbeat, 15000);
setInterval(processGuardiaOperativaQueue, 2500);
setInterval(processPortalPatientLiveQueue, 1500);
setInterval(processSyncRequestsQueue, 4000);
setTimeout(sendHeartbeat, 2000);
setTimeout(processGuardiaOperativaQueue, 2200);
setTimeout(processSyncRequestsQueue, 3000);

app.listen(PORT, '0.0.0.0', () => {
    console.log(`
â•”â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•—
â•‘  🏥 SALUS Sync Server — ADM-QUI                    â•‘
â•‘  Puerto: ${PORT}                                      â•‘
â•‘  SQL Server: 128.223.16.29:2450 (SALUS)            â•‘
â•‘  Supabase: ${supabaseUrl ? '–… Configurado' : 'âŒ FALTA'}                       â•‘
â•‘                                                    â•‘
â•‘  Endpoints:                                        â•‘
â•‘    GET /api/salus/sync-all    (todo de una vez)     â•‘
â•‘    GET /api/salus/sync/cirugias                     â•‘
â•‘    GET /api/salus/sync/presupuestos                 â•‘
â•‘    GET /api/salus/sync/deudas                       â•‘
â•‘    GET /api/salus/sync/asociaciones                     â•‘
â•‘    GET /api/salus/sync/laboratorios                     
    GET /api/salus/sync/consultas                        
    GET /api/salus/health                            â•‘
â•šâ• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• â• 
    `);
    getPool()
        .then(() => console.log('✅ Conexión inicial a SALUS lista.'))
        .catch(err => console.warn('⚠️ Conexión inicial a SALUS diferida (se reintentará en cada ciclo):', err.message));

    console.log('⚙️ Configurando sincronizadores automáticos de Contact Center y SALUS...');
    {
        // 1. TURNOS ONLINE (Cada 10 min)
        setTimeout(async () => {
            try {
                console.log('⏰ [Turnos Online Auto] Ejecutando sincronización inicial...');
                const poolInst = await getPool();
                await syncTurnosOnlineToSupabase(poolInst, { days: 2, supabaseClient: supabase });
                console.log('⏰ [Turnos Online Auto] ✅ Sincronización inicial completada con éxito.');
            } catch (e) {
                console.warn('⚠️ [Turnos Online Auto] Error en sincronización inicial:', e.message);
            }
        }, 15000);

        setInterval(async () => {
            if (syncInProgress) return;
            try {
                console.log('⏰ [Turnos Online Auto] Ejecutando sincronización periódica (cada 10 min)...');
                const poolInst = await getPool();
                await syncTurnosOnlineToSupabase(poolInst, { days: 2, supabaseClient: supabase });
                console.log('⏰ [Turnos Online Auto] ✅ Sincronización periódica finalizada.');
            } catch (e) {
                console.warn('⚠️ [Turnos Online Auto] Error en ciclo periódico:', e.message);
            }
        }, 10 * 60 * 1000);

        // 1b. TURNOS ACTIVOS Y PRÓXIMAS VISITAS (Cada 2 min, independiente de syncInProgress)
        let turnosActivosAutoRunning = false;
        const runTurnosActivosCycle = async (label) => {
            if (turnosActivosAutoRunning) return;
            turnosActivosAutoRunning = true;
            try {
                console.log(`⏰ [Turnos Activos Auto] ${label}...`);
                const poolInst = await getPool();
                await syncTurnosActivos(poolInst, supabase);
            } catch (e) {
                console.warn('⚠️ [Turnos Activos Auto] Error en ciclo:', e.message);
            } finally {
                turnosActivosAutoRunning = false;
            }
        };

        setTimeout(() => runTurnosActivosCycle('Sincronización inicial de visitas próximas'), 10000);
        setInterval(() => runTurnosActivosCycle('Sincronización periódica (cada 2 min)'), 2 * 60 * 1000);

        // 1b-2. ALTAS ADMINISTRATIVAS / FICHAS (Cada 20 min entre 06:00 y 22:00)
        // Garantiza que recepción encuentre las fichas cargadas al iniciar la jornada (7:00)
        // sin depender de una sincronización manual.
        let altasAutoRunning = false;
        const runAltasAutoCycle = async (label) => {
            if (syncInProgress || altasAutoRunning) return;
            const hour = new Date().getHours();
            if (hour < 6 || hour >= 22) return;
            altasAutoRunning = true;
            try {
                console.log(`⏰ [Altas Auto] ${label}...`);
                const poolInst = await getPool();
                const r = await syncAltasAdministrativas(poolInst, true);
                console.log(`⏰ [Altas Auto] ✅ Finalizado (${JSON.stringify(r)?.slice(0, 120)})`);
            } catch (e) {
                console.warn('⚠️ [Altas Auto] Error:', e.message);
            } finally {
                altasAutoRunning = false;
            }
        };
        setTimeout(() => runAltasAutoCycle('Sincronización inicial de altas administrativas'), 30000);
        setInterval(() => runAltasAutoCycle('Sincronización periódica de altas (cada 20 min)'), 20 * 60 * 1000);

        // 1c. CENSO DE CAMAS UCI (Cada 10 min)
        setTimeout(async () => {
            try {
                console.log('⏰ [Censo Camas Auto] Sincronización inicial de camas UCI...');
                await syncCensoCamas();
            } catch (e) {
                console.warn('⚠️ [Censo Camas Auto] Error en sincronización inicial:', e.message);
            }
        }, 20000);

        setInterval(async () => {
            if (syncInProgress) return;
            try {
                console.log('⏰ [Censo Camas Auto] Ejecutando sincronización periódica de camas UCI (cada 10 min)...');
                await syncCensoCamas();
            } catch (e) {
                console.warn('⚠️ [Censo Camas Auto] Error en ciclo periódico:', e.message);
            }
        }, 10 * 60 * 1000);

        // 2. DIAGNÓSTICOS, SÍNTOMAS Y EVOLUCIÓN (Cada 20 min)
        setTimeout(async () => {
            try {
                console.log('⏰ [Diagnósticos Auto] Ejecutando sincronización inicial (últimos 7 días)...');
                const f7 = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString().split('T')[0];
                await syncDiagnosticos(f7);
                console.log('⏰ [Diagnósticos Auto] ✅ Sincronización inicial completada con éxito.');
            } catch (e) {
                console.warn('⚠️ [Diagnósticos Auto] Error en sincronización inicial:', e.message);
            }
        }, 30000);

        setInterval(async () => {
            if (syncInProgress) return;
            try {
                console.log('⏰ [Diagnósticos Auto] Ejecutando sincronización periódica (últimos 7 días)...');
                const f7 = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString().split('T')[0];
                await syncDiagnosticos(f7);
                console.log('⏰ [Diagnósticos Auto] ✅ Sincronización periódica finalizada.');
            } catch (e) {
                console.warn('⚠️ [Diagnósticos Auto] Error en ciclo periódico:', e.message);
            }
        }, 20 * 60 * 1000);

        // 3. PARÁMETROS MÉDICOS Y AGENDAS (Cada 30 min)
        setTimeout(async () => {
            try {
                console.log('⏰ [Médicos Auto] Ejecutando sincronización inicial de parámetros y condiciones...');
                await syncDoctorParameters();
                console.log('⏰ [Médicos Auto] ✅ Sincronización inicial completada con éxito.');
            } catch (e) {
                console.warn('⚠️ [Médicos Auto] Error en sincronización inicial:', e.message);
            }
        }, 45000);

        setInterval(async () => {
            if (syncInProgress) return;
            try {
                console.log('⏰ [Médicos Auto] Ejecutando sincronización periódica de parámetros...');
                await syncDoctorParameters();
                console.log('⏰ [Médicos Auto] ✅ Sincronización periódica finalizada.');
            } catch (e) {
                console.warn('⚠️ [Médicos Auto] Error en ciclo periódico:', e.message);
            }
        }, 30 * 60 * 1000);

        // 4. HISTORIAL CLÍNICO CONTACT CENTER (Cada 4 min y al inicio)
        // Sincroniza consultas, diagnósticos y síntomas de los pacientes de Contact Center hacia Supabase
        async function syncHistorialContactCenter() {
            if (syncInProgress) return;
            try {
                const poolInst = await getPool();
                // Solo pacientes con actividad reciente (antes: siempre los 50 últimos, 24/7, aun sin mensajes nuevos)
                const activitySince = new Date(Date.now() - 30 * 60 * 1000).toISOString();
                const { data: convs, error: convErr } = await supabase
                    .from('contact_center_conversations')
                    .select('phone, dni, nhc, nombre_completo')
                    .or('dni.not.is.null,nhc.not.is.null')
                    .gte('last_message_at', activitySince)
                    .order('last_message_at', { ascending: false })
                    .limit(25);

                if (!convErr && convs && convs.length > 0) {
                    console.log(`⏰ [Historial Contact Center Auto] Sincronizando historial 360 de ${convs.length} pacientes activos hacia Supabase...`);
                    for (const c of convs) {
                        try {
                            await getPacienteHistorialClinico(poolInst, {
                                nhc: c.nhc,
                                dni: c.dni,
                                telefono: c.phone,
                                nombre: c.nombre_completo
                            });
                        } catch (_) {
                            // Ignorar errores individuales para no interrumpir el lote
                        }
                    }
                    console.log('⏰ [Historial Contact Center Auto] ✅ Sincronización de historiales completada con éxito.');
                }
            } catch (e) {
                console.warn('⚠️ [Historial Contact Center Auto] Error en ciclo:', e.message);
            }
        }

        setTimeout(syncHistorialContactCenter, 5000);
        setInterval(syncHistorialContactCenter, 4 * 60 * 1000);

        // 4.B RESOLUCIÓN AUTOMÁTICA DE PACIENTES EN CONTACT CENTER VÍA SALUS
        // Cuando un paciente escribe su DNI por WhatsApp, si aún no está enriquecido con SALUS (falta NHC u obra social),
        // este proceso busca en SALUS en tiempo real, guarda en hospital_pacientes y actualiza la conversación al instante.
        // Memoria de DNIs ya procesados: evita reescribir la misma conversación cada 8 s
        // cuando SALUS no tiene NHC u obra social (eso generaba una tormenta de eventos Realtime en las consolas).
        const resolvedDniCache = new Map(); // key: phone|dni -> timestamp
        const RESOLVER_RETRY_MS = 10 * 60 * 1000;

        async function resolveMissingPatientsInConversations() {
            if (syncInProgress) return;
            try {
                const { data: convs, error } = await supabase
                    .from('contact_center_conversations')
                    .select('phone, dni, nhc, obra_social, es_paciente_existente, nombre_completo, fecha_nacimiento')
                    .not('dni', 'is', null)
                    .or('es_paciente_existente.is.false,nhc.is.null,obra_social.is.null')
                    .order('last_message_at', { ascending: false })
                    .limit(15);

                if (error || !convs || convs.length === 0) return;

                const poolInst = await getPool();
                const now = Date.now();
                for (const c of convs) {
                    const cleanDni = String(c.dni || '').trim().replace(/\D/g, '');
                    if (!cleanDni || cleanDni.length < 5) continue;

                    const cacheKey = `${c.phone}|${cleanDni}`;
                    const lastTry = resolvedDniCache.get(cacheKey);
                    if (lastTry && now - lastTry < RESOLVER_RETRY_MS) continue;
                    resolvedDniCache.set(cacheKey, now);

                    const res = await poolInst.request()
                        .input('dni', sql.VarChar(50), cleanDni)
                        .query(`
                            SELECT TOP 1
                                id, nombre, nombre1, nombre2, NIF, NHC, mutua, telefono1, FechaNacimiento,
                                DATEDIFF(hour, FechaNacimiento, GETDATE())/8766 AS edad
                            FROM PR_FICHA_PACIENTE_QRY
                            WHERE tipoEntidad = 1
                              AND (NIF = @dni OR NIF LIKE '%' + @dni)
                        `);

                    if (res.recordset && res.recordset.length > 0) {
                        const p = res.recordset[0];
                        const birth = p.FechaNacimiento ? new Date(p.FechaNacimiento).toISOString().split('T')[0] : null;
                        const formattedBirth = birth ? `${birth.split('-')[2]}/${birth.split('-')[1]}/${birth.split('-')[0]}` : null;

                        const nextValues = {
                            nombre_completo: p.nombre || c.nombre_completo,
                            nhc: p.NHC != null ? String(p.NHC) : c.nhc,
                            obra_social: p.mutua || c.obra_social,
                            fecha_nacimiento: formattedBirth || c.fecha_nacimiento,
                            es_paciente_existente: true
                        };
                        const changed = Object.keys(nextValues).some(k => String(nextValues[k] ?? '') !== String(c[k] ?? ''));
                        if (!changed) continue; // Nada nuevo: no tocar la fila (no dispara Realtime)

                        // 1. Guardar en hospital_pacientes para que esté disponible en Supabase
                        await supabase.from('hospital_pacientes').upsert({
                            id_paciente: p.id,
                            nombre: p.nombre,
                            dni: p.NIF,
                            nhc: p.NHC,
                            coseguro: p.mutua,
                            fecha_nacimiento: p.FechaNacimiento,
                            edad: p.edad,
                            telefono: p.telefono1,
                            updated_at: new Date().toISOString()
                        }, { onConflict: 'id_paciente' });

                        // 2. Actualizar contact_center_conversations solo con datos nuevos
                        await supabase.from('contact_center_conversations').update({
                            ...nextValues,
                            updated_at: new Date().toISOString()
                        }).eq('phone', c.phone);

                        console.log(`[Paciente Auto-Resolver] ✅ Conversación ${c.phone} vinculada exitosamente con SALUS: ${p.nombre} (DNI ${p.NIF}, NHC ${p.NHC}, Cobertura: ${p.mutua})`);
                    }
                }
                // Limpieza de memoria
                for (const [k, t] of resolvedDniCache) {
                    if (now - t > RESOLVER_RETRY_MS * 3) resolvedDniCache.delete(k);
                }
            } catch (_) { }
        }

        setTimeout(resolveMissingPatientsInConversations, 2000);
        setInterval(resolveMissingPatientsInConversations, 20000);

        // 5. INCENTIVOS CONTACT CENTER MES A MES (Inicio y cada 15 min)
        async function syncIncentivosCiclo() {
            if (syncInProgress) return;
            try {
                const currentMonthIso = new Date().toISOString().substring(0, 7);
                const meses = Array.from(new Set(['2026-08', '2026-09', '2026-10', '2026-11', currentMonthIso]));
                for (const m of meses) {
                    await syncIncentivosContactCenterToSupabase(m);
                }
            } catch (e) {
                console.warn('⚠️ [Incentivos Auto] Error en ciclo:', e.message);
            }
        }
        setTimeout(syncIncentivosCiclo, 6000);
        setInterval(syncIncentivosCiclo, 15 * 60 * 1000);

        // 5b. TURNOS DIARIOS CONTACT CENTER (Final de Turno y Mapeo DNI con SALUS - Inicio y cada 45 seg)
        let turnosDiariosRunning = false;
        let turnosDiariosCycleCount = 0;
        async function syncTurnosDiariosCiclo() {
            if (turnosDiariosRunning) return;
            turnosDiariosRunning = true;
            try {
                await syncTurnosContactCenter();
                if (turnosDiariosCycleCount % 4 === 0) {
                    await syncWhatsAppCancellations();
                }
                turnosDiariosCycleCount++;
            } catch (e) {
                console.warn('⚠️ [Turnos Diarios Auto] Error en ciclo:', e.message);
            } finally {
                turnosDiariosRunning = false;
            }
        }
        setTimeout(syncTurnosDiariosCiclo, 3000);
        setInterval(syncTurnosDiariosCiclo, 45 * 1000);

        // 5c. GUARDIA OPERATIVA EN TIEMPO REAL (Internado Camas + Cobros cada 60 seg · Guardia DxI cada 3 min)
        let guardiaOpRunning = false;
        let guardiaOpCycle = 0;
        async function syncGuardiaOperativaCiclo() {
            if (guardiaOpRunning) return;
            guardiaOpRunning = true;
            try {
                const dbPool = await getPool();
                await syncInternadoRealTime(dbPool, { includeHistory: guardiaOpCycle % 3 === 0 });
                if (guardiaOpCycle % 3 === 0) {
                    await syncGuardiaDxiOperativa(dbPool);
                }
                guardiaOpCycle++;
            } catch (e) {
                console.warn('⚠️ [Guardia Operativa Auto] Error en ciclo:', e.message);
            } finally {
                guardiaOpRunning = false;
            }
        }
        setTimeout(syncGuardiaOperativaCiclo, 8000);
        setInterval(syncGuardiaOperativaCiclo, 60 * 1000);

        // 6. AVISOS AUTOMÁTICOS COLA CONTACT CENTER (Demoras 20 min y Fuera de Horario)
        async function runQueueAlertsCycle() {
            try {
                await processQueueWaitingAlerts({
                    supabaseClient: supabase,
                    supabaseUrl,
                    serviceKey: supabaseKey
                });
            } catch (e) {
                console.warn('⚠️ [Avisos Cola Auto] Error en ciclo:', e.message);
            }
        }
        setTimeout(runQueueAlertsCycle, 10000); // 10 segundos tras inicio
        setInterval(runQueueAlertsCycle, 2 * 60 * 1000); // cada 2 minutos

        // 7. GOBERNANZA DE DATOS (UCI, Días Cama, Estudios VLISE, Guardia, Hospital de Día - Al inicio y cada 45 min)
        let gobAutoRunning = false;
        async function runGobernanzaAutoCycle(label) {
            if (syncInProgress || gobAutoRunning) return;
            gobAutoRunning = true;
            try {
                console.log(`⏰ [Gobernanza Auto] ${label}...`);
                await runDailySync({ skipDoctors: true });
                console.log(`⏰ [Gobernanza Auto] ✅ Ciclo completado exitosamente.`);
            } catch (e) {
                console.warn('⚠️ [Gobernanza Auto] Error en ciclo:', e.message);
            } finally {
                gobAutoRunning = false;
            }
        }
        setTimeout(() => runGobernanzaAutoCycle('Sincronización inicial de Gobernanza'), 90000);
        setInterval(() => runGobernanzaAutoCycle('Sincronización periódica de Gobernanza (cada 45 min)'), 45 * 60 * 1000);

        // 8. PADRÓN MAESTRO DE PACIENTES (hospital_pacientes — últimos 7 días cada 60 min)
        let pacAutoRunning = false;
        async function runPacientesAutoCycle() {
            if (pacAutoRunning) return;
            pacAutoRunning = true;
            try {
                const res = await syncPacientes({ days: 7 });
                console.log(`👥 [Padrón Auto] ✅ ${res?.upserted || 0} pacientes actualizados desde SALUS.`);
            } catch (e) {
                console.warn('⚠️ [Padrón Auto] Error en ciclo:', e.message);
            } finally {
                pacAutoRunning = false;
            }
        }
        setTimeout(runPacientesAutoCycle, 20000);
        setInterval(runPacientesAutoCycle, 60 * 60 * 1000);
    }
});


process.on('SIGINT', async () => {
    console.log('\n🔒 Cerrando...');
    if (pool) await pool.close();
    process.exit(0);
});

process.on('uncaughtException', (err) => {
    console.error('❌ Error no capturado (uncaughtException):', err.message);
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('❌ Promesa rechazada no capturada (unhandledRejection):', reason);
});

