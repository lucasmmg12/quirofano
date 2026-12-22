/**
 * Extractor Ola 1 — Calidad de Padrón, Recepción Internado y RRHH Prestadores desde SALUS
 * Sectores: SGC, REC_INT, RRHH
 */

function monthBounds(periodo) {
  const [y, m] = periodo.split('-').map(Number);
  const nextY = m === 12 ? y + 1 : y;
  const nextM = m === 12 ? 1 : m + 1;
  return {
    desde: `${y}-${String(m).padStart(2, '0')}-01`,
    hasta: `${nextY}-${String(nextM).padStart(2, '0')}-01`,
  };
}

export async function extractCalidadPadronOla1(pool, periodos, pushMetric) {
  for (const p of periodos) {
    const { desde, hasta } = monthBounds(p);

    // ── 1. SGC & REC_INT: Duplicados y Calidad de Padrón en FE_Entidades ────
    try {
      const dupRes = await pool.request().query(`
        SELECT
          COUNT(*) AS altas_mes,
          SUM(CASE WHEN ISNULL(LTRIM(RTRIM(NIF)), '') = '' OR ISNULL(sexo, 'I') NOT IN ('F', 'M') THEN 1 ELSE 0 END) AS con_error_padron
        FROM [SALUS].[dbo].[FE_Entidades] WITH (NOLOCK)
        WHERE tipoEntidad = 1 AND activo = 1
          AND FechaAlta >= '${desde}' AND FechaAlta < '${hasta}'
      `);
      const d1 = dupRes.recordset?.[0];
      const altasMes = Number(d1?.altas_mes) || 0;
      const conError = Number(d1?.con_error_padron) || 0;

      // Pacientes creados en el mes cuyo DNI/NIF ya existía en otro registro activo
      const dupDniRes = await pool.request().query(`
        SELECT COUNT(DISTINCT e.id) AS duplicados_mes
        FROM [SALUS].[dbo].[FE_Entidades] e WITH (NOLOCK)
        WHERE e.tipoEntidad = 1 AND e.activo = 1
          AND e.FechaAlta >= '${desde}' AND e.FechaAlta < '${hasta}'
          AND LTRIM(RTRIM(ISNULL(e.NIF, ''))) <> ''
          AND LEN(LTRIM(RTRIM(e.NIF))) >= 6
          AND EXISTS (
            SELECT 1 FROM [SALUS].[dbo].[FE_Entidades] e2 WITH (NOLOCK)
            WHERE e2.tipoEntidad = 1 AND e2.activo = 1
              AND e2.id <> e.id
              AND LTRIM(RTRIM(e2.NIF)) = LTRIM(RTRIM(e.NIF))
          )
      `);
      const duplicadosMes = Number(dupDniRes.recordset?.[0]?.duplicados_mes) || 0;

      if (altasMes > 0) {
        const tasaErr = Math.round((conError / altasMes) * 10000) / 100;
        pushMetric('SGC', p, 'SGC_ERRORES_PADRON_PCT', '01 · Tasa de errores en altas de padrón', tasaErr, '%', 'SALUS', { conError, altasMes });
      }
      pushMetric('SGC', p, 'SGC_DUPLICADOS_DETECTADOS', '01 · Pacientes duplicados detectados (DNI)', duplicadosMes, 'Cantidad', 'SALUS');
      pushMetric('REC_INT', p, 'REC_INT_DUPLICADOS_MES', 'Pacientes duplicados detectados en el mes', duplicadosMes, 'Cantidad', 'SALUS');
    } catch (e) {
      console.warn(`[OLA1] SGC/Duplicados ${p} skip:`, e.message);
    }

    // ── 2. REC_INT: Admisiones y Cobertura de Autorización en SALUS ─────────
    try {
      const riRes = await pool.request().query(`
        SELECT
          COUNT(*) AS total_adm,
          SUM(CASE WHEN LTRIM(RTRIM(ISNULL([Núm. Autorización], ''))) <> '' THEN 1 ELSE 0 END) AS con_autorizacion
        FROM [SALUS].[dbo].[TABLEAU_Admisiones] WITH (NOLOCK)
        WHERE [Fecha ingreso] >= '${desde}' AND [Fecha ingreso] < '${hasta}'
          AND ISNULL(Servicio, '') NOT IN ('CHEQUEO', 'CONSULTORIOS - C.EXTERNOS')
      `);
      const ri = riRes.recordset?.[0];
      const totalAdm = Number(ri?.total_adm) || 0;
      const conAut = Number(ri?.con_autorizacion) || 0;
      if (totalAdm > 0) {
        pushMetric('REC_INT', p, 'REC_INT_ADMISIONES_SALUS', 'Admisiones realizadas (SALUS)', totalAdm, 'Cantidad', 'SALUS');
        const pctAut = Math.round((conAut / totalAdm) * 10000) / 100;
        pushMetric('REC_INT', p, 'REC_INT_AUTORIZACION_PCT', 'PA-02 · Admisiones con autorización cargada', pctAut, '%', 'SALUS', { conAut, totalAdm });
      }
    } catch (e) {
      console.warn(`[OLA1] REC_INT ${p} skip:`, e.message);
    }

    // ── 3. RRHH: Padrón de Prestadores Activos en el Mes ────────────────────
    try {
      const rrRes = await pool.request().query(`
        SELECT COUNT(DISTINCT LTRIM(RTRIM(Responsable))) AS prestadores_activos
        FROM [SALUS].[dbo].[VLISE_Visitas] WITH (NOLOCK)
        WHERE [Fecha Visita] >= '${desde}' AND [Fecha Visita] < '${hasta}'
          AND Asistencia IN ('Presente', 'SOBRETURNO', 'Urgencia')
          AND LTRIM(RTRIM(ISNULL(Responsable, ''))) <> ''
      `);
      const activeProvs = Number(rrRes.recordset?.[0]?.prestadores_activos) || 0;
      if (activeProvs > 0) {
        pushMetric('RRHH', p, 'RRHH_PRESTADORES_ACTIVOS_MES', 'PA-04 · Prestadores con actividad asistencial en SALUS', activeProvs, 'Personas', 'SALUS');
      }
    } catch (e) {
      console.warn(`[OLA1] RRHH ${p} skip:`, e.message);
    }
  }
}
