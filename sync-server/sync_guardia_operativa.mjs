/**
 * sync_guardia_operativa.mjs
 * Motor de sincronización en tiempo real (SALUS SQL Server :2450 -> Supabase)
 * para el módulo independiente "Guardia Operativa":
 *   1. Catálogo de Personal SALUS (`guardia_salus_usuarios_catalogo`)
 *   2. Guardia DxI Sede 2 (`SAN LUIS SUR`: TOMOGRAFIA, RADIOLOGIA, GUARDIAS ECOGRAFIAS)
 *      filtrado dinámicamente por `guardia_dxi_usuarios_whitelist` + alerta OSP sin coseguro
 *   3. Internado en Tiempo Real (`guardia_internado_camas` + `guardia_internado_cama_historial`)
 *      con cruce en vivo de Facturas, Cobros y Depósitos Sin Imputar.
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
        requestTimeout: 120000,
        connectionTimeout: 20000,
        tdsVersion: '7_4',
    },
};

const supabaseUrl = process.env.VITE_SUPABASE_URL || 'https://hakysnqiryimxbwdslwe.supabase.co';
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const supabase = createClient(supabaseUrl, supabaseKey);

function getArgDateISO(daysOffset = 0) {
    const d = new Date(Date.now() - 3 * 3600000 + daysOffset * 86400000);
    return d.toISOString().slice(0, 10);
}

/**
 * Trae todos los conceptos / líneas facturadas desde PR_FACTURAS_QRY para un conjunto de idFactura.
 */
async function fetchFacturaConceptosMap(pool, facturaIds) {
    const out = new Map();
    const ids = Array.from(new Set((facturaIds || []).map(Number).filter(n => Number.isFinite(n) && n > 0)));
    if (ids.length === 0) return out;

    for (let i = 0; i < ids.length; i += 100) {
        const chunk = ids.slice(i, i + 100);
        const req = pool.request();
        const params = chunk.map((id, idx) => {
            req.input(`fid${idx}`, sql.Int, id);
            return `@fid${idx}`;
        });
        const res = await req.query(`
            SELECT
                id AS idFactura,
                LTRIM(RTRIM(ISNULL(CodigoAlternativo, ''))) AS Codigo,
                LTRIM(RTRIM(ISNULL(NULLIF(descripcion, ''), ISNULL(descripcion1, '')))) AS Descripcion,
                ISNULL(cantidad, 1) AS Cantidad,
                ISNULL(importeUnitario, 0) AS Unitario,
                ISNULL(FLinVal_Total, ISNULL(importeUnitario, 0) * ISNULL(cantidad, 1)) AS Total,
                LTRIM(RTRIM(ISNULL(Familia, ''))) AS Familia,
                LTRIM(RTRIM(ISNULL(Servicio, ''))) AS Servicio,
                ISNULL(orden, 0) AS Orden
            FROM [SALUS].[dbo].[PR_FACTURAS_QRY] WITH (NOLOCK)
            WHERE id IN (${params.join(', ')})
            ORDER BY id, orden ASC
        `);
        for (const row of (res.recordset || [])) {
            const fid = Number(row.idFactura);
            if (!out.has(fid)) out.set(fid, []);
            out.get(fid).push({
                codigo: row.Codigo || null,
                descripcion: row.Descripcion || 'Concepto sin descripción',
                cantidad: Number(row.Cantidad) || 1,
                unitario: Number(row.Unitario) || 0,
                total: Number(row.Total) || 0,
                familia: row.Familia || null,
                servicio: row.Servicio || null,
            });
        }
    }
    return out;
}

function extractStudyCode(comentarios, tipoVisita) {
    const txt = `${comentarios || ''} ${tipoVisita || ''}`;
    const m = txt.match(/\b(\d{6}|\d{2}\.\d{2}\.\d{2})\b/);
    return m ? m[1] : null;
}

function classifyModalidad(agenda) {
    const a = String(agenda || '').toUpperCase().trim();
    if (a.includes('TOMOGRAF')) return 'TOMOGRAFIA';
    if (a.includes('RADIOLOG')) return 'RADIOLOGIA';
    if (a.includes('ECOGRAF')) return 'ECOGRAFIA';
    return 'OTRAS';
}

function isOspSinCoseguro(obraSocial, coseguro) {
    const os = String(obraSocial || '').toUpperCase().trim();
    const cos = String(coseguro || '').trim();
    const isOsp = os.startsWith('001') || os.includes('PROVINCIA');
    return isOsp && cos.length === 0;
}

function isHorarioGuardia(fechaISO, horaStr, feriadosSet) {
    if (!fechaISO || !horaStr) return false;
    const [hh, mm] = String(horaStr).split(':').map(Number);
    if (!Number.isFinite(hh)) return false;
    const mins = hh * 60 + (Number.isFinite(mm) ? mm : 0);
    // Madrugada 00:00 a 06:59 siempre es guardia (continuación de turno nocturno)
    if (mins < 7 * 60) return true;
    const d = new Date(`${fechaISO}T12:00:00-03:00`);
    const dow = d.getDay(); // 0=Dom, 6=Sab
    const isFindeOFeriado = dow === 0 || dow === 6 || feriadosSet.has(fechaISO);
    if (isFindeOFeriado) {
        return mins >= 13 * 60;
    }
    return mins >= 21 * 60;
}

function cleanDni(raw) {
    return String(raw || '').replace(/[^\d]/g, '').trim();
}

function normalizeText(raw) {
    return String(raw || '').trim() || null;
}

/**
 * 1. Sincroniza el catálogo completo de usuarios/personal SALUS para el buscador dinámico
 */
export async function syncSalusPersonalCatalog(externalPool = null) {
    const pool = externalPool || await new sql.ConnectionPool(SQL_CONFIG).connect();
    try {
        const res = await pool.request().query(`
            SELECT id AS salus_personal_id, LTRIM(RTRIM(Nombre)) AS nombre
            FROM [SALUS].[dbo].[Personal] WITH (NOLOCK)
            WHERE Nombre IS NOT NULL AND LTRIM(RTRIM(Nombre)) <> ''
            ORDER BY Nombre
        `);
        const now = new Date().toISOString();
        const rows = (res.recordset || []).map(r => ({
            salus_personal_id: Number(r.salus_personal_id),
            nombre: String(r.nombre).trim(),
            updated_at: now,
        }));

        const BATCH = 500;
        for (let i = 0; i < rows.length; i += BATCH) {
            const { error } = await supabase
                .from('guardia_salus_usuarios_catalogo')
                .upsert(rows.slice(i, i + BATCH), { onConflict: 'salus_personal_id' });
            if (error) throw new Error(`Upsert personal batch ${i}: ${error.message}`);
        }
        console.log(`[syncGuardiaOperativa] Catálogo Personal SALUS: ${rows.length} registros.`);
        return { success: true, total: rows.length };
    } finally {
        if (!externalPool) await pool.close();
    }
}

/**
 * 2. Sincroniza Guardia DxI Sede 2 (SAN LUIS SUR) filtrada por whitelist dinámica de Usuario Creación
 */
export async function syncGuardiaDxiOperativa(externalPool = null, { fechaDesde, fechaHasta } = {}) {
    const desde = fechaDesde || getArgDateISO(-45);
    const hasta = fechaHasta || getArgDateISO(0);

    // Leer whitelist activa y feriados desde Supabase
    const [{ data: wlRows, error: wlErr }, { data: ferRows }] = await Promise.all([
        supabase.from('guardia_dxi_usuarios_whitelist').select('nombre_salus').eq('activo', true),
        supabase.from('guardia_feriados').select('fecha'),
    ]);
    if (wlErr) throw new Error(`Error leyendo whitelist: ${wlErr.message}`);

    const activeUsers = (wlRows || [])
        .map(r => String(r.nombre_salus || '').toUpperCase().trim())
        .filter(Boolean);
    const feriadosSet = new Set((ferRows || []).map(f => String(f.fecha).slice(0, 10)));

    if (activeUsers.length === 0) {
        console.log('[syncGuardiaDxiOperativa] Whitelist vacía, omitiendo sync.');
        return { success: true, total: 0, desde, hasta };
    }

    const pool = externalPool || await new sql.ConnectionPool(SQL_CONFIG).connect();
    try {
        // Construir parámetros seguros para el IN de usuarios creación
        const req = pool.request()
            .input('desde', sql.VarChar(10), desde)
            .input('hasta', sql.VarChar(10), hasta);

        const userPlaceholders = activeUsers.map((u, idx) => {
            req.input(`u${idx}`, sql.NVarChar(150), u);
            return `@u${idx}`;
        });

        const result = await req.query(`
            SELECT
                v.idVisita,
                CONVERT(VARCHAR(10), v.[Fecha Visita], 120) AS Fecha,
                LEFT(ISNULL(v.[Hora Inicio Visita Formato Texto], ''), 5) AS Hora,
                CONVERT(VARCHAR(7), v.[Fecha Visita], 120) AS Periodo,
                LTRIM(RTRIM(ISNULL(v.Agenda, ''))) AS AgendaSalus,
                ISNULL(v.VIS_Centro, ISNULL(v.Centro, 'SAN LUIS SUR')) AS Centro,
                v.IdPaciente,
                LTRIM(RTRIM(ISNULL(v.Paciente, 'SIN NOMBRE'))) AS Paciente,
                LTRIM(RTRIM(ISNULL(v.NIF, ''))) AS DNI,
                LTRIM(RTRIM(ISNULL(v.NHC, ''))) AS NHC,
                LTRIM(RTRIM(ISNULL(v.Sexo, ''))) AS Sexo,
                v.Edad,
                LTRIM(RTRIM(ISNULL(v.telefono1, ''))) AS Telefono1,
                LTRIM(RTRIM(ISNULL(v.telefono2, ''))) AS Telefono2,
                LTRIM(RTRIM(ISNULL(v.Cliente, 'PARTICULAR'))) AS ObraSocial,
                LTRIM(RTRIM(ISNULL(v.Coseguro, ''))) AS Coseguro,
                CASE
                    WHEN LTRIM(ISNULL(v.Cliente, '')) LIKE '[0-9]%'
                         AND LTRIM(ISNULL(v.Cliente, '')) NOT LIKE '042%'
                    THEN 'Obra Social'
                    ELSE 'Particular'
                END AS TipoFinanciador,
                LTRIM(RTRIM(ISNULL(v.[Tipo Visita], 'SIN ESPECIFICAR'))) AS Estudio,
                LEFT(ISNULL(v.Comentarios, ''), 600) AS Comentarios,
                LTRIM(RTRIM(ISNULL(v.Asistencia, 'Sin Registrar'))) AS Asistencia,
                LTRIM(RTRIM(ISNULL(v.Responsable, ''))) AS Responsable,
                LTRIM(RTRIM(ISNULL(NULLIF(v.[Persona referidora], ''), ISNULL(v.[Doctor por Defecto], '')))) AS Solicitante,
                LTRIM(RTRIM(ISNULL(v.[Usuario Creacion Nombre], ''))) AS UsuarioCreacion
            FROM [SALUS].[dbo].[VLISE_Visitas] v WITH (NOLOCK)
            WHERE v.[Fecha Visita] >= CAST(@desde AS DATETIME)
              AND v.[Fecha Visita] < DATEADD(day, 1, CAST(@hasta AS DATETIME))
              AND UPPER(ISNULL(v.VIS_Centro, ISNULL(v.Centro, ''))) LIKE '%SAN LUIS SUR%'
              AND UPPER(LTRIM(RTRIM(ISNULL(v.Agenda, '')))) IN ('TOMOGRAFIA', 'RADIOLOGIA', 'GUARDIAS ECOGRAFIAS')
              AND UPPER(LTRIM(RTRIM(ISNULL(v.[Usuario Creacion Nombre], '')))) IN (${userPlaceholders.join(', ')})
            ORDER BY v.[Fecha Visita] DESC, v.idVisita DESC
        `);

        const now = new Date().toISOString();
        const dedup = new Map();
        for (const r of (result.recordset || [])) {
            const id = Number(r.idVisita);
            if (!id) continue;
            const ospSinCos = isOspSinCoseguro(r.ObraSocial, r.Coseguro);
            dedup.set(id, {
                salus_visita_id: id,
                fecha: r.Fecha,
                hora: normalizeText(r.Hora),
                periodo: r.Periodo,
                modalidad: classifyModalidad(r.AgendaSalus),
                agenda_salus: r.AgendaSalus,
                centro: r.Centro,
                id_paciente: r.IdPaciente ? Number(r.IdPaciente) : null,
                paciente: r.Paciente,
                dni: normalizeText(r.DNI),
                nhc: normalizeText(r.NHC),
                sexo: normalizeText(r.Sexo),
                edad: Number.isFinite(Number(r.Edad)) ? Number(r.Edad) : null,
                telefono1: normalizeText(r.Telefono1),
                telefono2: normalizeText(r.Telefono2),
                obra_social: r.ObraSocial,
                coseguro: normalizeText(r.Coseguro),
                tipo_financiador: r.TipoFinanciador,
                es_osp_sin_coseguro: ospSinCos,
                codigo_estudio: extractStudyCode(r.Comentarios, r.Estudio),
                estudio: r.Estudio,
                comentarios: normalizeText(r.Comentarios),
                asistencia: r.Asistencia || 'Sin Registrar',
                responsable: normalizeText(r.Responsable),
                solicitante: normalizeText(r.Solicitante),
                usuario_creacion: normalizeText(r.UsuarioCreacion),
                es_horario_guardia: isHorarioGuardia(r.Fecha, r.Hora, feriadosSet),
                updated_at: now,
            });
        }

        const rows = Array.from(dedup.values());

        // B. Cruce de Facturas (TABLEAU_Facturas Con Detalle Cobros) por DNI del paciente
        //    y Cobros/Depósitos (VLISE_Cobros) por idPaciente / NHC en ventana [desde - 1d, hasta + 7d]
        const dniRawSet = new Set();
        const pacIdSet = new Set();
        const nhcSet = new Set();
        for (const r of rows) {
            if (r.dni) {
                const raw = String(r.dni).trim();
                const clean = cleanDni(raw);
                if (raw) dniRawSet.add(raw);
                if (clean) dniRawSet.add(clean);
            }
            if (r.id_paciente) pacIdSet.add(Number(r.id_paciente));
            if (r.nhc) nhcSet.add(String(r.nhc).trim());
        }

        const facturasByDni = new Map();
        const dniList = Array.from(dniRawSet);
        for (let i = 0; i < dniList.length; i += 100) {
            const chunk = dniList.slice(i, i + 100);
            const fReq = pool.request()
                .input('fDesde', sql.VarChar(10), desde)
                .input('fHasta', sql.VarChar(10), hasta);
            const params = chunk.map((d, idx) => {
                fReq.input(`d${idx}`, sql.VarChar(30), d);
                return `@d${idx}`;
            });
            const fRes = await fReq.query(`
                SELECT
                    f.idfactura,
                    CONVERT(VARCHAR(10), f.Fecha, 120) AS Fecha,
                    LTRIM(RTRIM(ISNULL(f.[Numero factura], ''))) AS NumeroFactura,
                    LTRIM(RTRIM(ISNULL(f.[Cliente NIF], ''))) AS ClienteNIF,
                    LTRIM(RTRIM(ISNULL(f.Cliente, ''))) AS Cliente,
                    LTRIM(RTRIM(ISNULL(f.[Tipo cliente], ''))) AS TipoCliente,
                    f.[Total factura] AS TotalFactura,
                    f.[Importe cobrado] AS ImporteCobrado,
                    f.Deuda AS Deuda,
                    LTRIM(RTRIM(ISNULL(f.FormaPago, ''))) AS FormaPago,
                    LTRIM(RTRIM(ISNULL(f.[Usuario Creacion], ''))) AS UsuarioCreacion
                FROM [SALUS].[dbo].[TABLEAU_Facturas Con Detalle Cobros] f WITH (NOLOCK)
                WHERE f.Fecha >= DATEADD(DAY, -1, CAST(@fDesde AS DATE))
                  AND f.Fecha <= DATEADD(DAY, 7, CAST(@fHasta AS DATE))
                  AND f.[Cliente NIF] IN (${params.join(', ')})
                ORDER BY f.Fecha DESC, f.idfactura DESC
            `);
            // Fusionar la fila de detalle (FormaPago) y la fila "TOTAL FACTURA ->" (Total/Deuda) por idfactura
            const mergedById = new Map();
            for (const f of (fRes.recordset || [])) {
                const dniKey = cleanDni(f.ClienteNIF);
                if (!dniKey || !f.idfactura) continue;
                const mapKey = `${dniKey}_${f.idfactura}`;
                const cleanNum = String(f.NumeroFactura || '').replace(/\s*TOTAL FACTURA\s*->\s*$/i, '').trim();
                const isSummary = /TOTAL FACTURA/i.test(String(f.NumeroFactura || ''));
                if (!mergedById.has(mapKey)) {
                    mergedById.set(mapKey, {
                        dniKey,
                        id_factura: Number(f.idfactura),
                        numero_factura: cleanNum,
                        fecha: f.Fecha,
                        cliente: f.Cliente,
                        tipo_cliente: f.TipoCliente,
                        total: 0,
                        cobrado: 0,
                        deuda: 0,
                        formas_pago: new Set(),
                        usuario: f.UsuarioCreacion || null,
                    });
                }
                const entry = mergedById.get(mapKey);
                if (cleanNum && !entry.numero_factura) entry.numero_factura = cleanNum;
                if (f.FormaPago) entry.formas_pago.add(f.FormaPago);
                if (f.UsuarioCreacion && !entry.usuario) entry.usuario = f.UsuarioCreacion;
                if (isSummary || f.TotalFactura !== null) {
                    if (f.TotalFactura !== null && f.TotalFactura !== undefined) entry.total = Number(f.TotalFactura) || 0;
                    if (f.ImporteCobrado !== null && f.ImporteCobrado !== undefined) entry.cobrado = Number(f.ImporteCobrado) || 0;
                    if (f.Deuda !== null && f.Deuda !== undefined) entry.deuda = Number(f.Deuda) || 0;
                } else if (entry.total === 0 && f.ImporteCobrado !== null && f.ImporteCobrado !== undefined) {
                    entry.cobrado = Math.max(entry.cobrado, Number(f.ImporteCobrado) || 0);
                }
            }
            for (const entry of mergedById.values()) {
                if (!facturasByDni.has(entry.dniKey)) facturasByDni.set(entry.dniKey, []);
                facturasByDni.get(entry.dniKey).push({
                    id_factura: entry.id_factura,
                    numero_factura: entry.numero_factura,
                    fecha: entry.fecha,
                    cliente: entry.cliente,
                    tipo_cliente: entry.tipo_cliente,
                    total: entry.total || entry.cobrado,
                    cobrado: entry.cobrado,
                    deuda: entry.deuda,
                    forma_pago: Array.from(entry.formas_pago).join(' / ') || null,
                    usuario: entry.usuario,
                });
            }
        }

        // Adjuntar conceptos facturados (PR_FACTURAS_QRY) a todas las facturas DxI encontradas
        const allDxiFacturaIds = [];
        for (const list of facturasByDni.values()) {
            for (const f of list) allDxiFacturaIds.push(f.id_factura);
        }
        const dxiConceptosMap = await fetchFacturaConceptosMap(pool, allDxiFacturaIds);
        for (const list of facturasByDni.values()) {
            for (const f of list) {
                f.conceptos = dxiConceptosMap.get(f.id_factura) || [];
            }
        }

        // Cobros en VLISE_Cobros por idPaciente / NHC (cubre también menores cuya factura se emitió a nombre del padre/madre)
        const cobrosByPacId = new Map();
        const cobrosByNhc = new Map();
        const pacIds = Array.from(pacIdSet);
        const nhcs = Array.from(nhcSet);
        const seenCobroId = new Set();
        const pushCobro = (c) => {
            const idC = String(c.idCobro);
            if (seenCobroId.has(idC)) return;
            seenCobroId.add(idC);
            const imp = Number(c.Importe) || 0;
            if (imp <= 0) return;
            const obj = {
                id_cobro: Number(c.idCobro),
                fecha: c.Fecha,
                importe: imp,
                forma_pago: c.FormaPago || null,
                tipo_cobro: c.TipoCobro || null,
                comentario: normalizeText(c.Comentario),
                usuario: c.Usuario || null,
            };
            if (c.idPaciente) {
                const pid = Number(c.idPaciente);
                if (!cobrosByPacId.has(pid)) cobrosByPacId.set(pid, []);
                cobrosByPacId.get(pid).push(obj);
            }
            const nhcKey = String(c.NHC || '').trim();
            if (nhcKey) {
                if (!cobrosByNhc.has(nhcKey)) cobrosByNhc.set(nhcKey, []);
                cobrosByNhc.get(nhcKey).push(obj);
            }
        };

        for (let i = 0; i < Math.max(pacIds.length, nhcs.length); i += 100) {
            const pidChunk = pacIds.slice(i, i + 100);
            const nhcChunk = nhcs.slice(i, i + 100);
            if (pidChunk.length === 0 && nhcChunk.length === 0) break;
            const cReq = pool.request()
                .input('cDesde', sql.VarChar(10), desde)
                .input('cHasta', sql.VarChar(10), hasta);
            const whereParts = [];
            if (pidChunk.length > 0) {
                const pParams = pidChunk.map((pid, idx) => {
                    cReq.input(`p${idx}`, sql.Int, pid);
                    return `@p${idx}`;
                });
                whereParts.push(`v.idPaciente IN (${pParams.join(', ')})`);
            }
            if (nhcChunk.length > 0) {
                const nParams = nhcChunk.map((n, idx) => {
                    cReq.input(`n${idx}`, sql.VarChar(30), n);
                    return `@n${idx}`;
                });
                whereParts.push(`v.[NHC Cliente] IN (${nParams.join(', ')})`);
            }
            const cRes = await cReq.query(`
                SELECT
                    v.idCobro,
                    CONVERT(VARCHAR(10), v.fecha, 120) AS Fecha,
                    ISNULL(v.ImporteCobro, 0) AS Importe,
                    v.idPaciente,
                    LTRIM(RTRIM(ISNULL(v.[NHC Cliente], ''))) AS NHC,
                    LTRIM(RTRIM(ISNULL(v.[Forma Pago], ''))) AS FormaPago,
                    LTRIM(RTRIM(ISNULL(v.[Tipo Cobro], ''))) AS TipoCobro,
                    LTRIM(RTRIM(ISNULL(v.Comentario, ''))) AS Comentario,
                    LTRIM(RTRIM(ISNULL(v.[Personal de Pago], ''))) AS Usuario
                FROM [SALUS].[dbo].[VLISE_Cobros] v WITH (NOLOCK)
                WHERE v.fecha >= DATEADD(DAY, -1, CAST(@cDesde AS DATE))
                  AND v.fecha <= DATEADD(DAY, 7, CAST(@cHasta AS DATE))
                  AND (${whereParts.join(' OR ')})
                  AND ISNULL(v.ImporteCobro, 0) > 0
                ORDER BY v.fecha DESC, v.idCobro DESC
            `);
            for (const c of (cRes.recordset || [])) pushCobro(c);
        }

        // Helper para verificar si la fecha de factura/cobro corresponde a la ventana [-1, +7] días del estudio
        const inBillingWindow = (studyDateStr, billDateStr) => {
            if (!studyDateStr || !billDateStr) return false;
            const tStudy = new Date(`${studyDateStr}T12:00:00Z`).getTime();
            const tBill = new Date(`${billDateStr}T12:00:00Z`).getTime();
            if (Number.isNaN(tStudy) || Number.isNaN(tBill)) return false;
            const diffDays = (tBill - tStudy) / 86400000;
            return diffDays >= -1 && diffDays <= 7;
        };

        for (const r of rows) {
            const dniKey = cleanDni(r.dni);
            const rawFacts = dniKey ? (facturasByDni.get(dniKey) || []) : [];
            const matchedFacts = rawFacts.filter(f => inBillingWindow(r.fecha, f.fecha));

            const rawCobrosMap = new Map();
            for (const c of (r.id_paciente ? (cobrosByPacId.get(Number(r.id_paciente)) || []) : [])) {
                if (inBillingWindow(r.fecha, c.fecha)) rawCobrosMap.set(c.id_cobro, c);
            }
            for (const c of (r.nhc ? (cobrosByNhc.get(String(r.nhc).trim()) || []) : [])) {
                if (inBillingWindow(r.fecha, c.fecha)) rawCobrosMap.set(c.id_cobro, c);
            }
            const matchedCobros = Array.from(rawCobrosMap.values());

            const totalFacturado = matchedFacts.reduce((acc, f) => acc + (Number(f.total) || 0), 0);
            const totalCobradoFact = matchedFacts.reduce((acc, f) => acc + (Number(f.cobrado) || 0), 0);
            const totalDeuda = matchedFacts.reduce((acc, f) => acc + (Number(f.deuda) || 0), 0);
            const totalCobrosDirectos = matchedCobros.reduce((acc, c) => acc + (Number(c.importe) || 0), 0);

            let estadoFactura = 'SIN_FACTURA';
            if (matchedFacts.length > 0) {
                if (totalDeuda <= 0 && totalCobradoFact > 0) estadoFactura = 'COBRADO';
                else if (totalCobradoFact > 0 && totalDeuda > 0) estadoFactura = 'PARCIAL';
                else estadoFactura = 'CON_DEUDA';
            } else if (matchedCobros.length > 0) {
                estadoFactura = 'SOLO_COBRO';
            }

            r.estado_factura_salus = estadoFactura;
            r.total_facturado = totalFacturado;
            r.total_cobrado = matchedFacts.length > 0 ? totalCobradoFact : totalCobrosDirectos;
            r.total_deuda = totalDeuda;
            r.cantidad_facturas = matchedFacts.length;
            r.facturas_json = matchedFacts;
            r.cobros_json = matchedCobros;
        }

        const BATCH = 500;
        for (let i = 0; i < rows.length; i += BATCH) {
            const { error } = await supabase
                .from('guardia_dxi_estudios')
                .upsert(rows.slice(i, i + BATCH), { onConflict: 'salus_visita_id' });
            if (error) throw new Error(`Upsert guardia_dxi_estudios batch ${i}: ${error.message}`);
        }

        // Limpiar registros del rango cuyo usuario fue quitado de la whitelist
        const activeIds = new Set(rows.map(r => r.salus_visita_id));
        const { data: existingInRange } = await supabase
            .from('guardia_dxi_estudios')
            .select('salus_visita_id')
            .gte('fecha', desde)
            .lte('fecha', hasta);
        const toDelete = (existingInRange || [])
            .map(r => r.salus_visita_id)
            .filter(id => !activeIds.has(id));
        if (toDelete.length > 0) {
            for (let i = 0; i < toDelete.length; i += 200) {
                await supabase
                    .from('guardia_dxi_estudios')
                    .delete()
                    .in('salus_visita_id', toDelete.slice(i, i + 200));
            }
        }

        console.log(`[syncGuardiaDxiOperativa] OK: ${rows.length} estudios (${desde} -> ${hasta}, ${activeUsers.length} usuarios, ${toDelete.length} depurados).`);
        return { success: true, total: rows.length, depurados: toDelete.length, desde, hasta };
    } finally {
        if (!externalPool) await pool.close();
    }
}

/**
 * 3. Sincroniza Internado en Tiempo Real:
 *    - Todas las camas activas (`VLISE_HabitacionesCamas`)
 *    - Ocupación en vivo (`HP_AsignacionUbicaciones` + `TABLEAU_Admisiones`)
 *    - Facturas, Cobros y Depósitos Sin Imputar de los pacientes internados
 *    - Historial de camas últimos 14 días (`guardia_internado_cama_historial`)
 */
export async function syncInternadoRealTime(externalPool = null, { includeHistory = true } = {}) {
    const pool = externalPool || await new sql.ConnectionPool(SQL_CONFIG).connect();
    try {
        // A. Censo en vivo de todas las camas activas
        const bedsRes = await pool.request().query(`
            WITH UltimaAsignacion AS (
                SELECT
                    au.id AS id_asignacion,
                    au.idCama,
                    au.fechaInicio,
                    au.fechaFin,
                    au.idHospitalizacionNueva,
                    au.EsBloqueo,
                    au.IdReserva,
                    ROW_NUMBER() OVER (PARTITION BY au.idCama ORDER BY au.fechaInicio DESC, au.id DESC) AS rn
                FROM [SALUS].[dbo].[HP_AsignacionUbicaciones] au WITH (NOLOCK)
                WHERE au.fechaFin IS NULL
                  AND au.fechaInicio >= DATEADD(DAY, -120, GETDATE())
            )
            SELECT
                c.IdCama,
                c.IdHabitacion,
                LTRIM(RTRIM(ISNULL(c.NombrePlanta, 'SIN PLANTA'))) AS NombrePlanta,
                LTRIM(RTRIM(ISNULL(c.NombreHabitacion, ''))) AS NombreHabitacion,
                LTRIM(RTRIM(ISNULL(c.NombreCama, ''))) AS NombreCama,
                ua.id_asignacion,
                ua.fechaInicio AS FechaAsignacionCama,
                ua.EsBloqueo,
                ua.IdReserva,
                ta.idAdmision AS IdHospitalizacion,
                LTRIM(RTRIM(ISNULL(ta.[Número admisión], ''))) AS NumeroAdmision,
                hp.idPaciente AS IdPaciente,
                LTRIM(RTRIM(ISNULL(ta.Paciente, ''))) AS Paciente,
                LTRIM(RTRIM(ISNULL(ta.NIF, ''))) AS DNI,
                LTRIM(RTRIM(ISNULL(ta.NHC, ''))) AS NHC,
                ta.Edad,
                CAST(NULL AS VARCHAR(20)) AS Sexo,
                LTRIM(RTRIM(ISNULL(ta.telefono1, ''))) AS Telefono1,
                LTRIM(RTRIM(ISNULL(ta.telefono2, ''))) AS Telefono2,
                LTRIM(RTRIM(ISNULL(ta.Cliente, ''))) AS ObraSocial,
                LTRIM(RTRIM(ISNULL(ta.Coseguro, ''))) AS Coseguro,
                LTRIM(RTRIM(ISNULL(ta.Servicio, ''))) AS Servicio,
                LTRIM(RTRIM(ISNULL(ta.Especialidad, ''))) AS Especialidad,
                LTRIM(RTRIM(ISNULL(ta.Doctor, ''))) AS Doctor,
                LTRIM(RTRIM(ISNULL(ta.Proceso, ''))) AS Proceso,
                ta.[Fecha ingreso] AS FechaIngreso
            FROM [SALUS].[dbo].[VLISE_HabitacionesCamas] c WITH (NOLOCK)
            LEFT JOIN UltimaAsignacion ua ON ua.idCama = c.IdCama AND ua.rn = 1
            LEFT JOIN [SALUS].[dbo].[TABLEAU_Admisiones] ta WITH (NOLOCK)
                ON ta.idAdmision = ua.idHospitalizacionNueva
               AND ta.[Fecha alta] IS NULL
            LEFT JOIN [SALUS].[dbo].[HP_Hospitalizacion] hp WITH (NOLOCK)
                ON hp.id = ta.idAdmision
            WHERE c.HabitacionActiva = 1 AND c.CamaActiva = 1
            ORDER BY c.NombrePlanta, c.NombreHabitacion, c.NombreCama
        `);

        const beds = bedsRes.recordset || [];

        // Recolectar DNIs y NHCs de los pacientes actualmente internados para traer SOLO sus facturas y cobros
        const activeDnis = new Set();
        const activeNhcs = new Set();
        for (const b of beds) {
            if (b.IdHospitalizacion) {
                const d = cleanDni(b.DNI);
                const n = String(b.NHC || '').trim();
                if (d) activeDnis.add(d);
                if (n) activeNhcs.add(n);
            }
        }

        const t0 = Date.now();
        // B. Facturas de los pacientes internados (últimos 60 días, sin envolver columna en REPLACE para usar índices)
        const facturasByDni = new Map();
        if (activeDnis.size > 0) {
            const dniRawSet = new Set();
            for (const b of beds) {
                if (b.IdHospitalizacion && b.DNI) {
                    const raw = String(b.DNI).trim();
                    const clean = cleanDni(raw);
                    if (raw) dniRawSet.add(raw);
                    if (clean) dniRawSet.add(clean);
                }
            }
            const fReq = pool.request();
            const dniParams = Array.from(dniRawSet).map((d, i) => {
                fReq.input(`d${i}`, sql.VarChar(30), d);
                return `@d${i}`;
            });
            const fRes = await fReq.query(`
                SELECT
                    f.idfactura,
                    CONVERT(VARCHAR(10), f.Fecha, 120) AS Fecha,
                    LTRIM(RTRIM(ISNULL(f.[Numero factura], ''))) AS NumeroFactura,
                    LTRIM(RTRIM(ISNULL(f.[Cliente NIF], ''))) AS ClienteNIF,
                    LTRIM(RTRIM(ISNULL(f.Cliente, ''))) AS Cliente,
                    LTRIM(RTRIM(ISNULL(f.[Tipo cliente], ''))) AS TipoCliente,
                    f.[Total factura] AS TotalFactura,
                    f.[Importe cobrado] AS ImporteCobrado,
                    f.Deuda AS Deuda,
                    LTRIM(RTRIM(ISNULL(f.FormaPago, ''))) AS FormaPago,
                    LTRIM(RTRIM(ISNULL(f.[Usuario Creacion], ''))) AS UsuarioCreacion
                FROM [SALUS].[dbo].[TABLEAU_Facturas Con Detalle Cobros] f WITH (NOLOCK)
                WHERE f.Fecha >= DATEADD(DAY, -60, CAST(GETDATE() AS DATE))
                  AND f.[Cliente NIF] IN (${dniParams.join(', ')})
                ORDER BY f.Fecha DESC, f.idfactura DESC
            `);
            const mergedById = new Map();
            for (const f of (fRes.recordset || [])) {
                const dni = cleanDni(f.ClienteNIF);
                if (!dni || !f.idfactura) continue;
                const mapKey = `${dni}_${f.idfactura}`;
                const cleanNum = String(f.NumeroFactura || '').replace(/\s*TOTAL FACTURA\s*->\s*$/i, '').trim();
                const isSummary = /TOTAL FACTURA/i.test(String(f.NumeroFactura || ''));
                if (!mergedById.has(mapKey)) {
                    mergedById.set(mapKey, {
                        dni,
                        id_factura: Number(f.idfactura),
                        numero_factura: cleanNum,
                        fecha: f.Fecha,
                        cliente: f.Cliente,
                        tipo_cliente: f.TipoCliente,
                        total: 0,
                        cobrado: 0,
                        deuda: 0,
                        formas_pago: new Set(),
                        usuario: f.UsuarioCreacion || null,
                    });
                }
                const entry = mergedById.get(mapKey);
                if (cleanNum && !entry.numero_factura) entry.numero_factura = cleanNum;
                if (f.FormaPago) entry.formas_pago.add(f.FormaPago);
                if (f.UsuarioCreacion && !entry.usuario) entry.usuario = f.UsuarioCreacion;
                if (isSummary || f.TotalFactura !== null) {
                    if (f.TotalFactura !== null && f.TotalFactura !== undefined) entry.total = Number(f.TotalFactura) || 0;
                    if (f.ImporteCobrado !== null && f.ImporteCobrado !== undefined) entry.cobrado = Number(f.ImporteCobrado) || 0;
                    if (f.Deuda !== null && f.Deuda !== undefined) entry.deuda = Number(f.Deuda) || 0;
                } else if (entry.total === 0 && f.ImporteCobrado !== null && f.ImporteCobrado !== undefined) {
                    entry.cobrado = Math.max(entry.cobrado, Number(f.ImporteCobrado) || 0);
                }
            }

            const intFacturaIds = Array.from(mergedById.values()).map(e => e.id_factura);
            const intConceptosMap = await fetchFacturaConceptosMap(pool, intFacturaIds);

            for (const entry of mergedById.values()) {
                if (!facturasByDni.has(entry.dni)) facturasByDni.set(entry.dni, []);
                facturasByDni.get(entry.dni).push({
                    id_factura: entry.id_factura,
                    numero_factura: entry.numero_factura,
                    fecha: entry.fecha,
                    cliente: entry.cliente,
                    tipo_cliente: entry.tipo_cliente,
                    total: entry.total || entry.cobrado,
                    cobrado: entry.cobrado,
                    deuda: entry.deuda,
                    forma_pago: Array.from(entry.formas_pago).join(' / ') || null,
                    usuario: entry.usuario,
                    conceptos: intConceptosMap.get(entry.id_factura) || [],
                });
            }
        }
        const tFact = Date.now();

        // C. Cobros y Depósitos (directo desde VLISE_Cobros filtrado por idPaciente / NHC -> ultra rápido)
        const cobrosByNhc = new Map();
        const cobrosByPacId = new Map();
        const activePacIds = Array.from(new Set(beds.filter(b => b.IdHospitalizacion && b.IdPaciente).map(b => Number(b.IdPaciente))));
        if (activeNhcs.size > 0 || activePacIds.length > 0) {
            const cReq = pool.request();
            const whereParts = [];
            if (activePacIds.length > 0) {
                const pParams = activePacIds.map((pid, i) => {
                    cReq.input(`p${i}`, sql.Int, pid);
                    return `@p${i}`;
                });
                whereParts.push(`v.[idPaciente] IN (${pParams.join(', ')})`);
            }
            if (activeNhcs.size > 0) {
                const nhcParams = Array.from(activeNhcs).map((n, i) => {
                    cReq.input(`n${i}`, sql.VarChar(30), n);
                    return `@n${i}`;
                });
                whereParts.push(`v.[NHC Cliente] IN (${nhcParams.join(', ')})`);
            }

            const cRes = await cReq.query(`
                WITH CobrosPac AS (
                    SELECT
                        v.[idCobro],
                        CONVERT(VARCHAR(10), v.[fecha], 120) AS Fecha,
                        ISNULL(v.[ImporteCobro], 0) AS Importe,
                        v.[idPaciente],
                        LTRIM(RTRIM(ISNULL(v.[NHC Cliente], ''))) AS NHC,
                        LTRIM(RTRIM(ISNULL(v.[Forma Pago], ''))) AS FormaPago,
                        LTRIM(RTRIM(ISNULL(v.[Caja], ''))) AS Caja,
                        LTRIM(RTRIM(ISNULL(v.[Tipo Cobro], ''))) AS Clasificacion,
                        LTRIM(RTRIM(ISNULL(v.[Comentario], ''))) AS Comentario,
                        LTRIM(RTRIM(ISNULL(v.[Personal de Pago], ''))) AS UsuarioCobro,
                        v.[idTipoCobro],
                        v.[idcobroOrigenaCuenta]
                    FROM [SALUS].[dbo].[VLISE_Cobros] v WITH (NOLOCK)
                    WHERE v.[fecha] >= DATEADD(DAY, -90, CAST(GETDATE() AS DATE))
                      AND (${whereParts.join(' OR ')})
                )
                SELECT
                    c.*,
                    ISNULL((SELECT SUM(u.[ImporteCobro]) FROM [SALUS].[dbo].[VLISE_Cobros] u WITH (NOLOCK) WHERE u.[idTipoCobro] = 3 AND u.[idcobroOrigenaCuenta] = c.[idCobro]), 0) AS TotalUsado,
                    ISNULL((SELECT SUM(ABS(r.[ImporteCobro])) FROM [SALUS].[dbo].[VLISE_Cobros] r WITH (NOLOCK) WHERE r.[idTipoCobro] = 2 AND r.[ImporteCobro] < 0 AND r.[idcobroOrigenaCuenta] = c.[idCobro]), 0) AS TotalReintegrado
                FROM CobrosPac c
                WHERE c.[Importe] > 0
                ORDER BY c.[Fecha] DESC, c.[idCobro] DESC
            `);

            const seenCobro = new Set();
            for (const c of (cRes.recordset || [])) {
                const idC = String(c.idCobro);
                if (seenCobro.has(idC)) continue;
                seenCobro.add(idC);
                const importe = Number(c.Importe) || 0;
                if (importe <= 0) continue;
                const usado = Number(c.TotalUsado) || 0;
                const reint = Number(c.TotalReintegrado) || 0;
                const isDep = Number(c.idTipoCobro) === 2;
                const saldoDisp = isDep ? Math.max(0, importe - usado - reint) : 0;
                const item = {
                    id_cobro: idC,
                    fecha: c.Fecha,
                    importe,
                    forma_pago: c.FormaPago || null,
                    caja: c.Caja || null,
                    clasificacion: c.Clasificacion || (isDep ? 'DEPÓSITO' : 'COBRO'),
                    es_deposito: isDep,
                    es_deposito_sin_imputar: isDep && saldoDisp > 0,
                    saldo_disponible: saldoDisp,
                    comentario: c.Comentario || null,
                    usuario: c.UsuarioCobro || null,
                };
                const nhc = String(c.NHC || '').trim();
                const pid = c.idPaciente ? Number(c.idPaciente) : null;
                if (nhc) {
                    if (!cobrosByNhc.has(nhc)) cobrosByNhc.set(nhc, []);
                    cobrosByNhc.get(nhc).push(item);
                }
                if (pid) {
                    if (!cobrosByPacId.has(pid)) cobrosByPacId.set(pid, []);
                    cobrosByPacId.get(pid).push(item);
                }
            }
        }
        const tCob = Date.now();
        console.log(`[syncInternadoRealTime] Timings: facturas=${tFact - t0}ms, cobros=${tCob - tFact}ms`);

        const now = new Date().toISOString();
        const camaRows = beds.map((b, idx) => {
            const occupied = Boolean(b.IdHospitalizacion);
            const blocked = !occupied && Boolean(b.EsBloqueo);
            const reserved = !occupied && !blocked && Boolean(b.IdReserva);
            const estado = occupied ? 'OCUPADA' : blocked ? 'BLOQUEADA' : reserved ? 'RESERVADA' : 'LIBRE';

            const dni = cleanDni(b.DNI);
            const nhc = String(b.NHC || '').trim();
            const facturas = occupied && dni ? (facturasByDni.get(dni) || []) : [];
            // Combinar cobros por NHC y IdPaciente sin duplicar
            const cobroMap = new Map();
            if (occupied) {
                for (const c of (cobrosByNhc.get(nhc) || [])) cobroMap.set(c.id_cobro, c);
                if (b.IdPaciente) {
                    for (const c of (cobrosByPacId.get(Number(b.IdPaciente)) || [])) cobroMap.set(c.id_cobro, c);
                }
            }
            const cobros = Array.from(cobroMap.values());

            const totalFacturado = facturas.reduce((s, f) => s + f.total, 0);
            const totalCobradoFact = facturas.reduce((s, f) => s + f.cobrado, 0);
            const totalDeuda = facturas.reduce((s, f) => s + f.deuda, 0);
            const totalDepositosSinImputar = cobros.reduce((s, c) => s + (c.saldo_disponible || 0), 0);
            const totalCobrosDirectos = cobros.reduce((s, c) => s + c.importe, 0);

            return {
                id_cama: Number(b.IdCama),
                id_habitacion: b.IdHabitacion ? Number(b.IdHabitacion) : null,
                nombre_planta: b.NombrePlanta,
                nombre_habitacion: b.NombreHabitacion,
                nombre_cama: b.NombreCama,
                orden: idx + 1,
                estado,
                id_hospitalizacion: occupied ? Number(b.IdHospitalizacion) : null,
                numero_admision: occupied ? normalizeText(b.NumeroAdmision) : null,
                id_paciente: occupied && b.IdPaciente ? Number(b.IdPaciente) : null,
                paciente: occupied ? normalizeText(b.Paciente) : null,
                dni: occupied ? normalizeText(b.DNI) : null,
                nhc: occupied ? normalizeText(b.NHC) : null,
                edad: occupied && Number.isFinite(Number(b.Edad)) ? Number(b.Edad) : null,
                sexo: occupied ? normalizeText(b.Sexo) : null,
                telefono1: occupied ? normalizeText(b.Telefono1) : null,
                telefono2: occupied ? normalizeText(b.Telefono2) : null,
                obra_social: occupied ? normalizeText(b.ObraSocial) : null,
                coseguro: occupied ? normalizeText(b.Coseguro) : null,
                es_osp_sin_coseguro: occupied ? isOspSinCoseguro(b.ObraSocial, b.Coseguro) : false,
                servicio: occupied ? normalizeText(b.Servicio) : null,
                especialidad: occupied ? normalizeText(b.Especialidad) : null,
                doctor: occupied ? normalizeText(b.Doctor) : null,
                proceso: occupied ? normalizeText(b.Proceso) : null,
                fecha_ingreso: occupied && b.FechaIngreso ? new Date(b.FechaIngreso).toISOString() : null,
                fecha_asignacion_cama: b.FechaAsignacionCama ? new Date(b.FechaAsignacionCama).toISOString() : null,
                total_facturado: Number(totalFacturado.toFixed(2)),
                total_cobrado: Number(Math.max(totalCobradoFact, totalCobrosDirectos).toFixed(2)),
                total_deuda: Number(totalDeuda.toFixed(2)),
                total_depositos_sin_imputar: Number(totalDepositosSinImputar.toFixed(2)),
                cantidad_facturas: facturas.length,
                cantidad_cobros: cobros.length,
                facturas_json: facturas,
                cobros_json: cobros,
                updated_at: now,
            };
        });

        const { error: bedErr } = await supabase
            .from('guardia_internado_camas')
            .upsert(camaRows, { onConflict: 'id_cama' });
        if (bedErr) throw new Error(`Upsert guardia_internado_camas: ${bedErr.message}`);

        // D. Historial de camas últimos 14 días (para "clic en cama -> ver historial del día/período")
        let histCount = 0;
        if (includeHistory) {
            const hRes = await pool.request().query(`
                SELECT
                    au.id AS id_asignacion,
                    au.idCama,
                    LTRIM(RTRIM(ISNULL(c.NombrePlanta, 'SIN PLANTA'))) AS NombrePlanta,
                    LTRIM(RTRIM(ISNULL(c.NombreHabitacion, ''))) AS NombreHabitacion,
                    LTRIM(RTRIM(ISNULL(c.NombreCama, ''))) AS NombreCama,
                    au.idHospitalizacionNueva AS IdHospitalizacion,
                    LTRIM(RTRIM(ISNULL(ta.[Número admisión], ''))) AS NumeroAdmision,
                    LTRIM(RTRIM(ISNULL(ta.Paciente, ''))) AS Paciente,
                    LTRIM(RTRIM(ISNULL(ta.NIF, ''))) AS DNI,
                    LTRIM(RTRIM(ISNULL(ta.NHC, ''))) AS NHC,
                    LTRIM(RTRIM(ISNULL(ta.Cliente, ''))) AS ObraSocial,
                    LTRIM(RTRIM(ISNULL(ta.Servicio, ''))) AS Servicio,
                    au.fechaInicio,
                    au.fechaFin,
                    ISNULL(au.EsBloqueo, 0) AS EsBloqueo
                FROM [SALUS].[dbo].[HP_AsignacionUbicaciones] au WITH (NOLOCK)
                INNER JOIN [SALUS].[dbo].[VLISE_HabitacionesCamas] c WITH (NOLOCK)
                    ON c.IdCama = au.idCama AND c.HabitacionActiva = 1 AND c.CamaActiva = 1
                LEFT JOIN [SALUS].[dbo].[TABLEAU_Admisiones] ta WITH (NOLOCK)
                    ON ta.idAdmision = au.idHospitalizacionNueva
                WHERE au.fechaInicio >= DATEADD(DAY, -14, GETDATE())
                   OR au.fechaFin IS NULL
                   OR au.fechaFin >= DATEADD(DAY, -14, GETDATE())
                ORDER BY au.fechaInicio DESC
            `);
            const hRows = (hRes.recordset || []).map(h => ({
                id_asignacion: Number(h.id_asignacion),
                id_cama: Number(h.idCama),
                nombre_planta: h.NombrePlanta,
                nombre_habitacion: h.NombreHabitacion,
                nombre_cama: h.NombreCama,
                id_hospitalizacion: h.IdHospitalizacion ? Number(h.IdHospitalizacion) : null,
                numero_admision: normalizeText(h.NumeroAdmision),
                paciente: normalizeText(h.Paciente),
                dni: normalizeText(h.DNI),
                nhc: normalizeText(h.NHC),
                obra_social: normalizeText(h.ObraSocial),
                servicio: normalizeText(h.Servicio),
                fecha_inicio: new Date(h.fechaInicio).toISOString(),
                fecha_fin: h.fechaFin ? new Date(h.fechaFin).toISOString() : null,
                es_bloqueo: Boolean(h.EsBloqueo),
                updated_at: now,
            }));
            for (let i = 0; i < hRows.length; i += 500) {
                const { error: hErr } = await supabase
                    .from('guardia_internado_cama_historial')
                    .upsert(hRows.slice(i, i + 500), { onConflict: 'id_asignacion' });
                if (hErr) throw new Error(`Upsert historial camas batch ${i}: ${hErr.message}`);
            }
            histCount = hRows.length;
        }

        const ocupadas = camaRows.filter(c => c.estado === 'OCUPADA').length;
        console.log(`[syncInternadoRealTime] OK: ${camaRows.length} camas (${ocupadas} ocupadas) · ${histCount} movs historial.`);
        return { success: true, total_camas: camaRows.length, ocupadas, historial: histCount };
    } finally {
        if (!externalPool) await pool.close();
    }
}

/**
 * 4. Ficha completa de una admisión puntual (actual o histórica / dada de alta) en SALUS:
 *    - Datos completos de TABLEAU_Admisiones (incluye fecha de ingreso y fecha de alta)
 *    - Facturas en ventana [-2d ingreso, +30d alta/hoy] con conceptos (PR_FACTURAS_QRY)
 *    - Cobros y Depósitos en VLISE_Cobros
 */
export async function fetchAdmisionFichaFromSalus(externalPool = null, { numeroAdmision, dni } = {}) {
    const numAdm = String(numeroAdmision || '').trim();
    const cleanDniParam = cleanDni(dni);
    if (!numAdm && !cleanDniParam) {
        return { success: false, error: 'Falta número de admisión o DNI.' };
    }

    const pool = externalPool || await new sql.ConnectionPool(SQL_CONFIG).connect();
    try {
        const aReq = pool.request();
        let whereAdm = '';
        if (numAdm) {
            aReq.input('numAdm', sql.VarChar(40), numAdm);
            whereAdm = `LTRIM(RTRIM(ISNULL(ta.[Número admisión], ''))) = @numAdm`;
        } else {
            aReq.input('dniParam', sql.VarChar(30), cleanDniParam);
            whereAdm = `REPLACE(REPLACE(LTRIM(RTRIM(ISNULL(ta.NIF, ''))), '.', ''), '-', '') = @dniParam`;
        }

        const admRes = await aReq.query(`
            SELECT TOP 1
                ta.idAdmision AS IdHospitalizacion,
                LTRIM(RTRIM(ISNULL(ta.[Número admisión], ''))) AS NumeroAdmision,
                hp.idPaciente AS IdPaciente,
                LTRIM(RTRIM(ISNULL(ta.Paciente, ''))) AS Paciente,
                LTRIM(RTRIM(ISNULL(ta.NIF, ''))) AS DNI,
                LTRIM(RTRIM(ISNULL(ta.NHC, ''))) AS NHC,
                ta.Edad,
                LTRIM(RTRIM(ISNULL(ta.telefono1, ''))) AS Telefono1,
                LTRIM(RTRIM(ISNULL(ta.telefono2, ''))) AS Telefono2,
                LTRIM(RTRIM(ISNULL(ta.Cliente, ''))) AS ObraSocial,
                LTRIM(RTRIM(ISNULL(ta.Coseguro, ''))) AS Coseguro,
                LTRIM(RTRIM(ISNULL(ta.Servicio, ''))) AS Servicio,
                LTRIM(RTRIM(ISNULL(ta.Especialidad, ''))) AS Especialidad,
                LTRIM(RTRIM(ISNULL(ta.Doctor, ''))) AS Doctor,
                LTRIM(RTRIM(ISNULL(ta.Proceso, ''))) AS Proceso,
                ta.[Fecha ingreso] AS FechaIngreso,
                ta.[Fecha alta] AS FechaAlta
            FROM [SALUS].[dbo].[TABLEAU_Admisiones] ta WITH (NOLOCK)
            LEFT JOIN [SALUS].[dbo].[HP_Hospitalizacion] hp WITH (NOLOCK) ON hp.id = ta.idAdmision
            WHERE ${whereAdm}
            ORDER BY ta.[Fecha ingreso] DESC, ta.idAdmision DESC
        `);

        const adm = admRes.recordset?.[0] || null;
        const effDniRaw = adm?.DNI ? String(adm.DNI).trim() : (cleanDniParam || '');
        const effDniClean = cleanDni(effDniRaw);
        const effNhc = adm?.NHC ? String(adm.NHC).trim() : '';
        const effPacId = adm?.IdPaciente ? Number(adm.IdPaciente) : null;

        // Ventana de facturación: desde 7 días antes del ingreso hasta 45 días después del alta (o hoy)
        const baseIng = adm?.FechaIngreso ? new Date(adm.FechaIngreso) : new Date(Date.now() - 45 * 86400000);
        const baseAlta = adm?.FechaAlta ? new Date(adm.FechaAlta) : new Date();
        const winDesde = new Date(baseIng.getTime() - 7 * 86400000).toISOString().slice(0, 10);
        const winHasta = new Date(baseAlta.getTime() + 45 * 86400000).toISOString().slice(0, 10);

        // Facturas
        const facturas = [];
        if (effDniClean) {
            const dniVariants = Array.from(new Set([effDniRaw, effDniClean].filter(Boolean)));
            const fReq = pool.request()
                .input('wDesde', sql.VarChar(10), winDesde)
                .input('wHasta', sql.VarChar(10), winHasta);
            const dParams = dniVariants.map((d, i) => {
                fReq.input(`d${i}`, sql.VarChar(30), d);
                return `@d${i}`;
            });
            const fRes = await fReq.query(`
                SELECT
                    f.idfactura,
                    CONVERT(VARCHAR(10), f.Fecha, 120) AS Fecha,
                    LTRIM(RTRIM(ISNULL(f.[Numero factura], ''))) AS NumeroFactura,
                    LTRIM(RTRIM(ISNULL(f.[Cliente NIF], ''))) AS ClienteNIF,
                    LTRIM(RTRIM(ISNULL(f.Cliente, ''))) AS Cliente,
                    LTRIM(RTRIM(ISNULL(f.[Tipo cliente], ''))) AS TipoCliente,
                    f.[Total factura] AS TotalFactura,
                    f.[Importe cobrado] AS ImporteCobrado,
                    f.Deuda AS Deuda,
                    LTRIM(RTRIM(ISNULL(f.FormaPago, ''))) AS FormaPago,
                    LTRIM(RTRIM(ISNULL(f.[Usuario Creacion], ''))) AS UsuarioCreacion
                FROM [SALUS].[dbo].[TABLEAU_Facturas Con Detalle Cobros] f WITH (NOLOCK)
                WHERE f.Fecha >= CAST(@wDesde AS DATE)
                  AND f.Fecha <= CAST(@wHasta AS DATE)
                  AND f.[Cliente NIF] IN (${dParams.join(', ')})
                ORDER BY f.Fecha DESC, f.idfactura DESC
            `);
            const merged = new Map();
            for (const f of (fRes.recordset || [])) {
                if (!f.idfactura) continue;
                const cleanNum = String(f.NumeroFactura || '').replace(/\s*TOTAL FACTURA\s*->\s*$/i, '').trim();
                const isSummary = /TOTAL FACTURA/i.test(String(f.NumeroFactura || ''));
                if (!merged.has(f.idfactura)) {
                    merged.set(f.idfactura, {
                        id_factura: Number(f.idfactura),
                        numero_factura: cleanNum,
                        fecha: f.Fecha,
                        cliente: f.Cliente,
                        tipo_cliente: f.TipoCliente,
                        total: 0,
                        cobrado: 0,
                        deuda: 0,
                        formas_pago: new Set(),
                        usuario: f.UsuarioCreacion || null,
                    });
                }
                const entry = merged.get(f.idfactura);
                if (cleanNum && !entry.numero_factura) entry.numero_factura = cleanNum;
                if (f.FormaPago) entry.formas_pago.add(f.FormaPago);
                if (f.UsuarioCreacion && !entry.usuario) entry.usuario = f.UsuarioCreacion;
                if (isSummary || f.TotalFactura !== null) {
                    if (f.TotalFactura !== null && f.TotalFactura !== undefined) entry.total = Number(f.TotalFactura) || 0;
                    if (f.ImporteCobrado !== null && f.ImporteCobrado !== undefined) entry.cobrado = Number(f.ImporteCobrado) || 0;
                    if (f.Deuda !== null && f.Deuda !== undefined) entry.deuda = Number(f.Deuda) || 0;
                } else if (entry.total === 0 && f.ImporteCobrado !== null && f.ImporteCobrado !== undefined) {
                    entry.cobrado = Math.max(entry.cobrado, Number(f.ImporteCobrado) || 0);
                }
            }
            const cMap = await fetchFacturaConceptosMap(pool, Array.from(merged.keys()));
            for (const entry of merged.values()) {
                facturas.push({
                    id_factura: entry.id_factura,
                    numero_factura: entry.numero_factura,
                    fecha: entry.fecha,
                    cliente: entry.cliente,
                    tipo_cliente: entry.tipo_cliente,
                    total: entry.total || entry.cobrado,
                    cobrado: entry.cobrado,
                    deuda: entry.deuda,
                    forma_pago: Array.from(entry.formas_pago).join(' / ') || null,
                    usuario: entry.usuario,
                    conceptos: cMap.get(entry.id_factura) || [],
                });
            }
        }

        // Cobros y Depósitos
        const cobros = [];
        if (effPacId || effNhc) {
            const cReq = pool.request()
                .input('wDesde', sql.VarChar(10), winDesde)
                .input('wHasta', sql.VarChar(10), winHasta);
            const wParts = [];
            if (effPacId) {
                cReq.input('pid', sql.Int, effPacId);
                wParts.push('v.idPaciente = @pid');
            }
            if (effNhc) {
                cReq.input('nhc', sql.VarChar(30), effNhc);
                wParts.push('v.[NHC Cliente] = @nhc');
            }
            const cRes = await cReq.query(`
                WITH CobrosPac AS (
                    SELECT
                        v.idCobro,
                        CONVERT(VARCHAR(10), v.fecha, 120) AS Fecha,
                        ISNULL(v.ImporteCobro, 0) AS Importe,
                        LTRIM(RTRIM(ISNULL(v.[Forma Pago], ''))) AS FormaPago,
                        LTRIM(RTRIM(ISNULL(v.[Caja], ''))) AS Caja,
                        LTRIM(RTRIM(ISNULL(v.[Tipo Cobro], ''))) AS Clasificacion,
                        LTRIM(RTRIM(ISNULL(v.[Comentario], ''))) AS Comentario,
                        LTRIM(RTRIM(ISNULL(v.[Personal de Pago], ''))) AS UsuarioCobro,
                        v.idTipoCobro
                    FROM [SALUS].[dbo].[VLISE_Cobros] v WITH (NOLOCK)
                    WHERE v.fecha >= CAST(@wDesde AS DATE)
                      AND v.fecha <= CAST(@wHasta AS DATE)
                      AND (${wParts.join(' OR ')})
                )
                SELECT
                    c.*,
                    ISNULL((SELECT SUM(u.ImporteCobro) FROM [SALUS].[dbo].[VLISE_Cobros] u WITH (NOLOCK) WHERE u.idTipoCobro = 3 AND u.idcobroOrigenaCuenta = c.idCobro), 0) AS TotalUsado,
                    ISNULL((SELECT SUM(ABS(r.ImporteCobro)) FROM [SALUS].[dbo].[VLISE_Cobros] r WITH (NOLOCK) WHERE r.idTipoCobro = 2 AND r.ImporteCobro < 0 AND r.idcobroOrigenaCuenta = c.idCobro), 0) AS TotalReintegrado
                FROM CobrosPac c
                WHERE c.Importe > 0
                ORDER BY c.Fecha DESC, c.idCobro DESC
            `);
            for (const c of (cRes.recordset || [])) {
                const importe = Number(c.Importe) || 0;
                const usado = Number(c.TotalUsado) || 0;
                const reint = Number(c.TotalReintegrado) || 0;
                const isDep = Number(c.idTipoCobro) === 2;
                const saldoDisp = isDep ? Math.max(0, importe - usado - reint) : 0;
                cobros.push({
                    id_cobro: Number(c.idCobro),
                    fecha: c.Fecha,
                    importe,
                    forma_pago: c.FormaPago || null,
                    caja: c.Caja || null,
                    clasificacion: c.Clasificacion || 'Normal',
                    comentario: normalizeText(c.Comentario),
                    usuario: c.UsuarioCobro || null,
                    es_deposito_sin_imputar: isDep && saldoDisp > 0,
                    saldo_disponible: saldoDisp,
                });
            }
        }

        const totalFacturado = facturas.reduce((s, f) => s + (Number(f.total) || 0), 0);
        const totalCobrado = facturas.reduce((s, f) => s + (Number(f.cobrado) || 0), 0);
        const totalDeuda = facturas.reduce((s, f) => s + (Number(f.deuda) || 0), 0);
        const totalDepositos = cobros.reduce((s, c) => s + (c.es_deposito_sin_imputar ? (Number(c.saldo_disponible) || 0) : 0), 0);

        return {
            success: true,
            ficha: {
                id_hospitalizacion: adm?.IdHospitalizacion ? Number(adm.IdHospitalizacion) : null,
                numero_admision: normalizeText(adm?.NumeroAdmision) || numAdm || null,
                id_paciente: effPacId,
                paciente: normalizeText(adm?.Paciente),
                dni: effDniClean || null,
                nhc: effNhc || null,
                edad: adm?.Edad ?? null,
                telefono1: normalizeText(adm?.Telefono1),
                telefono2: normalizeText(adm?.Telefono2),
                obra_social: normalizeText(adm?.ObraSocial),
                coseguro: normalizeText(adm?.Coseguro),
                es_osp_sin_coseguro: isOspSinCoseguro(adm?.ObraSocial, adm?.Coseguro),
                servicio: normalizeText(adm?.Servicio),
                especialidad: normalizeText(adm?.Especialidad),
                doctor: normalizeText(adm?.Doctor),
                proceso: normalizeText(adm?.Proceso),
                fecha_ingreso: adm?.FechaIngreso ? new Date(adm.FechaIngreso).toISOString() : null,
                fecha_alta: adm?.FechaAlta ? new Date(adm.FechaAlta).toISOString() : null,
                total_facturado: totalFacturado,
                total_cobrado: totalCobrado,
                total_deuda: totalDeuda,
                cantidad_facturas: facturas.length,
                total_depositos_sin_imputar: totalDepositos,
                facturas_json: facturas,
                cobros_json: cobros,
            },
        };
    } finally {
        if (!externalPool) await pool.close();
    }
}

export async function syncGuardiaOperativaAll({ fechaDesde, fechaHasta, includeCatalog = false } = {}) {
    const pool = await new sql.ConnectionPool(SQL_CONFIG).connect();
    try {
        const res = {};
        if (includeCatalog) {
            res.catalogo = await syncSalusPersonalCatalog(pool);
        }
        res.dxi = await syncGuardiaDxiOperativa(pool, { fechaDesde, fechaHasta });
        res.internado = await syncInternadoRealTime(pool, { includeHistory: true });
        return { success: true, ...res };
    } finally {
        await pool.close();
    }
}

// CLI directo: node sync_guardia_operativa.mjs [--mode=all|internado|dxi|catalogo] [--desde=YYYY-MM-DD] [--hasta=YYYY-MM-DD] [--include-catalog] [--full] [--json-out]
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
    const getArg = (prefix) => {
        const hit = process.argv.find(a => a.startsWith(`${prefix}=`));
        return hit ? hit.slice(prefix.length + 1) : null;
    };
    const isFull = process.argv.includes('--full');
    const jsonOut = process.argv.includes('--json-out');
    const includeCatalog = isFull || process.argv.includes('--include-catalog');
    const mode = getArg('--mode') || 'all';
    const desde = getArg('--desde') || (isFull ? '2026-09-01' : getArgDateISO(-14));
    const hasta = getArg('--hasta') || getArgDateISO(0);

    (async () => {
        let res;
        if (mode === 'internado') {
            res = await syncInternadoRealTime(null, { includeHistory: true });
        } else if (mode === 'dxi') {
            res = await syncGuardiaDxiOperativa(null, { fechaDesde: desde, fechaHasta: hasta });
        } else if (mode === 'catalogo') {
            res = await syncSalusPersonalCatalog(null);
        } else if (mode === 'admision_ficha') {
            res = await fetchAdmisionFichaFromSalus(null, { numeroAdmision: desde, dni: hasta });
        } else {
            res = await syncGuardiaOperativaAll({ fechaDesde: desde, fechaHasta: hasta, includeCatalog });
        }
        if (jsonOut) {
            console.log(`@@GUARDIA_OP_JSON@@${JSON.stringify(res)}`);
        } else {
            console.log(JSON.stringify(res, null, 2));
        }
        process.exit(0);
    })().catch(err => {
        console.error('[syncGuardiaOperativa] ERROR:', err);
        process.exit(1);
    });
}
