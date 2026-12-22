/**
 * Extractor Ola 1 — Indicadores Clínico-Asistenciales desde SALUS (SQL Server)
 * Sectores: NEO, UTIP, GUARDIA (GCM), GGO, QUIROFANO, FERT, REC_AMB
 */

function monthBounds(periodo) {
  const [y, m] = periodo.split('-').map(Number);
  const nextY = m === 12 ? y + 1 : y;
  const nextM = m === 12 ? 1 : m + 1;
  const days = new Date(y, m, 0).getDate();
  return {
    desde: `${y}-${String(m).padStart(2, '0')}-01`,
    hasta: `${nextY}-${String(nextM).padStart(2, '0')}-01`,
    days,
  };
}

function median(arr) {
  if (!arr || arr.length === 0) return null;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
}

export async function extractAsistencialOla1(pool, periodos, pushMetric) {
  const NEO_CUNAS = 13; // Capacidad instalada Neonatología

  for (const p of periodos) {
    const { desde, hasta, days } = monthBounds(p);

    // ── 1. NEO & UTIP (TABLEAU_Admisiones) ──────────────────────────────────
    try {
      const admRes = await pool.request().query(`
        SELECT
          LTRIM(RTRIM(ISNULL(Servicio, ''))) AS servicio,
          LTRIM(RTRIM(ISNULL(NHC, ''))) AS nhc,
          [Fecha ingreso] AS f_ing,
          [Fecha alta] AS f_alta,
          ISNULL(Dias, 0) AS dias,
          LTRIM(RTRIM(ISNULL([Motivo de alta], ''))) AS motivo_alta
        FROM [SALUS].[dbo].[TABLEAU_Admisiones] WITH (NOLOCK)
        WHERE (
            ([Fecha ingreso] >= '${desde}' AND [Fecha ingreso] < '${hasta}')
            OR ([Fecha alta] >= '${desde}' AND [Fecha alta] < '${hasta}')
          )
          AND (
            Servicio LIKE '%NEO%'
            OR Servicio LIKE '%PEDIATR%'
            OR Servicio LIKE '%UTIP%'
          )
      `);
      const rows = admRes.recordset || [];
      const dStart = new Date(`${desde}T00:00:00Z`).getTime();
      const dEnd = new Date(`${hasta}T00:00:00Z`).getTime();

      const calcSector = (filterFn) => {
        const subset = rows.filter(filterFn);
        const ingresos = subset.filter(r => r.f_ing && new Date(r.f_ing).getTime() >= dStart && new Date(r.f_ing).getTime() < dEnd);
        const egresos = subset.filter(r => r.f_alta && new Date(r.f_alta).getTime() >= dStart && new Date(r.f_alta).getTime() < dEnd);
        const nhcUnicos = new Set(subset.map(r => r.nhc).filter(Boolean)).size;
        const diasTotales = egresos.reduce((acc, r) => acc + Math.max(1, Number(r.dias) || 0), 0);
        const alos = egresos.length > 0 ? Math.round((diasTotales / egresos.length) * 100) / 100 : null;
        const defunciones = egresos.filter(r => /defunc|fallec|obito|óbito/i.test(r.motivo_alta)).length;
        const derivaciones = egresos.filter(r => /traslado|derivac/i.test(r.motivo_alta)).length;
        return { ingresos: ingresos.length, egresos: egresos.length, nhcUnicos, diasTotales, alos, defunciones, derivaciones };
      };

      const neo = calcSector(r => /NEO/i.test(r.servicio));
      if (neo.ingresos > 0 || neo.egresos > 0) {
        pushMetric('NEO', p, 'NEO_INGRESOS', 'Ingresos Neonatología', neo.ingresos, 'Casos', 'SALUS');
        pushMetric('NEO', p, 'NEO_EGRESOS', 'Egresos Neonatología', neo.egresos, 'Casos', 'SALUS');
        pushMetric('NEO', p, 'NEO_DIAS_INT', 'Días de internación neonatal', neo.diasTotales, 'Días', 'SALUS');
        if (neo.alos != null) {
          pushMetric('NEO', p, 'NEO_ESTANCIA_MEDIA', 'Estancia media neonatal', neo.alos, 'Días', 'SALUS', { egresos: neo.egresos, dias: neo.diasTotales });
        }
        const occNeo = Math.round((neo.diasTotales / (NEO_CUNAS * days)) * 10000) / 100;
        pushMetric('NEO', p, 'NEO_OCUPACION_PCT', 'Ocupación Neonatología', Math.min(100, occNeo), '%', 'SALUS', { dias: neo.diasTotales, cunas: NEO_CUNAS, diasMes: days });
        const mortPm = neo.egresos > 0 ? Math.round((neo.defunciones / neo.egresos) * 1000 * 100) / 100 : 0;
        pushMetric('NEO', p, 'NEO_MORTALIDAD_PM', 'Mortalidad neonatal', mortPm, '‰', 'SALUS', { defunciones: neo.defunciones, egresos: neo.egresos });
      }

      const utip = calcSector(r => /PEDIATR|UTIP/i.test(r.servicio));
      if (utip.ingresos > 0 || utip.egresos > 0) {
        pushMetric('UTIP', p, 'UTIP_INGRESOS', 'Ingresos Pediatría / UTIP', utip.ingresos, 'Casos', 'SALUS');
        pushMetric('UTIP', p, 'UTIP_EGRESOS', 'Egresos Pediatría / UTIP', utip.egresos, 'Casos', 'SALUS');
        pushMetric('UTIP', p, 'UTIP_DIAS_INT', 'Días de internación Pediatría / UTIP', utip.diasTotales, 'Días', 'SALUS');
        if (utip.alos != null) {
          pushMetric('UTIP', p, 'UTIP_ESTANCIA_MEDIA', 'Estancia media Pediatría / UTIP', utip.alos, 'Días', 'SALUS', { egresos: utip.egresos, dias: utip.diasTotales });
        }
        pushMetric('UTIP', p, 'UTIP_NINOS_UNICOS', 'Niños únicos internados en el mes', utip.nhcUnicos, 'Niños', 'SALUS');
        pushMetric('UTIP', p, 'UTIP_DERIVACIONES', 'Derivaciones / traslados pediátricos', utip.derivaciones, 'Casos', 'SALUS');
      }
    } catch (e) {
      console.warn(`[OLA1] NEO/UTIP ${p} skip:`, e.message);
    }

    // ── 2. GUARDIA (GCM) & GGO: Reconsultas 72h, Reinternaciones 72h, Shock Room ──
    try {
      const gRes = await pool.request().query(`
        SELECT
          v.idVisita,
          v.idPaciente,
          v.[Fecha Visita] AS f_vis,
          LTRIM(RTRIM(ISNULL(v.Visita_Especialidad, ''))) AS esp,
          LTRIM(RTRIM(ISNULL(v.[Grupo Agenda], ''))) AS grp
        FROM [SALUS].[dbo].[VLISE_Visitas] v WITH (NOLOCK)
        WHERE v.[Fecha Visita] >= '${desde}' AND v.[Fecha Visita] < DATEADD(DAY, 3, '${hasta}')
          AND v.Asistencia IN ('Presente', 'SOBRETURNO', 'Urgencia')
          AND (v.[Grupo Agenda] LIKE '%GUARDIA%' OR v.Agenda LIKE '%GUARDIA%')
      `);
      const gRows = gRes.recordset || [];
      const dEnd = new Date(`${hasta}T00:00:00Z`).getTime();

      const gcmByPac = new Map();
      let gcmMesCount = 0;
      let ggoMesCount = 0;

      for (const r of gRows) {
        const ts = new Date(r.f_vis).getTime();
        const inMonth = ts < dEnd;
        const isGgo = /GINECO|OBSTET|GGO|TOCO/i.test(`${r.esp} ${r.grp}`);
        if (isGgo) {
          if (inMonth) ggoMesCount++;
        } else {
          if (inMonth) gcmMesCount++;
          const pid = Number(r.idPaciente);
          if (pid) {
            if (!gcmByPac.has(pid)) gcmByPac.set(pid, []);
            gcmByPac.get(pid).push({ ts, inMonth });
          }
        }
      }

      let reconsultas72 = 0;
      const H72 = 72 * 3600 * 1000;
      for (const arr of gcmByPac.values()) {
        if (arr.length < 2) continue;
        arr.sort((a, b) => a.ts - b.ts);
        for (let i = 0; i < arr.length - 1; i++) {
          if (!arr[i].inMonth) continue;
          const diff = arr[i + 1].ts - arr[i].ts;
          if (diff >= 3600 * 1000 && diff <= H72) {
            reconsultas72++;
          }
        }
      }

      if (gcmMesCount > 0) {
        pushMetric('GUARDIA', p, 'GUA_ATENCIONES_SALUS', 'Consultas atendidas Guardia Clínica', gcmMesCount, 'Cantidad', 'SALUS');
        const reconsPct = Math.round((reconsultas72 / gcmMesCount) * 10000) / 100;
        pushMetric('GUARDIA', p, 'GUA_RECONSULTAS_72H_PCT', 'Reconsultas a 72 horas', reconsPct, '%', 'SALUS', { reconsultas72, gcmMesCount });
      }
      if (ggoMesCount > 0) {
        pushMetric('GGO', p, 'GGO_ATENCIONES_SALUS', 'Consultas atendidas Guardia GGO', ggoMesCount, 'Cantidad', 'SALUS');
      }

      // Reinternaciones a 72h en Internación General/Clínica
      const reintRes = await pool.request().query(`
        SELECT NHC, [Fecha ingreso] AS f_ing, [Fecha alta] AS f_alta
        FROM [SALUS].[dbo].[TABLEAU_Admisiones] WITH (NOLOCK)
        WHERE [Fecha alta] >= '${desde}' AND [Fecha alta] < DATEADD(DAY, 3, '${hasta}')
          AND Servicio IN ('INTERNADO', 'INTERNACION CLINICA', 'UCI', 'TERAPIA INTERMEDIA')
          AND NHC IS NOT NULL
      `);
      const admByNhc = new Map();
      let egresosClin = 0;
      for (const r of (reintRes.recordset || [])) {
        const fa = new Date(r.f_alta).getTime();
        const fi = new Date(r.f_ing).getTime();
        if (fa < dEnd) egresosClin++;
        const k = String(r.NHC).trim();
        if (!admByNhc.has(k)) admByNhc.set(k, []);
        admByNhc.get(k).push({ fi, fa, inMonth: fa < dEnd });
      }
      let reint72 = 0;
      for (const arr of admByNhc.values()) {
        if (arr.length < 2) continue;
        arr.sort((a, b) => a.fi - b.fi);
        for (let i = 0; i < arr.length - 1; i++) {
          if (!arr[i].inMonth) continue;
          const diff = arr[i + 1].fi - arr[i].fa;
          if (diff >= 0 && diff <= H72) reint72++;
        }
      }
      if (egresosClin > 0) {
        const reintPct = Math.round((reint72 / egresosClin) * 10000) / 100;
        pushMetric('GUARDIA', p, 'GUA_REINTERNACIONES_72H_PCT', 'Reinternaciones a 72 horas', reintPct, '%', 'SALUS', { reint72, egresosClin });
      }

      // Permanencia en Shock Room (mediana en minutos)
      const srRes = await pool.request().query(`
        SELECT DATEDIFF(MINUTE, h.fechaInicio, h.fechaFin) AS mins
        FROM [SALUS].[dbo].[TABLEAU_Admisiones con historial de camas2] h WITH (NOLOCK)
        WHERE h.fechaInicio >= '${desde}' AND h.fechaInicio < '${hasta}'
          AND h.fechaFin IS NOT NULL
          AND (h.HOSP_Servicio = 'SHOCK ROOM' OR h.NombreHabitacion LIKE '%SR%')
          AND DATEDIFF(MINUTE, h.fechaInicio, h.fechaFin) BETWEEN 5 AND 2880
      `);
      const srMins = (srRes.recordset || []).map(r => Number(r.mins)).filter(n => Number.isFinite(n));
      const medSr = median(srMins);
      if (medSr != null) {
        pushMetric('GUARDIA', p, 'GUA_SHOCKROOM_MEDIANA_MIN', 'Permanencia en Shock Room (mediana)', Math.round(medSr), 'Min', 'SALUS', { casos: srMins.length });
      }
    } catch (e) {
      console.warn(`[OLA1] GUARDIA/GGO ${p} skip:`, e.message);
    }

    // ── 3. QUIROFANO: Checklist Cirugía Segura en SALUS (Protocolos 556 / 571) ──
    try {
      const qxRes = await pool.request().query(`
        SELECT
          COUNT(DISTINCT c.idvisita) AS total_cx,
          COUNT(DISTINCT CASE WHEN ir.idVisita IS NOT NULL THEN c.idvisita END) AS con_checklist
        FROM [SALUS].[dbo].[TABLEAU_Cirugias] c WITH (NOLOCK)
        LEFT JOIN (
          SELECT DISTINCT ir2.idVisita
          FROM [SALUS].[dbo].[PR InstRespVisitaPaciente] ir2 WITH (NOLOCK)
          JOIN [SALUS].[dbo].[PR PreguntasProtocolo] pp WITH (NOLOCK) ON pp.id = ir2.idPreguntaPr
          JOIN [SALUS].[dbo].[PR GruposProtocolo] gp WITH (NOLOCK) ON gp.id = pp.idGrupoProtocolo
          WHERE gp.idProtocolo IN (556, 571) AND ir2.activo = 1
            AND ir2.fecha >= DATEADD(DAY, -2, '${desde}') AND ir2.fecha < DATEADD(DAY, 2, '${hasta}')
        ) ir ON ir.idVisita = c.idvisita
        WHERE c.[Fecha realización] >= '${desde}' AND c.[Fecha realización] < '${hasta}'
          AND ISNULL(c.Estado, '') NOT LIKE '%Suspend%'
      `);
      const row = qxRes.recordset?.[0];
      if (row && Number(row.total_cx) > 0) {
        const pct = Math.round((Number(row.con_checklist) / Number(row.total_cx)) * 10000) / 100;
        pushMetric('QUIROFANO', p, 'QX_CHECKLIST_SALUS_PCT', 'PA-04 · Checklist Cirugía Segura en SALUS', pct, '%', 'SALUS', {
          conChecklist: Number(row.con_checklist),
          totalCirugias: Number(row.total_cx),
        });
      }
    } catch (e) {
      console.warn(`[OLA1] QUIROFANO Checklist ${p} skip:`, e.message);
    }

    // ── 4. FERTILIDAD (VLISE_Visitas) ───────────────────────────────────────
    try {
      const fRes = await pool.request().query(`
        SELECT LTRIM(RTRIM(ISNULL([Tipo Visita], ''))) AS tv, COUNT(*) AS cnt
        FROM [SALUS].[dbo].[VLISE_Visitas] WITH (NOLOCK)
        WHERE [Fecha Visita] >= '${desde}' AND [Fecha Visita] < '${hasta}'
          AND Asistencia IN ('Presente', 'SOBRETURNO', 'Urgencia')
          AND (Visita_Especialidad LIKE '%FERTIL%' OR [Grupo Agenda] LIKE '%FERTIL%' OR [Tipo Visita] LIKE '%(FERTI)%')
        GROUP BY [Tipo Visita]
      `);
      let alta = 0, bajaIiu = 0, punciones = 0, consultas = 0;
      for (const r of (fRes.recordset || [])) {
        const tv = String(r.tv || '').toUpperCase();
        const cnt = Number(r.cnt) || 0;
        if (tv.includes('PUNCION')) { punciones += cnt; alta += cnt; }
        else if (tv.includes('ALTA COMPLEJIDAD') || tv.includes('TRANSFERENCIA') || tv.includes('DESVITRIFIC') || tv.includes('ICSI')) alta += cnt;
        else if (tv.includes('INSEMINACION') || tv.includes('BAJA COMPLEJIDAD') || tv.includes('IIU')) bajaIiu += cnt;
        else if (tv.includes('CONSULTA') || tv.includes('VISITA')) consultas += cnt;
      }
      if (alta + bajaIiu + consultas > 0) {
        pushMetric('FERT', p, 'FERT_ALTA_COMPLEJIDAD', 'Procedimientos Alta Complejidad', alta, 'Cantidad', 'SALUS');
        pushMetric('FERT', p, 'FERT_BAJA_IIU', 'Baja Complejidad · IIU', bajaIiu, 'Cantidad', 'SALUS');
        pushMetric('FERT', p, 'FERT_PUNCIONES', 'Punciones Foliculares', punciones, 'Cantidad', 'SALUS');
        pushMetric('FERT', p, 'FERT_CONSULTAS', 'Consultas de Fertilidad', consultas, 'Cantidad', 'SALUS');
      }
    } catch (e) {
      console.warn(`[OLA1] FERTILIDAD ${p} skip:`, e.message);
    }

    // ── 5. REC_AMB: Prevenir, Fundación, Ergometrías, PAP y Espera Media ────
    try {
      const raRes = await pool.request().query(`
        SELECT
          SUM(CASE WHEN [Tipo Visita] LIKE '%PREVENIR%' OR [Grupo Agenda] = 'PREVENIR' THEN 1 ELSE 0 END) AS prevenir,
          SUM(CASE WHEN [Tipo Visita] LIKE '%(FUND)%' OR [Grupo Agenda] = 'FUNDACION' THEN 1 ELSE 0 END) AS fundacion,
          SUM(CASE WHEN [Tipo Visita] LIKE '%ERGOMET%' THEN 1 ELSE 0 END) AS ergometrias,
          SUM(CASE WHEN [Tipo Visita] LIKE '%PAPANIC%' OR [Tipo Visita] LIKE '%CITOLOG%' THEN 1 ELSE 0 END) AS pap,
          AVG(CASE
            WHEN [Fecha Hora Entrada] IS NOT NULL AND [Fecha Entrada Real] IS NOT NULL
             AND DATEDIFF(MINUTE, [Fecha Hora Entrada], [Fecha Entrada Real]) BETWEEN 0 AND 180
            THEN CAST(DATEDIFF(MINUTE, [Fecha Hora Entrada], [Fecha Entrada Real]) AS FLOAT)
          END) AS espera_media_min
        FROM [SALUS].[dbo].[VLISE_Visitas] WITH (NOLOCK)
        WHERE [Fecha Visita] >= '${desde}' AND [Fecha Visita] < '${hasta}'
          AND Asistencia IN ('Presente', 'SOBRETURNO')
      `);
      const ra = raRes.recordset?.[0];
      if (ra) {
        if (Number(ra.prevenir) > 0) pushMetric('REC_AMB', p, 'REC_AMB_PREVENIR', 'Consultas Programa Prevenir', Number(ra.prevenir), 'Casos', 'SALUS');
        if (Number(ra.fundacion) > 0) pushMetric('REC_AMB', p, 'REC_AMB_FUNDACION', 'Consultas Fundación', Number(ra.fundacion), 'Casos', 'SALUS');
        if (Number(ra.ergometrias) > 0) pushMetric('REC_AMB', p, 'REC_AMB_ERGOMETRIAS', 'Ergometrías realizadas', Number(ra.ergometrias), 'Estudios', 'SALUS');
        if (Number(ra.pap) > 0) pushMetric('REC_AMB', p, 'REC_AMB_PAP', 'Estudios PAP / Citología', Number(ra.pap), 'Estudios', 'SALUS');
        if (ra.espera_media_min != null && Number.isFinite(Number(ra.espera_media_min))) {
          pushMetric('REC_AMB', p, 'REC_AMB_ESPERA_MEDIA_MIN', 'Espera media ambulatoria', Math.round(Number(ra.espera_media_min) * 10) / 10, 'Min', 'SALUS');
        }
      }
    } catch (e) {
      console.warn(`[OLA1] REC_AMB ${p} skip:`, e.message);
    }
  }
}
