/**
 * sync_guardia_dxi.mjs
 * Sincroniza desde SQL Server SALUS (VLISE_Visitas · SAN LUIS SUR) las 3 agendas
 * de Guardia de Diagnóstico por Imágenes:
 *   - TOMOGRAFIA
 *   - RADIOLOGIA
 *   - GUARDIAS ECOGRAFIAS
 * hacia Supabase (`public.gob_dxi_guardia_estudios`).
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

function extractStudyCode(comentarios, tipoVisita) {
    const txt = `${comentarios || ''} ${tipoVisita || ''}`;
    // Busca códigos de 6 dígitos (ej. 340301, 180104) o con puntos (34.03.01)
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

export async function syncGuardiaDxI({ fechaDesde, fechaHasta } = {}) {
    const now = new Date();
    const defaultDesde = new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString().slice(0, 10);
    const desde = fechaDesde || defaultDesde;
    const hasta = fechaHasta || now.toISOString().slice(0, 10);

    console.log(`[syncGuardiaDxI] Consultando SALUS (${desde} -> ${hasta})...`);
    const pool = await sql.connect(SQL_CONFIG);

    try {
        const result = await pool.request()
            .input('desde', sql.VarChar(10), desde)
            .input('hasta', sql.VarChar(10), hasta)
            .query(`
                SELECT
                    v.idVisita,
                    CONVERT(VARCHAR(10), v.[Fecha Visita], 120) AS Fecha,
                    LEFT(ISNULL(v.[Hora Inicio Visita Formato Texto], ''), 5) AS Hora,
                    CONVERT(VARCHAR(7), v.[Fecha Visita], 120) AS Periodo,
                    LTRIM(RTRIM(ISNULL(v.Agenda, ''))) AS AgendaSalus,
                    ISNULL(v.VIS_Centro, ISNULL(v.Centro, 'SAN LUIS SUR')) AS Centro,
                    LTRIM(RTRIM(ISNULL(v.Paciente, 'SIN NOMBRE'))) AS Paciente,
                    LTRIM(RTRIM(ISNULL(v.NIF, ''))) AS DNI,
                    LTRIM(RTRIM(ISNULL(v.NHC, ''))) AS NHC,
                    LTRIM(RTRIM(ISNULL(v.Sexo, ''))) AS Sexo,
                    v.Edad,
                    LTRIM(RTRIM(ISNULL(v.Cliente, 'PARTICULAR'))) AS ObraSocial,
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
                    LTRIM(RTRIM(ISNULL(NULLIF(v.[Persona referidora], ''), ISNULL(v.[Doctor por Defecto], '')))) AS Solicitante
                FROM [SALUS].[dbo].[VLISE_Visitas] v WITH (NOLOCK)
                WHERE v.[Fecha Visita] >= CAST(@desde AS DATETIME)
                  AND v.[Fecha Visita] < DATEADD(day, 1, CAST(@hasta AS DATETIME))
                  AND UPPER(LTRIM(RTRIM(ISNULL(v.Agenda, '')))) IN ('TOMOGRAFIA', 'RADIOLOGIA', 'GUARDIAS ECOGRAFIAS')
                  AND UPPER(ISNULL(v.VIS_Centro, ISNULL(v.Centro, ''))) LIKE '%SAN LUIS SUR%'
                ORDER BY v.[Fecha Visita] DESC, v.idVisita DESC
            `);

        const dedupMap = new Map();
        for (const r of (result.recordset || [])) {
            const id = Number(r.idVisita);
            if (!id) continue;
            dedupMap.set(id, {
                salus_visita_id: id,
                fecha: r.Fecha,
                hora: r.Hora || null,
                periodo: r.Periodo,
                modalidad: classifyModalidad(r.AgendaSalus),
                agenda_salus: r.AgendaSalus,
                centro: r.Centro,
                paciente: r.Paciente,
                dni: r.DNI || null,
                nhc: r.NHC || null,
                sexo: r.Sexo || null,
                edad: Number.isFinite(Number(r.Edad)) ? Number(r.Edad) : null,
                obra_social: r.ObraSocial,
                tipo_financiador: r.TipoFinanciador,
                codigo_estudio: extractStudyCode(r.Comentarios, r.Estudio),
                estudio: r.Estudio,
                comentarios: r.Comentarios ? r.Comentarios.trim() : null,
                asistencia: r.Asistencia || 'Sin Registrar',
                responsable: r.Responsable || null,
                solicitante: r.Solicitante || null,
                updated_at: new Date().toISOString(),
            });
        }
        const rows = Array.from(dedupMap.values());

        console.log(`[syncGuardiaDxI] ${rows.length} registros obtenidos de SALUS. Subiendo a Supabase...`);

        const BATCH = 500;
        let upserted = 0;
        for (let i = 0; i < rows.length; i += BATCH) {
            const chunk = rows.slice(i, i + BATCH);
            const { error } = await supabase
                .from('gob_dxi_guardia_estudios')
                .upsert(chunk, { onConflict: 'salus_visita_id' });
            if (error) throw new Error(`Upsert batch ${i}: ${error.message}`);
            upserted += chunk.length;
        }

        console.log(`[syncGuardiaDxI] OK: ${upserted} registros sincronizados.`);
        return { success: true, total: upserted, desde, hasta };
    } finally {
        await pool.close();
    }
}

// Ejecución directa por CLI: node sync_guardia_dxi.mjs [desde] [hasta]
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
    const desde = process.argv[2] || '2026-07-01';
    const hasta = process.argv[3] || new Date().toISOString().slice(0, 10);
    syncGuardiaDxI({ fechaDesde: desde, fechaHasta: hasta })
        .then(res => { console.log(JSON.stringify(res)); process.exit(0); })
        .catch(err => { console.error('[syncGuardiaDxI] ERROR:', err.message); process.exit(1); });
}
