/**
 * sync_gob_indicadores_mensuales.mjs
 * Motor de cálculo y caché mensual de indicadores (SALUS + Supabase) para los
 * Informes Ejecutivos (RDIR 04) de Gobernanza de Datos.
 * Pobla `gob_indicadores_salus_mensual` por (sector_id, periodo, codigo_indicador).
 */

import fs from 'fs';
import path from 'path';
import sql from 'mssql';
import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { extractAsistencialOla1 } from './salus_kpi_extractors/extract_asistencial.mjs';
import { extractCalidadPadronOla1 } from './salus_kpi_extractors/extract_calidad_padron.mjs';
import { extractFinancieroOla2 } from './salus_kpi_extractors/extract_financiero.mjs';

const SALUS_SQL_CONFIG = {
  server: process.env.SALUS_DB_HOST || '128.223.16.29',
  port: parseInt(process.env.SALUS_DB_PORT || '2450', 10),
  user: process.env.SALUS_DB_USER || 'SalusConsulta',
  password: process.env.SALUS_DB_PASSWORD || 'ConsultaSALUS1234',
  database: process.env.SALUS_DB_NAME || 'SALUS',
  options: {
    encrypt: false,
    trustServerCertificate: true,
    enableArithAbort: true,
    requestTimeout: 180000,
    connectionTimeout: 25000,
    tdsVersion: '7_4',
  },
  pool: { max: 4, min: 0, idleTimeoutMillis: 30000 },
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const envLocal = path.resolve(__dirname, '.env');
const envRoot = path.resolve(ROOT_DIR, '.env');
dotenv.config({ path: fs.existsSync(envLocal) ? envLocal : envRoot });
dotenv.config({ path: envRoot, override: false });

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://hakysnqiryimxbwdslwe.supabase.co';
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const supabase = createClient(supabaseUrl, supabaseKey);

function getPeriodosRecientes(monthsBack = 6) {
  const out = [];
  const now = new Date();
  for (let i = monthsBack - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

function monthRange(periodo) {
  const [y, m] = periodo.split('-').map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  return {
    start: `${periodo}-01`,
    end: `${periodo}-${String(lastDay).padStart(2, '0')}`,
    startIso: `${periodo}-01T00:00:00.000Z`,
    endIso: `${periodo}-${String(lastDay).padStart(2, '0')}T23:59:59.999Z`,
    days: lastDay,
  };
}

export async function syncGobIndicadoresMensuales(targetPeriodos = null) {
  const periodos = targetPeriodos || getPeriodosRecientes(6);
  const rowsToUpsert = [];
  const nowIso = new Date().toISOString();

  const pushMetric = (sector_id, periodo, codigo_indicador, nombre_indicador, valor_numerico, unidad = 'Cantidad', fuente = 'SALUS', detalle_json = {}) => {
    if (valor_numerico === null || valor_numerico === undefined || Number.isNaN(Number(valor_numerico))) return;
    rowsToUpsert.push({
      sector_id,
      periodo,
      codigo_indicador,
      nombre_indicador,
      valor_numerico: Math.round(Number(valor_numerico) * 10000) / 10000,
      unidad,
      fuente,
      detalle_json,
      updated_at: nowIso,
    });
  };

  console.log(`[GOB-KPI] Sincronizando indicadores mensuales para períodos: ${periodos.join(', ')}`);

  // ── 1. DXI (app_config -> dxi_analytics_cache) ────────────────────────────
  try {
    const { data: cfg } = await supabase
      .from('app_config')
      .select('value')
      .eq('key', 'dxi_analytics_cache')
      .maybeSingle();
    const parsed = typeof cfg?.value === 'string' ? JSON.parse(cfg.value) : cfg?.value;
    const agendas = Array.isArray(parsed?.agendas) ? parsed.agendas : [];
    const EFECTIVOS = new Set(['Presente', 'Internado', 'Urgencia', 'Sobreturno']);
    const MODS = [
      ['ECOGRAFIA', 'Ecografías'],
      ['TOMOGRAFIA', 'Tomografías'],
      ['MAMOGRAFIA', 'Mamografías'],
      ['RADIOLOGIA', 'Radiografías'],
      ['DENSITOMETRIA', 'Densitometrías'],
      ['ECOCARDIO', 'Ecocardiogramas'],
    ];
    for (const p of periodos) {
      for (const [mod, label] of MODS) {
        const sum = agendas
          .filter(r => r.PeriodoMes === p && r.Modalidad === mod && (!r.EstadoAsistencia || EFECTIVOS.has(r.EstadoAsistencia)))
          .reduce((acc, r) => acc + (Number(r.Cantidad) || 0), 0);
        if (sum > 0) pushMetric('DXI', p, mod, label, sum, 'Cantidad', 'SALUS');
      }
    }
  } catch (e) {
    console.warn('[GOB-KPI] DXI skip:', e.message);
  }

  // ── 2. CHEQUEO & REC_AMB (gob_chequeo_mensual) ────────────────────────────
  try {
    const { data: chq } = await supabase
      .from('gob_chequeo_mensual')
      .select('*')
      .eq('sede', 'TODAS')
      .in('periodo', periodos);
    for (const r of chq || []) {
      if (r.chq_presentes != null) {
        pushMetric('CHEQUEO', r.periodo, 'CHQ_PRESENTES', 'Chequeos Preventivos Realizados', r.chq_presentes, 'Pacientes', 'SALUS');
        pushMetric('REC_AMB', r.periodo, 'CHQ_PRESENTES', 'Chequeos Médicos Realizados', r.chq_presentes, 'Cantidad', 'SALUS');
      }
      if (r.inf_presentes != null) pushMetric('CHEQUEO', r.periodo, 'CHQ_INFORMES', 'Consultas de Devolución de Informe', r.inf_presentes, 'Pacientes', 'SALUS');
      if (r.tasa_asistencia_pct != null) pushMetric('CHEQUEO', r.periodo, 'CHQ_ASISTENCIA', 'Tasa de Asistencia Efectiva (%)', r.tasa_asistencia_pct, '%', 'SALUS');
    }
  } catch (e) {
    console.warn('[GOB-KPI] CHEQUEO skip:', e.message);
  }

  // ── 3. QUIROFANO & ADM (surgeries) ────────────────────────────────────────
  try {
    const minStart = monthRange(periodos[0]).start;
    const maxEnd = monthRange(periodos[periodos.length - 1]).end;
    const { data: surgs } = await supabase
      .from('surgeries')
      .select('fecha_cirugia, status, created_at')
      .gte('fecha_cirugia', minStart)
      .lte('fecha_cirugia', maxEnd)
      .limit(10000);

    for (const p of periodos) {
      const list = (surgs || []).filter(s => String(s.fecha_cirugia || '').startsWith(p));
      if (list.length === 0) continue;
      const total = list.length;
      const susp = list.filter(s => /suspend/i.test(String(s.status || ''))).length;
      const realizadas = total - susp;
      const tasaSusp = total > 0 ? Math.round((susp / total) * 10000) / 100 : 0;
      const confirmadas = list.filter(s => /confirm|autoriz/i.test(String(s.status || ''))).length;
      const pctGestion = total > 0 ? Math.round((confirmadas / total) * 10000) / 100 : 0;

      pushMetric('QUIROFANO', p, 'QX_CIRUGIAS', 'Cirugías Realizadas', realizadas, 'Cantidad', 'SALUS', { programadas: total, suspendidas: susp });
      pushMetric('QUIROFANO', p, 'QX_SUSPENSIONES_PCT', 'Tasa de suspensiones por causa', tasaSusp, '%', 'SUPABASE', { suspendidas: susp, total });
      pushMetric('ADM', p, 'ADM_SUSPENSIONES_PCT', 'Cirugías suspendidas / programadas', tasaSusp, '%', 'SUPABASE', { suspendidas: susp, total });
      pushMetric('ADM', p, 'ADM_TURNOS_QX_PCT', 'Turnos quirúrgicos gestionados / autorizados', pctGestion, '%', 'SUPABASE', { confirmadas, total });
    }
  } catch (e) {
    console.warn('[GOB-KPI] SURGERIES skip:', e.message);
  }

  // ── 4. ALTAS ADMINISTRATIVAS -> REC_INT, ADM, FACT_INT ───────────────────
  try {
    const minStart = monthRange(periodos[0]).start;
    const maxEnd = monthRange(periodos[periodos.length - 1]).end;
    const { data: altas } = await supabase
      .from('altas_administrativas')
      .select('fecha_ingreso, fecha_alta, estado, estado_entrega_ficha, facturado, estado_facturacion')
      .gte('fecha_ingreso', minStart)
      .lte('fecha_ingreso', maxEnd)
      .limit(15000);

    for (const p of periodos) {
      const list = (altas || []).filter(a => String(a.fecha_ingreso || '').startsWith(p));
      if (list.length === 0) continue;
      const total = list.length;
      const devueltas = list.filter(a => /devuelt/i.test(String(a.estado_entrega_ficha || a.estado || ''))).length;
      const pctDev = total > 0 ? Math.round((devueltas / total) * 10000) / 100 : 0;
      const facturadas = list.filter(a => a.facturado === true || /facturad/i.test(String(a.estado_facturacion || a.estado || ''))).length;
      const pendientesFact = list.filter(a => a.fecha_alta && !(a.facturado === true || /facturad/i.test(String(a.estado_facturacion || a.estado || '')))).length;
      const pctFact = total > 0 ? Math.round((facturadas / total) * 10000) / 100 : 0;

      pushMetric('REC_INT', p, 'REC_INT_ADMISIONES', 'Admisiones realizadas', total, 'Cantidad', 'SALUS');
      pushMetric('ADM', p, 'ADM_FICHAS_DEVUELTAS_PCT', 'Fichas / ingresos devueltos por documentación incompleta', pctDev, '%', 'SUPABASE', { devueltas, total });
      pushMetric('FACT_INT', p, 'FACT_INT_FICHAS_DEV_PCT', 'Fichas devueltas por documentación incompleta', pctDev, '%', 'SUPABASE', { devueltas, total });
      pushMetric('FACT_INT', p, 'FACT_INT_PENDIENTES', 'Internaciones pendientes de facturar', pendientesFact, 'Cantidad', 'SUPABASE', { facturadas, total });
      pushMetric('FACT_INT', p, 'FACT_INT_FACTURACION_PCT', 'Facturación del mes sobre admisiones del mes', pctFact, '%', 'SUPABASE', { facturadas, total });
    }
  } catch (e) {
    console.warn('[GOB-KPI] ALTAS skip:', e.message);
  }

  // ── 5. DEUDAS -> ADM ──────────────────────────────────────────────────────
  try {
    const { data: deudas } = await supabase
      .from('deudas')
      .select('fecha_emision, created_at, estado, monto_total, monto_pagado')
      .limit(10000);
    for (const p of periodos) {
      const list = (deudas || []).filter(d => String(d.fecha_emision || d.created_at || '').startsWith(p));
      if (list.length === 0) continue;
      const totalMonto = list.reduce((a, d) => a + (Number(d.monto_total) || 0), 0);
      const pagadoMonto = list.reduce((a, d) => a + (Number(d.monto_pagado) || (String(d.estado || '').toLowerCase().includes('pag') ? Number(d.monto_total) || 0 : 0)), 0);
      const pctRecup = totalMonto > 0 ? Math.round((pagadoMonto / totalMonto) * 10000) / 100 : 0;
      pushMetric('ADM', p, 'ADM_DEUDA_RECUPERADA_PCT', 'Deuda prejudicial recuperada sobre total gestionada', pctRecup, '%', 'SUPABASE', { pagadoMonto, totalMonto });
    }
  } catch (e) {
    console.warn('[GOB-KPI] DEUDAS skip:', e.message);
  }

  // ── 6. CONTACT CENTER -> CONTACT ──────────────────────────────────────────
  try {
    for (const p of periodos) {
      const { startIso, endIso } = monthRange(p);
      const { count: totalConvs } = await supabase
        .from('contact_center_conversations')
        .select('phone', { count: 'exact', head: true })
        .gte('last_message_at', startIso)
        .lte('last_message_at', endIso);
      const { count: closedConvs } = await supabase
        .from('contact_center_conversations')
        .select('phone', { count: 'exact', head: true })
        .eq('status', 'finalizado')
        .gte('last_message_at', startIso)
        .lte('last_message_at', endIso);
      const { count: turnosCount } = await supabase
        .from('turnos_online')
        .select('id', { count: 'exact', head: true })
        .gte('created_at', startIso)
        .lte('created_at', endIso);

      if ((totalConvs || 0) > 0) {
        pushMetric('CONTACT', p, 'CC_CONTACTOS', 'Contactos recibidos por canal', totalConvs, 'Cantidad', 'SUPABASE');
        const tasaRes = totalConvs > 0 ? Math.round(((closedConvs || 0) / totalConvs) * 10000) / 100 : 0;
        pushMetric('CONTACT', p, 'CC_RESUELTOS', 'Casos resueltos / finalizados', closedConvs || 0, 'Cantidad', 'SUPABASE', { tasaRes });
      }
      if ((turnosCount || 0) > 0) {
        pushMetric('CONTACT', p, 'CC_TURNOS', 'Cantidad de Turnos', turnosCount, 'Cantidad', 'SUPABASE');
      }
    }
  } catch (e) {
    console.warn('[GOB-KPI] CONTACT skip:', e.message);
  }

  // ── 7. OCUPACIÓN / UCI / INTERNACIÓN (calidad_ocupacion_diaria) ──────────
  try {
    const minStart = monthRange(periodos[0]).start;
    const maxEnd = monthRange(periodos[periodos.length - 1]).end;
    const { data: occ } = await supabase
      .from('calidad_ocupacion_diaria')
      .select('fecha_ocupacion, servicio, id_paciente, fecha_alta')
      .gte('fecha_ocupacion', minStart)
      .lte('fecha_ocupacion', maxEnd)
      .limit(20000);

    for (const p of periodos) {
      const { days } = monthRange(p);
      const list = (occ || []).filter(r => String(r.fecha_ocupacion || '').startsWith(p));
      if (list.length === 0) continue;

      const uciList = list.filter(r => /uci|terapia/i.test(String(r.servicio || '')));
      const neoList = list.filter(r => /neo/i.test(String(r.servicio || '')));
      const pedList = list.filter(r => /pediatr|utip/i.test(String(r.servicio || '')));
      const pisoList = list.filter(r => !/uci|terapia|neo|pediatr|utip/i.test(String(r.servicio || '')));

      if (uciList.length > 0) {
        pushMetric('UCI', p, 'UCI_DIAS_PAC', 'Días-Paciente Ocupados UCI', uciList.length, 'Días-Cama', 'SALUS');
        const occPct = Math.round((uciList.length / (16 * days)) * 10000) / 100;
        pushMetric('UCI', p, 'UCI_OCUPACION_PCT', 'Ocupación UCI', occPct, '%', 'SALUS');
      }
      if (neoList.length > 0) {
        pushMetric('NEO', p, 'NEO_DIAS_INT', 'Días de internación neonatal', neoList.length, 'Días-Cama', 'SALUS');
      }
      if (pedList.length > 0) {
        pushMetric('UTIP', p, 'UTIP_DIAS_INT', 'Días de internación Pediatría / UTIP', pedList.length, 'Días-Cama', 'SALUS');
      }
      if (pisoList.length > 0) {
        pushMetric('INT_SR', p, 'INT_DIAS_CAMA', 'Días-cama Internación General', pisoList.length, 'Días-Cama', 'SALUS');
      }
      pushMetric('INTERNACION', p, 'INT_TOTAL_DIAS', 'Días-Cama Totales Institucionales', list.length, 'Días-Cama', 'SALUS');
    }
  } catch (e) {
    console.warn('[GOB-KPI] OCUPACION skip:', e.message);
  }

  // ── 8. GUARDIA CLÍNICA (consultas_guardia) ────────────────────────────────
  try {
    for (const p of periodos) {
      const { startIso, endIso } = monthRange(p);
      const { count: gCount } = await supabase
        .from('consultas_guardia')
        .select('id', { count: 'exact', head: true })
        .gte('fecha_ingreso', startIso)
        .lte('fecha_ingreso', endIso);
      if ((gCount || 0) > 0) {
        pushMetric('GUARDIA', p, 'GUA_ATENCIONES', 'Consultas atendidas', gCount, 'Cantidad', 'SALUS');
      }
    }
  } catch (e) {
    console.warn('[GOB-KPI] GUARDIA skip:', e.message);
  }

  // ── 9. EXTRACTORES DIRECTOS SALUS OLA 1 + OLA 2 ──
  let salusPool = null;
  try {
    console.log('[GOB-KPI] Conectando a SALUS para extractores Ola 1 y Ola 2...');
    salusPool = await sql.connect(SALUS_SQL_CONFIG);
    await extractAsistencialOla1(salusPool, periodos, pushMetric);
    await extractCalidadPadronOla1(salusPool, periodos, pushMetric);
    await extractFinancieroOla2(salusPool, periodos, pushMetric);
    console.log('[GOB-KPI] ✅ Extractores Ola 1 + Ola 2 (SALUS directo) completados.');
  } catch (e) {
    console.warn('[GOB-KPI] Extractores SALUS Ola 1/2 skip:', e.message);
  } finally {
    if (salusPool) {
      try { await salusPool.close(); } catch { /* noop */ }
    }
  }

  // Upsert all collected KPIs (desduplicar por clave única preservando el último cálculo)
  if (rowsToUpsert.length > 0) {
    const dedupMap = new Map();
    for (const r of rowsToUpsert) {
      dedupMap.set(`${r.sector_id}||${r.periodo}||${r.codigo_indicador}`, r);
    }
    const finalRows = Array.from(dedupMap.values());
    const CHUNK = 200;
    for (let i = 0; i < finalRows.length; i += CHUNK) {
      const slice = finalRows.slice(i, i + CHUNK);
      const { error } = await supabase
        .from('gob_indicadores_salus_mensual')
        .upsert(slice, { onConflict: 'sector_id,periodo,codigo_indicador' });
      if (error) console.error('[GOB-KPI] Error upsert chunk:', error.message);
    }
    console.log(`[GOB-KPI] Completado: ${finalRows.length} métricas mensuales sincronizadas en gob_indicadores_salus_mensual.`);
    return { count: finalRows.length };
  }

  console.log(`[GOB-KPI] Completado: 0 métricas mensuales sincronizadas.`);
  return { count: 0 };
}

if (process.argv[1] && process.argv[1].endsWith('sync_gob_indicadores_mensuales.mjs')) {
  syncGobIndicadoresMensuales().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
