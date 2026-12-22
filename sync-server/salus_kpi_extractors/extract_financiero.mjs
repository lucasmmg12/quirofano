/**
 * Extractor Ola 2 — Ciclo Financiero Completo desde SALUS (SQL Server)
 * Sectores: FACT_INT, FACT_AMB, PYT (Pagos y Tesorería), LYC (Liquidaciones y Convenios)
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

export async function extractFinancieroOla2(pool, periodos, pushMetric) {
  for (const p of periodos) {
    const { desde, hasta } = monthBounds(p);

    // ── 1. FACT_INT: Facturación Internado (FV_Albaranes + FV_Lineas_Albaranes + FV_Facturas) ──
    try {
      const fiRes = await pool.request().query(`
        SELECT
          COUNT(DISTINCT a.IdHospitalizacion) AS hosp_total,
          COUNT(DISTINCT CASE WHEN la.idFactura IS NOT NULL THEN a.IdHospitalizacion END) AS hosp_facturadas,
          COUNT(DISTINCT CASE WHEN la.idFactura IS NULL AND ISNULL(la.NoFacturable, 0) = 0 AND CAST(ISNULL(la.importeUnitario, 0) AS FLOAT) > 0 THEN a.IdHospitalizacion END) AS hosp_pendientes,
          SUM(CASE WHEN la.idFactura IS NOT NULL THEN CAST(ISNULL(la.cantidad, 0) AS FLOAT) * CAST(ISNULL(la.importeUnitario, 0) AS FLOAT) ELSE 0 END) AS imp_facturado,
          SUM(CASE WHEN la.idFactura IS NULL AND ISNULL(la.NoFacturable, 0) = 0 THEN CAST(ISNULL(la.cantidad, 0) AS FLOAT) * CAST(ISNULL(la.importeUnitario, 0) AS FLOAT) ELSE 0 END) AS imp_pendiente
        FROM [SALUS].[dbo].[FV_Albaranes] a WITH (NOLOCK)
        JOIN [SALUS].[dbo].[FV_Lineas_Albaranes] la WITH (NOLOCK) ON la.idAlbaran = a.id
        WHERE a.fecha >= '${desde}' AND a.fecha < '${hasta}'
          AND a.IdHospitalizacion IS NOT NULL
          AND ISNULL(a.AlbaranNoFacturable, 0) = 0
      `);
      const fi = fiRes.recordset?.[0];
      const hospTotal = Number(fi?.hosp_total) || 0;
      const hospFact = Number(fi?.hosp_facturadas) || 0;
      const hospPend = Number(fi?.hosp_pendientes) || 0;
      const impFact = Math.round(Number(fi?.imp_facturado) || 0);
      const impPend = Math.round(Number(fi?.imp_pendiente) || 0);

      if (hospTotal > 0) {
        const pctFact = Math.round((hospFact / hospTotal) * 10000) / 100;
        const pctImpPend = impFact > 0 ? Math.round((impPend / impFact) * 10000) / 100 : 0;
        pushMetric('FACT_INT', p, 'FACT_INT_FACTURACION_SALUS_PCT', 'Facturación del mes sobre internaciones (SALUS)', pctFact, '%', 'SALUS', { hospFact, hospTotal });
        pushMetric('FACT_INT', p, 'FACT_INT_PENDIENTES_SALUS', 'Internaciones pendientes de facturar (SALUS)', hospPend, 'Cantidad', 'SALUS', { hospTotal });
        pushMetric('FACT_INT', p, 'FACT_INT_IMPORTE_FACTURADO', 'Importe facturado internación', impFact, '$', 'SALUS');
        pushMetric('FACT_INT', p, 'FACT_INT_IMPORTE_PENDIENTE', 'Importe pendiente de facturar internación', impPend, '$', 'SALUS');
        pushMetric('FACT_INT', p, 'FACT_INT_IMP_PEND_PCT', 'Importe pendiente sobre facturación internación', pctImpPend, '%', 'SALUS', { impPend, impFact });
      }

      // Días promedio desde alta hasta facturación (Internado)
      const lagIntRes = await pool.request().query(`
        SELECT AVG(CAST(DATEDIFF(DAY, adm.[Fecha alta], f.fecha) AS FLOAT)) AS dias_prom, COUNT(*) AS casos
        FROM [SALUS].[dbo].[TABLEAU_Admisiones] adm WITH (NOLOCK)
        JOIN [SALUS].[dbo].[FV_Albaranes] a WITH (NOLOCK) ON a.IdHospitalizacion = adm.idAdmision
        JOIN [SALUS].[dbo].[FV_Lineas_Albaranes] la WITH (NOLOCK) ON la.idAlbaran = a.id AND la.idFactura IS NOT NULL
        JOIN [SALUS].[dbo].[FV_Facturas] f WITH (NOLOCK) ON f.id = la.idFactura AND f.FechaCancelacion IS NULL AND f.FechaAnulacionRectificativa IS NULL
        WHERE adm.[Fecha alta] >= '${desde}' AND adm.[Fecha alta] < '${hasta}'
          AND DATEDIFF(DAY, adm.[Fecha alta], f.fecha) BETWEEN 0 AND 180
      `);
      const lagInt = lagIntRes.recordset?.[0];
      if (lagInt?.dias_prom != null && Number.isFinite(Number(lagInt.dias_prom))) {
        pushMetric('FACT_INT', p, 'FACT_INT_DIAS_ALTA_FACTURA', 'Días promedio desde alta hasta facturación', Math.round(Number(lagInt.dias_prom) * 10) / 10, 'Días', 'SALUS', { lineas: Number(lagInt.casos) || 0 });
      }
    } catch (e) {
      console.warn(`[OLA2] FACT_INT ${p} skip:`, e.message);
    }

    // ── 2. FACT_AMB: Facturación Ambulatorio (IdHospitalizacion IS NULL) ────
    try {
      const faRes = await pool.request().query(`
        SELECT
          COUNT(*) AS lineas_total,
          SUM(CASE WHEN la.idFactura IS NOT NULL THEN 1 ELSE 0 END) AS lineas_facturadas,
          COUNT(DISTINCT CASE WHEN la.idFactura IS NULL AND ISNULL(la.NoFacturable, 0) = 0 AND CAST(ISNULL(la.importeUnitario, 0) AS FLOAT) > 0 THEN a.id END) AS albaranes_pendientes,
          SUM(CASE WHEN la.idFactura IS NOT NULL THEN CAST(ISNULL(la.cantidad, 0) AS FLOAT) * CAST(ISNULL(la.importeUnitario, 0) AS FLOAT) ELSE 0 END) AS imp_facturado,
          SUM(CASE WHEN la.idFactura IS NULL AND ISNULL(la.NoFacturable, 0) = 0 THEN CAST(ISNULL(la.cantidad, 0) AS FLOAT) * CAST(ISNULL(la.importeUnitario, 0) AS FLOAT) ELSE 0 END) AS imp_pendiente
        FROM [SALUS].[dbo].[FV_Albaranes] a WITH (NOLOCK)
        JOIN [SALUS].[dbo].[FV_Lineas_Albaranes] la WITH (NOLOCK) ON la.idAlbaran = a.id
        WHERE a.fecha >= '${desde}' AND a.fecha < '${hasta}'
          AND a.IdHospitalizacion IS NULL
          AND ISNULL(a.AlbaranNoFacturable, 0) = 0
          AND ISNULL(la.NoFacturable, 0) = 0
      `);
      const fa = faRes.recordset?.[0];
      const linTot = Number(fa?.lineas_total) || 0;
      const linFact = Number(fa?.lineas_facturadas) || 0;
      const albPend = Number(fa?.albaranes_pendientes) || 0;
      const impFact = Math.round(Number(fa?.imp_facturado) || 0);
      const impPend = Math.round(Number(fa?.imp_pendiente) || 0);

      if (linTot > 0) {
        const pctFact = Math.round((linFact / linTot) * 10000) / 100;
        pushMetric('FACT_AMB', p, 'FACT_AMB_PRACTICAS_FACT_PCT', 'Prácticas ambulatorias facturadas', pctFact, '%', 'SALUS', { linFact, linTot });
        pushMetric('FACT_AMB', p, 'FACT_AMB_PENDIENTES_CASOS', 'Albaranes ambulatorios pendientes de facturar', albPend, 'Casos', 'SALUS');
        pushMetric('FACT_AMB', p, 'FACT_AMB_IMPORTE_FACTURADO', 'Importe facturado ambulatorio', impFact, '$', 'SALUS');
        pushMetric('FACT_AMB', p, 'FACT_AMB_IMPORTE_PENDIENTE', 'Importe pendiente de facturar ambulatorio', impPend, '$', 'SALUS');
      }

      const lagAmbRes = await pool.request().query(`
        SELECT AVG(CAST(DATEDIFF(DAY, a.fecha, f.fecha) AS FLOAT)) AS dias_prom
        FROM [SALUS].[dbo].[FV_Albaranes] a WITH (NOLOCK)
        JOIN [SALUS].[dbo].[FV_Lineas_Albaranes] la WITH (NOLOCK) ON la.idAlbaran = a.id AND la.idFactura IS NOT NULL
        JOIN [SALUS].[dbo].[FV_Facturas] f WITH (NOLOCK) ON f.id = la.idFactura AND f.FechaCancelacion IS NULL AND f.FechaAnulacionRectificativa IS NULL
        WHERE a.fecha >= '${desde}' AND a.fecha < '${hasta}'
          AND a.IdHospitalizacion IS NULL
          AND DATEDIFF(DAY, a.fecha, f.fecha) BETWEEN 0 AND 180
      `);
      const lagAmb = lagAmbRes.recordset?.[0];
      if (lagAmb?.dias_prom != null && Number.isFinite(Number(lagAmb.dias_prom))) {
        pushMetric('FACT_AMB', p, 'FACT_AMB_DIAS_PREST_FACTURA', 'Días promedio prestación a factura (ambulatorio)', Math.round(Number(lagAmb.dias_prom) * 10) / 10, 'Días', 'SALUS');
      }
    } catch (e) {
      console.warn(`[OLA2] FACT_AMB ${p} skip:`, e.message);
    }

    // ── 3. PYT: Pagos y Tesorería (FV_Facturas emitidas vs FV_Cobros) ───────
    try {
      const pytFactRes = await pool.request().query(`
        SELECT
          COUNT(DISTINCT f.id) AS cant_facturas,
          SUM(CAST(ISNULL(la.cantidad, 0) AS FLOAT) * CAST(ISNULL(la.importeUnitario, 0) AS FLOAT)) AS total_emitido
        FROM [SALUS].[dbo].[FV_Facturas] f WITH (NOLOCK)
        JOIN [SALUS].[dbo].[FV_Lineas_Albaranes] la WITH (NOLOCK) ON la.idFactura = f.id
        WHERE f.fecha >= '${desde}' AND f.fecha < '${hasta}'
          AND f.FechaCancelacion IS NULL AND f.FechaAnulacionRectificativa IS NULL
      `);
      const pytCobRes = await pool.request().query(`
        SELECT
          COUNT(*) AS cant_cobros,
          SUM(CAST(ISNULL(importe2, 0) AS FLOAT)) AS total_cobrado
        FROM [SALUS].[dbo].[FV_Cobros] WITH (NOLOCK)
        WHERE fecha >= '${desde}' AND fecha < '${hasta}'
      `);
      const emitido = Math.round(Number(pytFactRes.recordset?.[0]?.total_emitido) || 0);
      const cantFact = Number(pytFactRes.recordset?.[0]?.cant_facturas) || 0;
      const cobrado = Math.round(Number(pytCobRes.recordset?.[0]?.total_cobrado) || 0);
      const cantCob = Number(pytCobRes.recordset?.[0]?.cant_cobros) || 0;

      if (emitido > 0 || cobrado > 0) {
        pushMetric('PYT', p, 'PYT_FACTURADO_EMITIDO', 'Facturación total emitida en el mes', emitido, '$', 'SALUS', { cantFact });
        pushMetric('PYT', p, 'PYT_COBRADO_MES', 'Cobranzas registradas en SALUS en el mes', cobrado, '$', 'SALUS', { cantCob });
        pushMetric('PYT', p, 'PYT_SALDO_PERIODO', 'Brecha Emitido menos Cobrado del período', emitido - cobrado, '$', 'SALUS');
      }
    } catch (e) {
      console.warn(`[OLA2] PYT ${p} skip:`, e.message);
    }

    // ── 4. LYC: Liquidaciones y Convenios (Sin valor y Actualizaciones Tarifa) ──
    try {
      const lycRes = await pool.request().query(`
        SELECT
          COUNT(*) AS lineas_sin_valor
        FROM [SALUS].[dbo].[FV_Albaranes] a WITH (NOLOCK)
        JOIN [SALUS].[dbo].[FV_Lineas_Albaranes] la WITH (NOLOCK) ON la.idAlbaran = a.id
        WHERE a.fecha >= '${desde}' AND a.fecha < '${hasta}'
          AND ISNULL(a.AlbaranNoFacturable, 0) = 0
          AND ISNULL(la.NoFacturable, 0) = 0
          AND CAST(ISNULL(la.importeUnitario, 0) AS FLOAT) = 0
      `);
      const sinValor = Number(lycRes.recordset?.[0]?.lineas_sin_valor) || 0;
      pushMetric('LYC', p, 'LYC_PRESTACIONES_SIN_VALOR', 'Prestaciones facturables imputadas sin valor ($0)', sinValor, 'Cantidad', 'SALUS');

      const tarRes = await pool.request().query(`
        SELECT COUNT(*) AS actualizaciones
        FROM [SALUS].[dbo].[FM_Precios_Articulo_Historico] WITH (NOLOCK)
        WHERE FechaInicio >= '${desde}' AND FechaInicio < '${hasta}'
      `);
      const actTar = Number(tarRes.recordset?.[0]?.actualizaciones) || 0;
      pushMetric('LYC', p, 'LYC_ACTUALIZACIONES_TARIFA', 'Actualizaciones de aranceles/tarifas cargadas', actTar, 'Cantidad', 'SALUS');
    } catch (e) {
      console.warn(`[OLA2] LYC ${p} skip:`, e.message);
    }
  }
}
