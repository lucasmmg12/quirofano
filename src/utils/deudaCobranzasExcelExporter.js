const loadExcelJS = async () => (await import('exceljs')).default;

/**
 * Paleta cromática corporativa Premium - Sanatorio Argentino
 * Desarrollado para el Sector de Innovación y Transformación Digital
 */
const PALETTE = {
    navyDark: 'FF0A192F',        // Azul noche institucional profundo
    navyHeader: 'FF0F2744',      // Azul marino Sanatorio Argentino
    blueBrand: 'FF1D4ED8',       // Azul zafiro corporativo
    blueAccent: 'FF2563EB',     // Azul brillante
    blueLight: 'FFEFF6FF',       // Azul cielo pastel
    tealBrand: 'FF0D9488',       // Teal / Aguamarina tecnológico (Innovación)
    tealLight: 'FFF0FDFA',
    greenEmerald: 'FF059669',    // Verde esmeralda cobranzas / éxito
    greenLight: 'FFECFDF5',      // Verde menta suave para badges y KPIs
    greenText: 'FF065F46',
    purpleIndigo: 'FF6366F1',    // Índigo planes de pago
    purpleLight: 'FFEEF2FF',
    purpleText: 'FF4338CA',
    amberGold: 'FFD97706',       // Ámbar alertas y pendientes
    amberLight: 'FFFFFBEB',
    zebraBg: 'FFF8FAFC',         // Gris azulado muy suave para filas alternas
    cardBg: 'FFF1F5F9',
    white: 'FFFFFFFF',
    borderLight: 'FFE2E8F0',
    borderDark: 'FF94A3B8',
    borderBrand: 'FF60A5FA',
    textDark: 'FF0F172A',
    textMuted: 'FF475569',
};

/**
 * Aplica el encabezado institucional oficial con el sello de Innovación y Transformación Digital
 */
function applyHeader(ws, title, subtitle, periodLabel, totalCols) {
    // Fila 1: Banner Principal - Sanatorio Argentino & Innovación y Transformación Digital
    ws.mergeCells(1, 1, 1, totalCols);
    const r1 = ws.getCell(1, 1);
    r1.value = 'SANATORIO ARGENTINO   •   INNOVACIÓN Y TRANSFORMACIÓN DIGITAL';
    r1.font = { name: 'Segoe UI', size: 12, bold: true, color: { argb: PALETTE.white } };
    r1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.navyDark } };
    r1.alignment = { vertical: 'middle', horizontal: 'center' };
    ws.getRow(1).height = 30;

    // Fila 2: Subtítulo del Módulo / Reporte
    ws.mergeCells(2, 1, 2, totalCols);
    const r2 = ws.getCell(2, 1);
    r2.value = title.toUpperCase();
    r2.font = { name: 'Segoe UI', size: 11, bold: true, color: { argb: PALETTE.white } };
    r2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.blueBrand } };
    r2.alignment = { vertical: 'middle', horizontal: 'center' };
    ws.getRow(2).height = 24;

    // Fila 3: Metadatos de Emisión, Auditoría y Sector
    ws.mergeCells(3, 1, 3, totalCols);
    const r3 = ws.getCell(3, 1);
    const hoyStr = new Date().toLocaleDateString('es-AR', {
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit'
    });
    r3.value = `Período Analizado: ${periodLabel}   |   Emitido: ${hoyStr}   |   Área: Innovación y Transformación Digital   |   ${subtitle || ''}`;
    r3.font = { name: 'Segoe UI', size: 9, italic: true, color: { argb: 'FF1E293B' } };
    r3.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    r3.alignment = { vertical: 'middle', horizontal: 'center' };
    ws.getRow(3).height = 20;

    // Fila 4: Línea de Acento Tecnológico (Teal Innovación)
    ws.mergeCells(4, 1, 4, totalCols);
    const r4 = ws.getCell(4, 1);
    r4.value = '';
    r4.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.tealBrand } };
    ws.getRow(4).height = 4;

    // Fila 5: Espaciador
    ws.getRow(5).height = 8;
}

/**
 * Genera el libro Excel de Auditoría de Cobranzas y lo descarga directamente en el navegador
 */
export async function generarExcelCobranzas({
    periodoLabel = 'Este Mes',
    pacientesCobrados = [],
    movimientosCaja = [],
    resumen = {}
}) {
    const ExcelJS = await loadExcelJS();
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Innovación y Transformación Digital - Sanatorio Argentino';
    wb.lastModifiedBy = 'Sector Innovación y Transformación Digital';
    wb.created = new Date();
    wb.modified = new Date();

    // ─────────────────────────────────────────────────────────────
    // HOJA 1: 📊 DASHBOARD EJECUTIVO & KPIS (Pestaña inicial de impacto visual)
    // ─────────────────────────────────────────────────────────────
    const wsDashboard = wb.addWorksheet('📊 Dashboard Ejecutivo', {
        views: [{ showGridLines: true }]
    });

    applyHeader(
        wsDashboard,
        'Tablero Ejecutivo de Cobranzas, Cancelaciones y Planes',
        'Modelo Analítico de Gestión Integral de Deudas y Recuperación Financiera',
        periodoLabel,
        8
    );

    wsDashboard.getColumn(1).width = 4;   // Margen izquierdo
    wsDashboard.getColumn(2).width = 24;
    wsDashboard.getColumn(3).width = 22;
    wsDashboard.getColumn(4).width = 4;   // Separador
    wsDashboard.getColumn(5).width = 24;
    wsDashboard.getColumn(6).width = 22;
    wsDashboard.getColumn(7).width = 4;   // Separador
    wsDashboard.getColumn(8).width = 26;

    // Helper para crear tarjetas KPI estilizadas
    const createKpiCard = (ws, startRow, startCol, title, valueStr, subText, theme = 'green') => {
        const bgHeader = theme === 'green' ? PALETTE.greenEmerald
            : theme === 'blue' ? PALETTE.blueBrand
            : theme === 'purple' ? PALETTE.purpleIndigo
            : PALETTE.navyHeader;

        const bgBody = theme === 'green' ? PALETTE.greenLight
            : theme === 'blue' ? PALETTE.blueLight
            : theme === 'purple' ? PALETTE.purpleLight
            : PALETTE.cardBg;

        const textValColor = theme === 'green' ? PALETTE.greenText
            : theme === 'blue' ? PALETTE.blueBrand
            : theme === 'purple' ? PALETTE.purpleText
            : PALETTE.navyDark;

        // Fila Título de Tarjeta (merge 2 columnas)
        ws.mergeCells(startRow, startCol, startRow, startCol + 1);
        const cellHeader = ws.getCell(startRow, startCol);
        cellHeader.value = title.toUpperCase();
        cellHeader.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: PALETTE.white } };
        cellHeader.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgHeader } };
        cellHeader.alignment = { vertical: 'middle', horizontal: 'center' };
        ws.getRow(startRow).height = 22;

        // Fila Valor KPI (merge 2 columnas)
        ws.mergeCells(startRow + 1, startCol, startRow + 1, startCol + 1);
        const cellVal = ws.getCell(startRow + 1, startCol);
        cellVal.value = valueStr;
        cellVal.font = { name: 'Segoe UI', size: 16, bold: true, color: { argb: textValColor } };
        cellVal.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgBody } };
        cellVal.alignment = { vertical: 'middle', horizontal: 'center' };
        ws.getRow(startRow + 1).height = 34;

        // Fila Subtítulo explicativo (merge 2 columnas)
        ws.mergeCells(startRow + 2, startCol, startRow + 2, startCol + 1);
        const cellSub = ws.getCell(startRow + 2, startCol);
        cellSub.value = subText;
        cellSub.font = { name: 'Segoe UI', size: 8.5, italic: true, color: { argb: PALETTE.textMuted } };
        cellSub.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgBody } };
        cellSub.alignment = { vertical: 'middle', horizontal: 'center' };
        ws.getRow(startRow + 2).height = 18;

        // Bordes de la tarjeta
        for (let r = startRow; r <= startRow + 2; r++) {
            for (let c = startCol; c <= startCol + 1; c++) {
                const cell = ws.getCell(r, c);
                cell.border = {
                    top: r === startRow ? { style: 'medium', color: { argb: bgHeader } } : undefined,
                    bottom: r === startRow + 2 ? { style: 'medium', color: { argb: bgHeader } } : undefined,
                    left: c === startCol ? { style: 'medium', color: { argb: bgHeader } } : undefined,
                    right: c === startCol + 1 ? { style: 'medium', color: { argb: bgHeader } } : undefined,
                };
            }
        }
    };

    // Fila 7 a 9: TARJETAS KPI (Fila 1)
    const fmtMoneda = (val) => '$ ' + Number(val || 0).toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 0 });

    createKpiCard(
        wsDashboard, 7, 2,
        'Recaudación Exigible (≥30d Post-Alta)',
        fmtMoneda(resumen.totalCobradoPeriodo),
        'Recupero real computable para incentivo (pagos ≥ 30 días del alta)',
        'green'
    );

    createKpiCard(
        wsDashboard, 7, 5,
        'Cancelaciones Totales (100%)',
        fmtMoneda(resumen.montoCanceladas),
        `${resumen.cantCanceladas || 0} pacientes con deuda completamente saldada`,
        'purple'
    );

    // Fila 11 a 13: TARJETAS KPI (Fila 2)
    createKpiCard(
        wsDashboard, 11, 2,
        'Cuotas y Pagos Parciales',
        fmtMoneda(resumen.montoCuotas),
        `${resumen.cantConPlan || 0} pacientes con cuotas de plan activo al día`,
        'blue'
    );

    createKpiCard(
        wsDashboard, 11, 5,
        'Histórico Sanatorio Recuperado',
        fmtMoneda(resumen.totalHistoricoCobrado),
        `Acumulado total histórico (${resumen.totalHistoricoCanceladasCount || 0} cuentas saldadas)`,
        'navy'
    );

    // Fila 15: Separador y Sección de Desglose
    wsDashboard.getRow(14).height = 14;

    const rowSecHeader = wsDashboard.addRow(['', 'SÍNTESIS METODOLÓGICA Y AUDITORÍA DE CARTERA', '', '', '', '', '', '']);
    wsDashboard.mergeCells(15, 2, 15, 6);
    rowSecHeader.getCell(2).font = { name: 'Segoe UI', size: 10.5, bold: true, color: { argb: PALETTE.white } };
    rowSecHeader.getCell(2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.navyHeader } };
    rowSecHeader.getCell(2).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    wsDashboard.getRow(15).height = 24;

    const addSummaryLine = (label, val, isMoney = false, note = '') => {
        const row = wsDashboard.addRow(['', label, '', '', val, note, '', '']);
        const rIdx = row.number;
        wsDashboard.mergeCells(rIdx, 2, rIdx, 4);
        wsDashboard.mergeCells(rIdx, 5, rIdx, 5);
        wsDashboard.mergeCells(rIdx, 6, rIdx, 6);

        row.getCell(2).font = { name: 'Segoe UI', size: 9.5, color: { argb: PALETTE.textDark } };
        row.getCell(2).alignment = { vertical: 'middle', horizontal: 'left' };

        row.getCell(5).font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: PALETTE.navyDark } };
        row.getCell(5).alignment = { vertical: 'middle', horizontal: 'right' };
        if (isMoney) {
            row.getCell(5).numFmt = '$ #,##0.00;($ #,##0.00);"-"';
        }

        row.getCell(6).font = { name: 'Segoe UI', size: 8.5, italic: true, color: { argb: PALETTE.textMuted } };
        row.getCell(6).alignment = { vertical: 'middle', horizontal: 'left' };

        row.height = 20;

        // Bordes suaves
        [2, 3, 4, 5, 6].forEach(col => {
            row.getCell(col).border = {
                bottom: { style: 'thin', color: { argb: PALETTE.borderLight } }
            };
        });
        return row;
    };

    addSummaryLine('Criterio Reglamentario del Incentivo:', 'Pagos ≥ 30 días post-alta', false, 'Solo se computan cobros efectuados luego de 30 días corridos del alta');
    addSummaryLine('Pacientes con recupero de deuda exigible (≥ 30d) en el período:', `${pacientesCobrados.length} pacientes`, false, 'Nómina auditada en Hoja 2');
    addSummaryLine('Monto total recuperado computable para Incentivo (≥ 30 días post-alta):', resumen.totalCobradoPeriodo || 0, true, 'Suma exacta de la Columna F en Hoja 2');
    addSummaryLine('Pagos de caja EXCLUIDOS (< 30 días post-alta o durante internación):', resumen.totalCobradoEnGracia || 0, true, 'Excluidos: pagos en internación o dentro de los 30d del alta');
    addSummaryLine('Pacientes que cancelaron el 100% de su deuda exigible:', `${resumen.cantCanceladas || 0} pacientes`, false, 'Libre deuda otorgado');
    addSummaryLine('Monto recuperado en cancelaciones totales 100% (≥ 30d):', resumen.montoCanceladas || 0, true);
    addSummaryLine('Monto cobrado por cuotas de planes y entregas parciales (≥ 30d):', resumen.montoCuotas || 0, true);
    addSummaryLine('Deuda viva remanente de los pacientes cobrados en período:', resumen.saldoDeudaPendiente || 0, true, 'Saldo pendiente de cobro');
    addSummaryLine('Total histórico cobrado registrado en la historia del Sanatorio:', resumen.totalHistoricoCobrado || 0, true);

    // Bloque de Firma y Validación de Innovación y Transformación Digital
    const signatureRow = wsDashboard.rowCount + 2;
    wsDashboard.mergeCells(signatureRow, 2, signatureRow + 2, 6);
    const sigCell = wsDashboard.getCell(signatureRow, 2);
    sigCell.value = 'SANATORIO ARGENTINO  •  INNOVACIÓN Y TRANSFORMACIÓN DIGITAL\n' +
        'Documento emitido y auditado automáticamente mediante algoritmos de trazabilidad institucional.\n' +
        'Gobernanza de Datos Médicos y Financieros — San Juan, Argentina.';
    sigCell.font = { name: 'Segoe UI', size: 8.5, italic: true, bold: false, color: { argb: PALETTE.tealBrand } };
    sigCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.tealLight } };
    sigCell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    for (let r = signatureRow; r <= signatureRow + 2; r++) {
        for (let c = 2; c <= 6; c++) {
            wsDashboard.getCell(r, c).border = {
                top: { style: 'thin', color: { argb: PALETTE.tealBrand } },
                bottom: { style: 'thin', color: { argb: PALETTE.tealBrand } },
                left: { style: 'thin', color: { argb: PALETTE.tealBrand } },
                right: { style: 'thin', color: { argb: PALETTE.tealBrand } }
            };
        }
    }

    // ─────────────────────────────────────────────────────────────
    // HOJA 2: 👥 PACIENTES COBRADOS Y PLANES VIGENTES
    // ─────────────────────────────────────────────────────────────
    const wsPacientes = wb.addWorksheet('👥 Pacientes Cobrados', {
        views: [{ showGridLines: true, state: 'frozen', ySplit: 6 }]
    });

    const colsHojaPacientes = [
        { header: 'N°', key: 'idx', width: 6 },
        { header: 'Paciente', key: 'paciente', width: 32 },
        { header: 'DNI / NHC', key: 'nhc', width: 14 },
        { header: 'Teléfono', key: 'telefono', width: 15 },
        { header: 'Obra Social / Financiador', key: 'obraSocial', width: 22 },
        { header: 'Cobrado en Período ≥30d ($)', key: 'cobradoPeriodo', width: 22 },
        { header: 'Total Cobrado Histórico ($)', key: 'cobradoHistorico', width: 20 },
        { header: 'Modalidad de Cobro', key: 'tipoCobro', width: 24 },
        { header: 'Estado Cartera', key: 'categoria', width: 18 },
        { header: 'Deuda Original ($)', key: 'deudaOriginal', width: 18 },
        { header: 'Deuda Vigente Pendiente ($)', key: 'deudaVigente', width: 20 },
        { header: 'Plan Vigente', key: 'tienePlan', width: 13 },
        { header: 'Detalle del Plan de Cuotas', key: 'detallePlan', width: 34 },
        { header: 'Saldo Remanente Plan ($)', key: 'saldoPlan', width: 20 },
        { header: 'Gestionado / Cobrado por', key: 'gestionadoPor', width: 22 },
        { header: 'Fecha Alta / Origen (DD/MM/AAAA)', key: 'fechaAlta', width: 17 },
        { header: 'Fecha Desde Cuando es Exigible +30d (DD/MM/AAAA)', key: 'fechaExigible', width: 20 },
        { header: 'Fecha Último Cobro (DD/MM/AAAA)', key: 'fechaCobro', width: 17 },
        { header: 'Inicio Gestión (DD/MM/AAAA)', key: 'fechaInicioGestion', width: 17 },
        { header: 'Condición del Cobro (Días post-alta)', key: 'condicionCobro', width: 24 },
        { header: 'Comprobante / Observaciones', key: 'observaciones', width: 36 }
    ];

    applyHeader(
        wsPacientes,
        'Nómina de Pacientes Cobrados (Deuda Exigible ≥ 30 días post-alta)',
        'Excluye pagos efectuados durante la internación o antes de cumplirse los 30 días corridos desde el alta',
        periodoLabel,
        colsHojaPacientes.length
    );

    // Fila 6: Encabezado de columnas
    const headerRowPac = wsPacientes.addRow(colsHojaPacientes.map(c => c.header));
    headerRowPac.height = 30;
    headerRowPac.eachCell((cell) => {
        cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: PALETTE.white } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.navyHeader } };
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        cell.border = {
            top: { style: 'thin', color: { argb: PALETTE.borderDark } },
            left: { style: 'thin', color: { argb: PALETTE.borderDark } },
            bottom: { style: 'medium', color: { argb: PALETTE.borderDark } },
            right: { style: 'thin', color: { argb: PALETTE.borderDark } },
        };
    });

    colsHojaPacientes.forEach((col, i) => {
        wsPacientes.getColumn(i + 1).width = col.width;
    });

    // Filas de datos
    pacientesCobrados.forEach((item, index) => {
        const row = wsPacientes.addRow([
            index + 1,
            item.nombre || 'Sin Nombre',
            item.nhc || 'S/D',
            item.telefono || 'Sin registrar',
            item.obraSocial || 'Particular / S.D.',
            item.cobradoPeriodo || 0,
            item.cobradoHistorico || 0,
            item.tipoCobro || 'Pago en curso',
            item.categoriaLabel || item.categoria || 'En Gestión',
            item.deudaOriginal || 0,
            item.deudaVigente || 0,
            item.tienePlan ? 'SÍ' : 'NO',
            item.detallePlan || 'Sin plan activo',
            item.saldoPlan || 0,
            item.gestionadoPor || 'Sistema / Sin asignar',
            item.fechaAlta || '-',
            item.fechaExigible || '-',
            item.fechaCobro || '-',
            item.fechaInicioGestion || '-',
            item.condicionCobro || 'Exigible (≥30d post-alta)',
            item.observaciones || '-'
        ]);

        row.height = 22;
        const isEven = index % 2 === 0;

        row.eachCell((cell, colNumber) => {
            cell.font = { name: 'Segoe UI', size: 9, color: { argb: PALETTE.textDark } };
            cell.border = {
                top: { style: 'thin', color: { argb: PALETTE.borderLight } },
                left: { style: 'thin', color: { argb: PALETTE.borderLight } },
                bottom: { style: 'thin', color: { argb: PALETTE.borderLight } },
                right: { style: 'thin', color: { argb: PALETTE.borderLight } },
            };

            // Fondo alternado zebra
            if (isEven) {
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.zebraBg } };
            }

            // Moneda y formato numérico (cols 6, 7, 10, 11, 14)
            if ([6, 7, 10, 11, 14].includes(colNumber)) {
                cell.numFmt = '$ #,##0.00;($ #,##0.00);"-"';
                cell.alignment = { vertical: 'middle', horizontal: 'right' };
            } else if ([1, 3, 4, 12, 16, 17, 18, 19, 20].includes(colNumber)) {
                cell.alignment = { vertical: 'middle', horizontal: 'center' };
            } else {
                cell.alignment = { vertical: 'middle', horizontal: 'left' };
            }

            // Resaltado de Cobrado en Período (Columna 6)
            if (colNumber === 6 && (item.cobradoPeriodo || 0) > 0) {
                cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: PALETTE.greenText } };
            }

            // Resaltado de Cancelación 100% (Columna 8)
            if (colNumber === 8 && (item.tipoCobro || '').includes('Cancelación')) {
                cell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: PALETTE.greenText } };
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.greenLight } };
            }

            // Paciente con Deuda 0 (Saldada) (Columna 11)
            if (colNumber === 11 && (item.deudaVigente === 0)) {
                cell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: PALETTE.greenText } };
            }

            // Resaltado de Plan Vigente (Columna 12)
            if (colNumber === 12 && item.tienePlan) {
                cell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: PALETTE.purpleText } };
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.purpleLight } };
            }

            // Resaltado de Condición del Cobro (Columna 20)
            if (colNumber === 20) {
                cell.font = { name: 'Segoe UI', size: 8.5, bold: true, color: { argb: PALETTE.greenText } };
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.greenLight } };
            }
        });
    });

    // Fila de Totales Hoja Pacientes
    const totalRowIndex = wsPacientes.rowCount + 1;
    const lastDataRow = Math.max(7, totalRowIndex - 1);
    const totalRowPac = wsPacientes.addRow([
        'TOTALES',
        `${pacientesCobrados.length} PACIENTES EXIGIBLES (≥30D POST-ALTA)`,
        '', '', '',
        { formula: `SUM(F7:F${lastDataRow})` },
        { formula: `SUM(G7:G${lastDataRow})` },
        '', '',
        { formula: `SUM(J7:J${lastDataRow})` },
        { formula: `SUM(K7:K${lastDataRow})` },
        '', '',
        { formula: `SUM(N7:N${lastDataRow})` },
        '', '', '', '', '', '', ''
    ]);
    totalRowPac.height = 26;
    totalRowPac.eachCell((cell, colNumber) => {
        cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: PALETTE.white } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.navyDark } };
        cell.border = {
            top: { style: 'medium', color: { argb: PALETTE.borderDark } },
            bottom: { style: 'double', color: { argb: PALETTE.borderDark } }
        };
        if ([6, 7, 10, 11, 14].includes(colNumber)) {
            cell.numFmt = '$ #,##0.00;($ #,##0.00);"-"';
            cell.alignment = { vertical: 'middle', horizontal: 'right' };
        } else {
            cell.alignment = { vertical: 'middle', horizontal: 'center' };
        }
    });

    // ─────────────────────────────────────────────────────────────
    // HOJA 3: 💳 MOVIMIENTOS INDIVIDUALES DE COBRO (TRANSACCIONES DE CAJA)
    // ─────────────────────────────────────────────────────────────
    const wsCaja = wb.addWorksheet('💳 Detalle de Cobros', {
        views: [{ showGridLines: true, state: 'frozen', ySplit: 6 }]
    });

    const colsHojaCaja = [
        { header: 'N°', key: 'idx', width: 6 },
        { header: 'Fecha y Hora Cobro (DD/MM/AAAA)', key: 'fecha', width: 20 },
        { header: 'Paciente', key: 'paciente', width: 32 },
        { header: 'DNI / NHC', key: 'nhc', width: 14 },
        { header: 'Fecha Alta (DD/MM/AAAA)', key: 'fechaAlta', width: 16 },
        { header: 'Fecha Exigible +30d (DD/MM/AAAA)', key: 'fechaExigible', width: 16 },
        { header: 'Condición del Cobro', key: 'condicionCobro', width: 22 },
        { header: 'Monto Percibido ($)', key: 'monto', width: 20 },
        { header: 'Concepto / Tipo Movimiento', key: 'concepto', width: 26 },
        { header: 'Canal / Medio de Pago', key: 'medio', width: 24 },
        { header: 'N° Comprobante / Ref.', key: 'comprobante', width: 22 },
        { header: 'Operador / Gestionado por', key: 'usuario', width: 24 },
        { header: 'Observaciones / Detalle', key: 'detalle', width: 42 }
    ];

    applyHeader(
        wsCaja,
        'Registro Detallado de Cobros, Cuotas y Cancelaciones Percibidas',
        'Libro cronológico de movimientos de caja con trazabilidad de exigibilidad (+30d post-alta)',
        periodoLabel,
        colsHojaCaja.length
    );

    const headerRowCaja = wsCaja.addRow(colsHojaCaja.map(c => c.header));
    headerRowCaja.height = 30;
    headerRowCaja.eachCell((cell) => {
        cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: PALETTE.white } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.greenEmerald } };
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        cell.border = {
            top: { style: 'thin', color: { argb: PALETTE.borderDark } },
            left: { style: 'thin', color: { argb: PALETTE.borderDark } },
            bottom: { style: 'medium', color: { argb: PALETTE.borderDark } },
            right: { style: 'thin', color: { argb: PALETTE.borderDark } },
        };
    });

    colsHojaCaja.forEach((col, i) => {
        wsCaja.getColumn(i + 1).width = col.width;
    });

    movimientosCaja.forEach((mov, index) => {
        const row = wsCaja.addRow([
            index + 1,
            mov.fecha || '-',
            mov.paciente || 'S/D',
            mov.nhc || 'S/D',
            mov.fechaAlta || '-',
            mov.fechaExigible || '-',
            mov.condicionCobro || 'Exigible (≥30d post-alta)',
            mov.monto || 0,
            mov.concepto || 'Cobranza',
            mov.medio || 'No especificado',
            mov.comprobante || '-',
            mov.usuario || 'Sistema',
            mov.detalle || '-'
        ]);

        row.height = 20;
        const isEven = index % 2 === 0;

        row.eachCell((cell, colNumber) => {
            cell.font = { name: 'Segoe UI', size: 9, color: { argb: PALETTE.textDark } };
            cell.border = {
                top: { style: 'thin', color: { argb: PALETTE.borderLight } },
                left: { style: 'thin', color: { argb: PALETTE.borderLight } },
                bottom: { style: 'thin', color: { argb: PALETTE.borderLight } },
                right: { style: 'thin', color: { argb: PALETTE.borderLight } },
            };

            if (isEven) {
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.zebraBg } };
            }

            if (colNumber === 8) {
                cell.numFmt = '$ #,##0.00;($ #,##0.00);"-"';
                cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: PALETTE.greenText } };
                cell.alignment = { vertical: 'middle', horizontal: 'right' };
            } else if ([1, 2, 4, 5, 6, 7, 11].includes(colNumber)) {
                cell.alignment = { vertical: 'middle', horizontal: 'center' };
            } else {
                cell.alignment = { vertical: 'middle', horizontal: 'left' };
            }
        });
    });

    // Fila Totales Hoja Caja
    const totalRow2Index = wsCaja.rowCount + 1;
    const lastCajaRow = Math.max(7, totalRow2Index - 1);
    const totalRowCaja = wsCaja.addRow([
        'TOTALES',
        `${movimientosCaja.length} MOVIMIENTOS`,
        '', '', '', '', '',
        { formula: `SUM(H7:H${lastCajaRow})` },
        '', '', '', '', ''
    ]);
    totalRowCaja.height = 26;
    totalRowCaja.eachCell((cell, colNumber) => {
        cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: PALETTE.white } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.navyDark } };
        cell.border = {
            top: { style: 'medium', color: { argb: PALETTE.borderDark } },
            bottom: { style: 'double', color: { argb: PALETTE.borderDark } }
        };
        if (colNumber === 8) {
            cell.numFmt = '$ #,##0.00;($ #,##0.00);"-"';
            cell.alignment = { vertical: 'middle', horizontal: 'right' };
        } else {
            cell.alignment = { vertical: 'middle', horizontal: 'center' };
        }
    });

    // ─────────────────────────────────────────────────────────────
    // DESCARGA EN NAVEGADOR
    // ─────────────────────────────────────────────────────────────
    const cleanPeriod = (periodoLabel || 'Periodo')
        .replace(/[^a-zA-Z0-9]/g, '_')
        .replace(/_+/g, '_');
    const fechaHoy = new Date().toISOString().split('T')[0];
    const fileName = `Informe_Cobranzas_Innovacion_Sanatorio_Argentino_${cleanPeriod}_${fechaHoy}.xlsx`;

    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    });
    const url = window.URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.URL.revokeObjectURL(url);

    return fileName;
}

/**
 * Genera el Excel Institucional del Listado de Deudas (incluyendo etiqueta "Error de Recepción",
 * responsable de alta, montos detallados y pie corporativo de Innovación y Transformación Digital).
 */
export async function generarExcelListadoDeudas({
    deudores = [],
    responsablesMap = {},
    categoriasMap = {},
    soloErrorRecepcion = false,
    filtroLabel = 'Todos los registros',
}) {
    const ExcelJS = await loadExcelJS();
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Innovación y Transformación Digital - Sanatorio Argentino';
    wb.lastModifiedBy = 'Sector Innovación y Transformación Digital';
    wb.created = new Date();
    wb.modified = new Date();

    const ws = wb.addWorksheet(soloErrorRecepcion ? 'Error de Recepción' : 'Deudas Pacientes', {
        views: [{ showGridLines: true, state: 'frozen', ySplit: 6 }]
    });

    const cols = [
        { header: 'N°', key: 'idx', width: 6 },
        { header: 'Paciente', key: 'paciente', width: 32 },
        { header: 'NHC / DNI', key: 'nhc', width: 15 },
        { header: 'Teléfono', key: 'telefono', width: 16 },
        { header: 'Error de Recepción', key: 'error_recepcion', width: 19 },
        { header: 'Detalle Error Recepción', key: 'error_detalle', width: 32 },
        { header: 'Marcado Por', key: 'error_por', width: 18 },
        { header: 'Fecha Marca Error', key: 'error_fecha', width: 16 },
        { header: 'Responsable (Alta)', key: 'responsable', width: 22 },
        { header: 'Categoría', key: 'categoria', width: 22 },
        { header: 'Cobertura', key: 'cobertura', width: 24 },
        { header: 'Deuda Facturada SALUS ($)', key: 'deuda_salus', width: 22 },
        { header: 'Pagos a Cuenta / Cuotas ($)', key: 'cobrado_virtual', width: 22 },
        { header: 'Saldo Pendiente Real ($)', key: 'saldo_pendiente', width: 22 },
        { header: 'Cobros Caja SALUS ($)', key: 'total_cobros', width: 20 },
        { header: 'Notas Crédito ($)', key: 'notas_credito', width: 18 },
        { header: 'Facturas', key: 'facturas', width: 10 },
        { header: 'Última Factura', key: 'ultima_factura', width: 15 },
        { header: 'Último Contacto', key: 'ultimo_contacto', width: 15 },
    ];
    ws.columns = cols.map(c => ({ key: c.key, width: c.width }));

    const reportTitle = soloErrorRecepcion
        ? 'REPORTE DE DEUDAS CON ERROR DE RECEPCIÓN'
        : 'NÓMINA DE DEUDAS DE PACIENTES — AUDITORÍA DE GESTIÓN';
    applyHeader(ws, reportTitle, `Registros exportados: ${deudores.length}`, filtroLabel, cols.length);

    // Fila 6: Cabeceras de tabla
    const headerRow = ws.getRow(6);
    headerRow.height = 28;
    cols.forEach((c, idx) => {
        const cell = headerRow.getCell(idx + 1);
        cell.value = c.header;
        cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: PALETTE.white } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.navyHeader } };
        cell.alignment = { vertical: 'middle', horizontal: idx >= 11 && idx <= 16 ? 'right' : 'center', wrapText: true };
        cell.border = {
            top: { style: 'thin', color: { argb: PALETTE.navyDark } },
            bottom: { style: 'medium', color: { argb: PALETTE.tealBrand } },
            left: { style: 'thin', color: { argb: PALETTE.borderDark } },
            right: { style: 'thin', color: { argb: PALETTE.borderDark } },
        };
    });

    ws.autoFilter = {
        from: { row: 6, column: 1 },
        to: { row: 6, column: cols.length },
    };

    const moneyCols = new Set([12, 13, 14, 15, 16]);
    const centerCols = new Set([1, 3, 4, 5, 8, 17, 18, 19]);

    let sumDeudaSalus = 0;
    let sumCobradoVirtual = 0;
    let sumSaldoPendiente = 0;
    let sumCobrosCaja = 0;
    let sumNotasCredito = 0;
    let sumFacturas = 0;
    let countErrorRecepcion = 0;

    deudores.forEach((d, idx) => {
        const cat = categoriasMap[d.categoria] || { label: d.categoria || 'Sin gestionar' };
        const deudaSalus = Number(d.deuda_salus ?? d.deuda_total) || 0;
        const cobradoVirtual = Number(d.cobrado_virtual || 0);
        const isCanc = d.categoria === 'deuda_cancelada' || d.categoria === 'descuento_liquidacion';
        const saldoPendiente = isCanc ? 0 : (Number(d.saldo_pendiente ?? d.deuda_total) || 0);
        const totalCobros = Number(d.total_cobros) || 0;
        const notasCredito = Number(d.total_notas_credito) || 0;
        const cantFacturas = Number(d.cantidad_facturas) || 0;
        const isErrRec = Boolean(d.error_recepcion);
        const rInfo = responsablesMap?.[d.nombre];
        const responsableTxt = rInfo
            ? (typeof rInfo === 'string' ? rInfo : (rInfo.responsable || rInfo.nombre || rInfo.usuario || ''))
            : '';

        sumDeudaSalus += deudaSalus;
        sumCobradoVirtual += cobradoVirtual;
        sumSaldoPendiente += saldoPendiente;
        sumCobrosCaja += totalCobros;
        sumNotasCredito += notasCredito;
        sumFacturas += cantFacturas;
        if (isErrRec) countErrorRecepcion++;

        const row = ws.addRow({
            idx: idx + 1,
            paciente: d.nombre || '',
            nhc: d.nhc || d.dni || '',
            telefono: d.telefono || '',
            error_recepcion: isErrRec ? 'SÍ' : 'No',
            error_detalle: d.error_recepcion_detalle || '',
            error_por: d.error_recepcion_por || '',
            error_fecha: d.error_recepcion_at ? new Date(d.error_recepcion_at).toLocaleDateString('es-AR') : '',
            responsable: responsableTxt || '—',
            categoria: cat.label || d.categoria || '',
            cobertura: d.obra_social || 'Sin datos',
            deuda_salus: deudaSalus,
            cobrado_virtual: cobradoVirtual,
            saldo_pendiente: saldoPendiente,
            total_cobros: totalCobros,
            notas_credito: notasCredito,
            facturas: cantFacturas,
            ultima_factura: d.fecha_ultima_factura ? new Date(d.fecha_ultima_factura).toLocaleDateString('es-AR') : '',
            ultimo_contacto: d.ultimo_contacto_at ? new Date(d.ultimo_contacto_at).toLocaleDateString('es-AR') : '',
        });

        row.height = 21;
        const isZebra = idx % 2 === 1;
        row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
            cell.font = { name: 'Segoe UI', size: 9, color: { argb: PALETTE.textDark } };
            cell.fill = {
                type: 'pattern',
                pattern: 'solid',
                fgColor: { argb: isZebra ? PALETTE.zebraBg : PALETTE.white },
            };
            cell.border = {
                top: { style: 'thin', color: { argb: PALETTE.borderLight } },
                bottom: { style: 'thin', color: { argb: PALETTE.borderLight } },
                left: { style: 'thin', color: { argb: PALETTE.borderLight } },
                right: { style: 'thin', color: { argb: PALETTE.borderLight } },
            };
            if (moneyCols.has(colNumber)) {
                cell.numFmt = '$ #,##0.00;($ #,##0.00);"-"';
                cell.alignment = { vertical: 'middle', horizontal: 'right' };
            } else if (centerCols.has(colNumber)) {
                cell.alignment = { vertical: 'middle', horizontal: 'center' };
            } else {
                cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: colNumber === 6 };
            }

            // Resaltar visualmente la etiqueta Error de Recepción = SÍ
            if (colNumber === 5 && isErrRec) {
                cell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: 'FFBE123C' } };
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFE4E6' } };
            }
            if (colNumber === 14 && saldoPendiente > 0) {
                cell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: 'FFB45309' } };
            }
        });
    });

    // Fila de Totales
    const totalRow = ws.addRow({
        idx: '',
        paciente: `TOTALES (${deudores.length} registros · ${countErrorRecepcion} Error de Recepción)`,
        nhc: '',
        telefono: '',
        error_recepcion: `${countErrorRecepcion} SÍ`,
        error_detalle: '',
        error_por: '',
        error_fecha: '',
        responsable: '',
        categoria: '',
        cobertura: '',
        deuda_salus: sumDeudaSalus,
        cobrado_virtual: sumCobradoVirtual,
        saldo_pendiente: sumSaldoPendiente,
        total_cobros: sumCobrosCaja,
        notas_credito: sumNotasCredito,
        facturas: sumFacturas,
        ultima_factura: '',
        ultimo_contacto: '',
    });
    totalRow.height = 25;
    totalRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: PALETTE.white } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.navyDark } };
        cell.border = {
            top: { style: 'medium', color: { argb: PALETTE.tealBrand } },
            bottom: { style: 'double', color: { argb: PALETTE.navyDark } },
        };
        if (moneyCols.has(colNumber)) {
            cell.numFmt = '$ #,##0.00;($ #,##0.00);"-"';
            cell.alignment = { vertical: 'middle', horizontal: 'right' };
        } else if (colNumber === 2) {
            cell.alignment = { vertical: 'middle', horizontal: 'left' };
        } else {
            cell.alignment = { vertical: 'middle', horizontal: 'center' };
        }
    });

    // Pie Institucional Oficial: Innovación y Transformación Digital
    const sigRow = ws.rowCount + 2;
    ws.mergeCells(sigRow, 1, sigRow + 2, cols.length);
    const sigCell = ws.getCell(sigRow, 1);
    sigCell.value =
        'SANATORIO ARGENTINO  •  INNOVACIÓN Y TRANSFORMACIÓN DIGITAL\n' +
        'Documento emitido y auditado automáticamente desde el Sistema de Gestión de Deudas.\n' +
        'Gobernanza de Datos Médicos y Financieros — San Juan, Argentina.';
    sigCell.font = { name: 'Segoe UI', size: 8.5, italic: true, color: { argb: PALETTE.tealBrand } };
    sigCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.tealLight } };
    sigCell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    for (let r = sigRow; r <= sigRow + 2; r++) {
        ws.getRow(r).height = 17;
        for (let c = 1; c <= cols.length; c++) {
            ws.getCell(r, c).border = {
                top: { style: r === sigRow ? 'thin' : undefined, color: { argb: PALETTE.tealBrand } },
                bottom: { style: r === sigRow + 2 ? 'thin' : undefined, color: { argb: PALETTE.tealBrand } },
                left: { style: c === 1 ? 'thin' : undefined, color: { argb: PALETTE.tealBrand } },
                right: { style: c === cols.length ? 'thin' : undefined, color: { argb: PALETTE.tealBrand } },
            };
        }
    }

    const fechaHoy = new Date().toISOString().split('T')[0];
    const fileName = soloErrorRecepcion
        ? `Deudas_Error_Recepcion_Sanatorio_Argentino_${fechaHoy}.xlsx`
        : `Deudas_Pacientes_Sanatorio_Argentino_${fechaHoy}.xlsx`;

    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = window.URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.URL.revokeObjectURL(url);

    return fileName;
}

/**
 * Genera el Excel Institucional del Listado de Deudas (incluyendo etiqueta "Error de Recepción",
 * responsable de alta, montos detallados y pie corporativo de Innovación y Transformación Digital).
 */
export async function generarExcelListadoDeudas({
    deudores = [],
    responsablesMap = {},
    categoriasMap = {},
    soloErrorRecepcion = false,
    filtroLabel = 'Todos los registros',
}) {
    const ExcelJS = await loadExcelJS();
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Innovación y Transformación Digital - Sanatorio Argentino';
    wb.lastModifiedBy = 'Sector Innovación y Transformación Digital';
    wb.created = new Date();
    wb.modified = new Date();

    const ws = wb.addWorksheet(soloErrorRecepcion ? 'Error de Recepción' : 'Deudas Pacientes', {
        views: [{ showGridLines: true, state: 'frozen', ySplit: 6 }]
    });

    const cols = [
        { header: 'N°', key: 'idx', width: 6 },
        { header: 'Paciente', key: 'paciente', width: 32 },
        { header: 'NHC / DNI', key: 'nhc', width: 15 },
        { header: 'Teléfono', key: 'telefono', width: 16 },
        { header: 'Error de Recepción', key: 'error_recepcion', width: 19 },
        { header: 'Detalle Error Recepción', key: 'error_detalle', width: 32 },
        { header: 'Marcado Por', key: 'error_por', width: 18 },
        { header: 'Fecha Marca Error', key: 'error_fecha', width: 16 },
        { header: 'Responsable (Alta)', key: 'responsable', width: 22 },
        { header: 'Categoría', key: 'categoria', width: 22 },
        { header: 'Cobertura', key: 'cobertura', width: 24 },
        { header: 'Deuda Facturada SALUS ($)', key: 'deuda_salus', width: 22 },
        { header: 'Pagos a Cuenta / Cuotas ($)', key: 'cobrado_virtual', width: 22 },
        { header: 'Saldo Pendiente Real ($)', key: 'saldo_pendiente', width: 22 },
        { header: 'Cobros Caja SALUS ($)', key: 'total_cobros', width: 20 },
        { header: 'Notas Crédito ($)', key: 'notas_credito', width: 18 },
        { header: 'Facturas', key: 'facturas', width: 10 },
        { header: 'Última Factura', key: 'ultima_factura', width: 15 },
        { header: 'Último Contacto', key: 'ultimo_contacto', width: 15 },
    ];
    ws.columns = cols.map(c => ({ key: c.key, width: c.width }));

    const reportTitle = soloErrorRecepcion
        ? 'REPORTE DE DEUDAS CON ERROR DE RECEPCIÓN'
        : 'NÓMINA DE DEUDAS DE PACIENTES — AUDITORÍA DE GESTIÓN';
    applyHeader(ws, reportTitle, `Registros exportados: ${deudores.length}`, filtroLabel, cols.length);

    // Fila 6: Cabeceras de tabla
    const headerRow = ws.getRow(6);
    headerRow.height = 28;
    cols.forEach((c, idx) => {
        const cell = headerRow.getCell(idx + 1);
        cell.value = c.header;
        cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: PALETTE.white } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.navyHeader } };
        cell.alignment = { vertical: 'middle', horizontal: idx >= 11 && idx <= 16 ? 'right' : 'center', wrapText: true };
        cell.border = {
            top: { style: 'thin', color: { argb: PALETTE.navyDark } },
            bottom: { style: 'medium', color: { argb: PALETTE.tealBrand } },
            left: { style: 'thin', color: { argb: PALETTE.borderDark } },
            right: { style: 'thin', color: { argb: PALETTE.borderDark } },
        };
    });

    ws.autoFilter = {
        from: { row: 6, column: 1 },
        to: { row: 6, column: cols.length },
    };

    const moneyCols = new Set([12, 13, 14, 15, 16]);
    const centerCols = new Set([1, 3, 4, 5, 8, 17, 18, 19]);

    let sumDeudaSalus = 0;
    let sumCobradoVirtual = 0;
    let sumSaldoPendiente = 0;
    let sumCobrosCaja = 0;
    let sumNotasCredito = 0;
    let sumFacturas = 0;
    let countErrorRecepcion = 0;

    deudores.forEach((d, idx) => {
        const cat = categoriasMap[d.categoria] || { label: d.categoria || 'Sin gestionar' };
        const deudaSalus = Number(d.deuda_salus ?? d.deuda_total) || 0;
        const cobradoVirtual = Number(d.cobrado_virtual || 0);
        const isCanc = d.categoria === 'deuda_cancelada' || d.categoria === 'descuento_liquidacion';
        const saldoPendiente = isCanc ? 0 : (Number(d.saldo_pendiente ?? d.deuda_total) || 0);
        const totalCobros = Number(d.total_cobros) || 0;
        const notasCredito = Number(d.total_notas_credito) || 0;
        const cantFacturas = Number(d.cantidad_facturas) || 0;
        const isErrRec = Boolean(d.error_recepcion);
        const rInfo = responsablesMap?.[d.nombre];
        const responsableTxt = rInfo
            ? (typeof rInfo === 'string' ? rInfo : (rInfo.responsable || rInfo.nombre || rInfo.usuario || ''))
            : '';

        sumDeudaSalus += deudaSalus;
        sumCobradoVirtual += cobradoVirtual;
        sumSaldoPendiente += saldoPendiente;
        sumCobrosCaja += totalCobros;
        sumNotasCredito += notasCredito;
        sumFacturas += cantFacturas;
        if (isErrRec) countErrorRecepcion++;

        const row = ws.addRow({
            idx: idx + 1,
            paciente: d.nombre || '',
            nhc: d.nhc || d.dni || '',
            telefono: d.telefono || '',
            error_recepcion: isErrRec ? 'SÍ' : 'No',
            error_detalle: d.error_recepcion_detalle || '',
            error_por: d.error_recepcion_por || '',
            error_fecha: d.error_recepcion_at ? new Date(d.error_recepcion_at).toLocaleDateString('es-AR') : '',
            responsable: responsableTxt || '—',
            categoria: cat.label || d.categoria || '',
            cobertura: d.obra_social || 'Sin datos',
            deuda_salus: deudaSalus,
            cobrado_virtual: cobradoVirtual,
            saldo_pendiente: saldoPendiente,
            total_cobros: totalCobros,
            notas_credito: notasCredito,
            facturas: cantFacturas,
            ultima_factura: d.fecha_ultima_factura ? new Date(d.fecha_ultima_factura).toLocaleDateString('es-AR') : '',
            ultimo_contacto: d.ultimo_contacto_at ? new Date(d.ultimo_contacto_at).toLocaleDateString('es-AR') : '',
        });

        row.height = 21;
        const isZebra = idx % 2 === 1;
        row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
            cell.font = { name: 'Segoe UI', size: 9, color: { argb: PALETTE.textDark } };
            cell.fill = {
                type: 'pattern',
                pattern: 'solid',
                fgColor: { argb: isZebra ? PALETTE.zebraBg : PALETTE.white },
            };
            cell.border = {
                top: { style: 'thin', color: { argb: PALETTE.borderLight } },
                bottom: { style: 'thin', color: { argb: PALETTE.borderLight } },
                left: { style: 'thin', color: { argb: PALETTE.borderLight } },
                right: { style: 'thin', color: { argb: PALETTE.borderLight } },
            };
            if (moneyCols.has(colNumber)) {
                cell.numFmt = '$ #,##0.00;($ #,##0.00);"-"';
                cell.alignment = { vertical: 'middle', horizontal: 'right' };
            } else if (centerCols.has(colNumber)) {
                cell.alignment = { vertical: 'middle', horizontal: 'center' };
            } else {
                cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: colNumber === 6 };
            }

            // Resaltar visualmente la etiqueta Error de Recepción = SÍ
            if (colNumber === 5 && isErrRec) {
                cell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: 'FFBE123C' } };
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFE4E6' } };
            }
            if (colNumber === 14 && saldoPendiente > 0) {
                cell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: 'FFB45309' } };
            }
        });
    });

    // Fila de Totales
    const totalRow = ws.addRow({
        idx: '',
        paciente: `TOTALES (${deudores.length} registros · ${countErrorRecepcion} Error de Recepción)`,
        nhc: '',
        telefono: '',
        error_recepcion: `${countErrorRecepcion} SÍ`,
        error_detalle: '',
        error_por: '',
        error_fecha: '',
        responsable: '',
        categoria: '',
        cobertura: '',
        deuda_salus: sumDeudaSalus,
        cobrado_virtual: sumCobradoVirtual,
        saldo_pendiente: sumSaldoPendiente,
        total_cobros: sumCobrosCaja,
        notas_credito: sumNotasCredito,
        facturas: sumFacturas,
        ultima_factura: '',
        ultimo_contacto: '',
    });
    totalRow.height = 25;
    totalRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: PALETTE.white } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.navyDark } };
        cell.border = {
            top: { style: 'medium', color: { argb: PALETTE.tealBrand } },
            bottom: { style: 'double', color: { argb: PALETTE.navyDark } },
        };
        if (moneyCols.has(colNumber)) {
            cell.numFmt = '$ #,##0.00;($ #,##0.00);"-"';
            cell.alignment = { vertical: 'middle', horizontal: 'right' };
        } else if (colNumber === 2) {
            cell.alignment = { vertical: 'middle', horizontal: 'left' };
        } else {
            cell.alignment = { vertical: 'middle', horizontal: 'center' };
        }
    });

    // Pie Institucional Oficial: Innovación y Transformación Digital
    const sigRow = ws.rowCount + 2;
    ws.mergeCells(sigRow, 1, sigRow + 2, cols.length);
    const sigCell = ws.getCell(sigRow, 1);
    sigCell.value =
        'SANATORIO ARGENTINO  •  INNOVACIÓN Y TRANSFORMACIÓN DIGITAL\n' +
        'Documento emitido y auditado automáticamente desde el Sistema de Gestión de Deudas.\n' +
        'Gobernanza de Datos Médicos y Financieros — San Juan, Argentina.';
    sigCell.font = { name: 'Segoe UI', size: 8.5, italic: true, color: { argb: PALETTE.tealBrand } };
    sigCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.tealLight } };
    sigCell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    for (let r = sigRow; r <= sigRow + 2; r++) {
        ws.getRow(r).height = 17;
        for (let c = 1; c <= cols.length; c++) {
            ws.getCell(r, c).border = {
                top: { style: r === sigRow ? 'thin' : undefined, color: { argb: PALETTE.tealBrand } },
                bottom: { style: r === sigRow + 2 ? 'thin' : undefined, color: { argb: PALETTE.tealBrand } },
                left: { style: c === 1 ? 'thin' : undefined, color: { argb: PALETTE.tealBrand } },
                right: { style: c === cols.length ? 'thin' : undefined, color: { argb: PALETTE.tealBrand } },
            };
        }
    }

    const fechaHoy = new Date().toISOString().split('T')[0];
    const fileName = soloErrorRecepcion
        ? `Deudas_Error_Recepcion_Sanatorio_Argentino_${fechaHoy}.xlsx`
        : `Deudas_Pacientes_Sanatorio_Argentino_${fechaHoy}.xlsx`;

    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = window.URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.URL.revokeObjectURL(url);

    return fileName;
}

/**
 * Genera el libro Excel oficial de Cartera de Deuda Activa Pendiente (conciliado SALUS - Pagos a Cuenta / Cuotas)
 */
export async function generarExcelDeudaActiva({
    periodoLabel = 'Corte Actual',
    pacientesActivos = [],
    resumen = {}
}) {
    const ExcelJS = await loadExcelJS();
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Innovación y Transformación Digital - Sanatorio Argentino';
    wb.lastModifiedBy = 'Sector Innovación y Transformación Digital';
    wb.created = new Date();
    wb.modified = new Date();

    const fmtMoneda = (val) => '$ ' + Number(val || 0).toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 0 });

    // ─────────────────────────────────────────────────────────────
    // HOJA 1: 📊 RESUMEN DEUDA ACTIVA & CONCILIACIÓN SALUS
    // ─────────────────────────────────────────────────────────────
    const wsResumen = wb.addWorksheet('📊 Resumen Deuda Activa', {
        views: [{ showGridLines: true }]
    });

    applyHeader(
        wsResumen,
        'Auditoría de Cartera de Deuda Activa Pendiente (Conciliación SALUS vs. Cobros Parciales)',
        'Estado de Pasivo Vivo Exigible (≥30d post-alta) y en Período de Gracia (<30d post-alta)',
        periodoLabel,
        8
    );

    wsResumen.getColumn(1).width = 4;
    wsResumen.getColumn(2).width = 26;
    wsResumen.getColumn(3).width = 22;
    wsResumen.getColumn(4).width = 4;
    wsResumen.getColumn(5).width = 26;
    wsResumen.getColumn(6).width = 22;
    wsResumen.getColumn(7).width = 4;
    wsResumen.getColumn(8).width = 26;

    const createKpiCard = (ws, startRow, startCol, title, valueStr, subText, theme = 'amber') => {
        const bgHeader = theme === 'amber' ? PALETTE.amberGold
            : theme === 'green' ? PALETTE.greenEmerald
            : theme === 'blue' ? PALETTE.blueBrand
            : theme === 'purple' ? PALETTE.purpleIndigo
            : PALETTE.navyHeader;

        const bgBody = theme === 'amber' ? PALETTE.amberLight
            : theme === 'green' ? PALETTE.greenLight
            : theme === 'blue' ? PALETTE.blueLight
            : theme === 'purple' ? PALETTE.purpleLight
            : PALETTE.cardBg;

        const textValColor = theme === 'amber' ? 'FFB45309'
            : theme === 'green' ? PALETTE.greenText
            : theme === 'blue' ? PALETTE.blueBrand
            : theme === 'purple' ? PALETTE.purpleText
            : PALETTE.navyDark;

        ws.mergeCells(startRow, startCol, startRow, startCol + 1);
        const cellHeader = ws.getCell(startRow, startCol);
        cellHeader.value = title.toUpperCase();
        cellHeader.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: PALETTE.white } };
        cellHeader.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgHeader } };
        cellHeader.alignment = { vertical: 'middle', horizontal: 'center' };
        ws.getRow(startRow).height = 22;

        ws.mergeCells(startRow + 1, startCol, startRow + 1, startCol + 1);
        const cellVal = ws.getCell(startRow + 1, startCol);
        cellVal.value = valueStr;
        cellVal.font = { name: 'Segoe UI', size: 16, bold: true, color: { argb: textValColor } };
        cellVal.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgBody } };
        cellVal.alignment = { vertical: 'middle', horizontal: 'center' };
        ws.getRow(startRow + 1).height = 34;

        ws.mergeCells(startRow + 2, startCol, startRow + 2, startCol + 1);
        const cellSub = ws.getCell(startRow + 2, startCol);
        cellSub.value = subText;
        cellSub.font = { name: 'Segoe UI', size: 8.5, italic: true, color: { argb: PALETTE.textMuted } };
        cellSub.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgBody } };
        cellSub.alignment = { vertical: 'middle', horizontal: 'center' };
        ws.getRow(startRow + 2).height = 18;

        for (let r = startRow; r <= startRow + 2; r++) {
            for (let c = startCol; c <= startCol + 1; c++) {
                const cell = ws.getCell(r, c);
                cell.border = {
                    top: r === startRow ? { style: 'medium', color: { argb: bgHeader } } : undefined,
                    bottom: r === startRow + 2 ? { style: 'medium', color: { argb: bgHeader } } : undefined,
                    left: c === startCol ? { style: 'medium', color: { argb: bgHeader } } : undefined,
                    right: c === startCol + 1 ? { style: 'medium', color: { argb: bgHeader } } : undefined,
                };
            }
        }
    };

    createKpiCard(
        wsResumen, 7, 2,
        'Saldo Pendiente Activo Real',
        fmtMoneda(resumen.totalDeudaActiva),
        `${pacientesActivos.length} pacientes activos con saldo pendiente de cobro`,
        'amber'
    );

    createKpiCard(
        wsResumen, 7, 5,
        'Deuda Exigible (≥30d Post-Alta)',
        fmtMoneda(resumen.totalDeudaExigible),
        `${resumen.countPacientesExigibles || 0} pacientes superaron los 30 días desde el alta`,
        'purple'
    );

    createKpiCard(
        wsResumen, 11, 2,
        'En Período de Gracia (<30d Post-Alta)',
        fmtMoneda(resumen.totalDeudaEnGracia),
        `${resumen.countPacientesEnGracia || 0} pacientes dentro de los 30 días posteriores al alta`,
        'blue'
    );

    createKpiCard(
        wsResumen, 11, 5,
        'Pagos a Cuenta / Cuotas Descontadas',
        fmtMoneda(resumen.totalPagosACuentaActivos),
        `Descontado de ${fmtMoneda(resumen.totalDeudaBrutaSalus)} facturado bruto en SALUS`,
        'green'
    );

    wsResumen.getRow(14).height = 14;

    const rowSecHeader = wsResumen.addRow(['', 'CONCILIACIÓN DE CARTERA ACTIVA (FACTURACIÓN SALUS VS. SALDO REAL PENDIENTE)', '', '', '', '', '', '']);
    wsResumen.mergeCells(15, 2, 15, 6);
    rowSecHeader.getCell(2).font = { name: 'Segoe UI', size: 10.5, bold: true, color: { argb: PALETTE.white } };
    rowSecHeader.getCell(2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.navyHeader } };
    rowSecHeader.getCell(2).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    wsResumen.getRow(15).height = 24;

    const addSummaryLine = (label, val, isMoney = false, note = '') => {
        const row = wsResumen.addRow(['', label, '', '', val, note, '', '']);
        const rIdx = row.number;
        wsResumen.mergeCells(rIdx, 2, rIdx, 4);
        wsResumen.mergeCells(rIdx, 5, rIdx, 5);
        wsResumen.mergeCells(rIdx, 6, rIdx, 6);

        row.getCell(2).font = { name: 'Segoe UI', size: 9.5, color: { argb: PALETTE.textDark } };
        row.getCell(2).alignment = { vertical: 'middle', horizontal: 'left' };

        row.getCell(5).font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: PALETTE.navyDark } };
        row.getCell(5).alignment = { vertical: 'middle', horizontal: 'right' };
        if (isMoney) {
            row.getCell(5).numFmt = '$ #,##0.00;($ #,##0.00);"-"';
        }

        row.getCell(6).font = { name: 'Segoe UI', size: 8.5, italic: true, color: { argb: PALETTE.textMuted } };
        row.getCell(6).alignment = { vertical: 'middle', horizontal: 'left' };
        row.height = 20;

        [2, 3, 4, 5, 6].forEach(col => {
            row.getCell(col).border = {
                bottom: { style: 'thin', color: { argb: PALETTE.borderLight } }
            };
        });
        return row;
    };

    addSummaryLine('1. Deuda Facturada Bruta en SALUS (Pacientes Activos):', resumen.totalDeudaBrutaSalus || 0, true, 'Suma de facturas pendientes en SALUS antes de descontar entregas/cuotas');
    addSummaryLine('2. Menos: Pagos Parciales / Cuotas Pagadas (Cobrado Virtual):', -(resumen.totalPagosACuentaActivos || 0), true, 'Cuotas y entregas a cuenta registradas que SALUS mantiene abiertas hasta fin del plan');
    addSummaryLine('3. SALDO PENDIENTE ACTIVO REAL (1 - 2):', resumen.totalDeudaActiva || 0, true, 'Suma exacta de la Columna N en Hoja 2 ( coincide 100% con el KPI del Tablero )');
    addSummaryLine('   • Deuda Exigible (≥ 30 días corridos desde el alta):', resumen.totalDeudaExigible || 0, true, `${resumen.countPacientesExigibles || 0} pacientes en mora exigible`);
    addSummaryLine('   • Deuda en Período de Gracia (< 30 días desde el alta):', resumen.totalDeudaEnGracia || 0, true, `${resumen.countPacientesEnGracia || 0} pacientes dentro de los 30 días del alta`);

    if (Array.isArray(resumen.porCategoria) && resumen.porCategoria.length > 0) {
        wsResumen.addRow([]);
        const rowCatHeader = wsResumen.addRow(['', 'DESGLOSE DE DEUDA ACTIVA POR CATEGORÍA DE GESTIÓN', '', '', '', '', '', '']);
        const rCatIdx = rowCatHeader.number;
        wsResumen.mergeCells(rCatIdx, 2, rCatIdx, 6);
        rowCatHeader.getCell(2).font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: PALETTE.white } };
        rowCatHeader.getCell(2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.blueBrand } };
        rowCatHeader.getCell(2).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
        wsResumen.getRow(rCatIdx).height = 22;

        resumen.porCategoria.forEach(cat => {
            addSummaryLine(
                `Categoría: ${cat.label}`,
                cat.saldoPendiente || 0,
                true,
                `${cat.count} pacientes · Facturado SALUS: ${fmtMoneda(cat.deudaSalus)} · A cuenta: ${fmtMoneda(cat.cobradoVirtual)}`
            );
        });
    }

    // ─────────────────────────────────────────────────────────────
    // HOJA 2: 📋 NÓMINA DETALLADA DE DEUDA ACTIVA PENDIENTE
    // ─────────────────────────────────────────────────────────────
    const wsNomina = wb.addWorksheet('📋 Nómina Deuda Activa', {
        views: [{ showGridLines: true, state: 'frozen', ySplit: 6 }]
    });

    const colsNomina = [
        { header: 'N°', key: 'idx', width: 6 },
        { header: 'Paciente', key: 'nombre', width: 32 },
        { header: 'NHC', key: 'nhc', width: 12 },
        { header: 'DNI', key: 'dni', width: 13 },
        { header: 'Teléfono', key: 'telefono', width: 15 },
        { header: 'Obra Social / Financiador', key: 'obraSocial', width: 22 },
        { header: 'Categoría de Gestión', key: 'categoriaLabel', width: 18 },
        { header: 'Fecha Alta / Origen (DD/MM/AAAA)', key: 'fechaAlta', width: 17 },
        { header: 'Fecha Exigible +30d (DD/MM/AAAA)', key: 'fechaExigible', width: 18 },
        { header: 'Días Post-Alta', key: 'diasPostAlta', width: 13 },
        { header: 'Condición (Regla 30 Días)', key: 'condicionDeuda', width: 24 },
        { header: 'Deuda Facturada SALUS ($)', key: 'deudaSalus', width: 20 },
        { header: 'Pagos a Cuenta / Cuotas Pagadas ($)', key: 'cobradoVirtual', width: 22 },
        { header: 'Saldo Pendiente Real ($)', key: 'saldoPendiente', width: 22 },
        { header: 'Plan de Pago', key: 'tienePlan', width: 13 },
        { header: 'Detalle Plan de Cuotas', key: 'detallePlan', width: 34 },
        { header: 'Cant. Facturas', key: 'cantidadFacturas', width: 13 },
        { header: 'Último Contacto', key: 'ultimoContacto', width: 17 },
        { header: 'Verificación Depósitos Post-Factura (Fecha Dep. > Fecha Fact.)', key: 'verificacionDepositos', width: 52 }
    ];

    applyHeader(
        wsNomina,
        'Nómina Completa de Pacientes con Deuda Activa Pendiente',
        'Incluye desglose por paciente entre Deuda Facturada SALUS, Pagos a Cuenta / Cuotas y Saldo Pendiente Real',
        periodoLabel,
        colsNomina.length
    );

    const headerRowNom = wsNomina.addRow(colsNomina.map(c => c.header));
    headerRowNom.height = 30;
    headerRowNom.eachCell((cell) => {
        cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: PALETTE.white } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.navyHeader } };
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        cell.border = {
            top: { style: 'thin', color: { argb: PALETTE.borderDark } },
            left: { style: 'thin', color: { argb: PALETTE.borderDark } },
            bottom: { style: 'medium', color: { argb: PALETTE.borderDark } },
            right: { style: 'thin', color: { argb: PALETTE.borderDark } },
        };
    });

    colsNomina.forEach((col, i) => {
        wsNomina.getColumn(i + 1).width = col.width;
    });

    pacientesActivos.forEach((item, index) => {
        const row = wsNomina.addRow([
            index + 1,
            item.nombre || 'Sin Nombre',
            item.nhc || 'S/D',
            item.dni || '-',
            item.telefono || 'Sin registrar',
            item.obraSocial || 'Particular / S.D.',
            item.categoriaLabel || item.categoria || 'Sin gestionar',
            item.fechaAlta || '-',
            item.fechaExigible || '-',
            item.diasPostAlta != null ? item.diasPostAlta : '-',
            item.condicionDeuda || 'Exigible (≥30d post-alta)',
            item.deudaSalus || 0,
            item.cobradoVirtual || 0,
            item.saldoPendiente || 0,
            item.tienePlan ? 'SÍ' : 'NO',
            item.detallePlan || 'Sin plan activo',
            item.cantidadFacturas || 1,
            item.ultimoContacto || '-',
            item.verificacionDepositos || '-'
        ]);

        row.height = 22;
        const isEven = index % 2 === 0;

        row.eachCell((cell, colNumber) => {
            cell.font = { name: 'Segoe UI', size: 9, color: { argb: PALETTE.textDark } };
            cell.border = {
                top: { style: 'thin', color: { argb: PALETTE.borderLight } },
                left: { style: 'thin', color: { argb: PALETTE.borderLight } },
                bottom: { style: 'thin', color: { argb: PALETTE.borderLight } },
                right: { style: 'thin', color: { argb: PALETTE.borderLight } },
            };

            if (isEven) {
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.zebraBg } };
            }

            if ([12, 13, 14].includes(colNumber)) {
                cell.numFmt = '$ #,##0.00;($ #,##0.00);"-"';
                cell.alignment = { vertical: 'middle', horizontal: 'right' };
            } else if ([1, 3, 4, 5, 8, 9, 10, 11, 15, 17, 18].includes(colNumber)) {
                cell.alignment = { vertical: 'middle', horizontal: 'center' };
            } else {
                cell.alignment = { vertical: 'middle', horizontal: 'left' };
            }

            if (colNumber === 11) {
                if (item.esExigible) {
                    cell.font = { name: 'Segoe UI', size: 8.5, bold: true, color: { argb: 'FFB45309' } };
                    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.amberLight } };
                } else {
                    cell.font = { name: 'Segoe UI', size: 8.5, bold: true, color: { argb: PALETTE.blueBrand } };
                    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.blueLight } };
                }
            }

            if (colNumber === 13 && (item.cobradoVirtual || 0) > 0) {
                cell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: PALETTE.greenText } };
            }

            if (colNumber === 14) {
                cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FFB45309' } };
            }

            if (colNumber === 15 && item.tienePlan) {
                cell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: PALETTE.purpleText } };
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.purpleLight } };
            }

            if (colNumber === 19 && item.verificacionDepositos && item.verificacionDepositos !== '-') {
                cell.font = { name: 'Segoe UI', size: 8.5, bold: true, color: { argb: PALETTE.greenText } };
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.greenLight } };
            }
        });
    });

    // Fila de Totales Hoja Nómina
    const totalRowIndex = wsNomina.rowCount + 1;
    const lastDataRow = Math.max(7, totalRowIndex - 1);
    const totalRowNom = wsNomina.addRow([
        'TOTALES',
        `${pacientesActivos.length} PACIENTES CON DEUDA ACTIVA PENDIENTE`,
        '', '', '', '', '', '', '', '', '',
        { formula: `SUM(L7:L${lastDataRow})` },
        { formula: `SUM(M7:M${lastDataRow})` },
        { formula: `SUM(N7:N${lastDataRow})` },
        '', '',
        { formula: `SUM(Q7:Q${lastDataRow})` },
        '', ''
    ]);
    totalRowNom.height = 26;
    totalRowNom.eachCell((cell, colNumber) => {
        cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: PALETTE.white } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.navyDark } };
        cell.border = {
            top: { style: 'medium', color: { argb: PALETTE.borderDark } },
            bottom: { style: 'double', color: { argb: PALETTE.borderDark } }
        };
        if ([12, 13, 14].includes(colNumber)) {
            cell.numFmt = '$ #,##0.00;($ #,##0.00);"-"';
            cell.alignment = { vertical: 'middle', horizontal: 'right' };
        } else {
            cell.alignment = { vertical: 'middle', horizontal: 'center' };
        }
    });

    const cleanPeriod = (periodoLabel || 'Corte_Actual')
        .replace(/[^a-zA-Z0-9]/g, '_')
        .replace(/_+/g, '_');
    const fechaHoy = new Date().toISOString().split('T')[0];
    const fileName = `Informe_Deuda_Activa_Pendiente_Sanatorio_Argentino_${cleanPeriod}_${fechaHoy}.xlsx`;

    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    });
    const url = window.URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.URL.revokeObjectURL(url);

    return fileName;
}

/**
 * Genera el Excel Institucional del Listado de Deudas (incluyendo etiqueta "Error de Recepción",
 * responsable de alta, montos detallados y pie corporativo de Innovación y Transformación Digital).
 */
export async function generarExcelListadoDeudas({
    deudores = [],
    responsablesMap = {},
    categoriasMap = {},
    soloErrorRecepcion = false,
    filtroLabel = 'Todos los registros',
}) {
    const ExcelJS = await loadExcelJS();
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Innovación y Transformación Digital - Sanatorio Argentino';
    wb.lastModifiedBy = 'Sector Innovación y Transformación Digital';
    wb.created = new Date();
    wb.modified = new Date();

    const ws = wb.addWorksheet(soloErrorRecepcion ? 'Error de Recepción' : 'Deudas Pacientes', {
        views: [{ showGridLines: true, state: 'frozen', ySplit: 6 }]
    });

    const cols = [
        { header: 'N°', key: 'idx', width: 6 },
        { header: 'Paciente', key: 'paciente', width: 32 },
        { header: 'NHC / DNI', key: 'nhc', width: 15 },
        { header: 'Teléfono', key: 'telefono', width: 16 },
        { header: 'Error de Recepción', key: 'error_recepcion', width: 19 },
        { header: 'Detalle Error Recepción', key: 'error_detalle', width: 32 },
        { header: 'Marcado Por', key: 'error_por', width: 18 },
        { header: 'Fecha Marca Error', key: 'error_fecha', width: 16 },
        { header: 'Responsable (Alta)', key: 'responsable', width: 22 },
        { header: 'Categoría', key: 'categoria', width: 22 },
        { header: 'Cobertura', key: 'cobertura', width: 24 },
        { header: 'Deuda Facturada SALUS ($)', key: 'deuda_salus', width: 22 },
        { header: 'Pagos a Cuenta / Cuotas ($)', key: 'cobrado_virtual', width: 22 },
        { header: 'Saldo Pendiente Real ($)', key: 'saldo_pendiente', width: 22 },
        { header: 'Cobros Caja SALUS ($)', key: 'total_cobros', width: 20 },
        { header: 'Notas Crédito ($)', key: 'notas_credito', width: 18 },
        { header: 'Facturas', key: 'facturas', width: 10 },
        { header: 'Última Factura', key: 'ultima_factura', width: 15 },
        { header: 'Último Contacto', key: 'ultimo_contacto', width: 15 },
    ];
    ws.columns = cols.map(c => ({ key: c.key, width: c.width }));

    const reportTitle = soloErrorRecepcion
        ? 'REPORTE DE DEUDAS CON ERROR DE RECEPCIÓN'
        : 'NÓMINA DE DEUDAS DE PACIENTES — AUDITORÍA DE GESTIÓN';
    applyHeader(ws, reportTitle, `Registros exportados: ${deudores.length}`, filtroLabel, cols.length);

    // Fila 6: Cabeceras de tabla
    const headerRow = ws.getRow(6);
    headerRow.height = 28;
    cols.forEach((c, idx) => {
        const cell = headerRow.getCell(idx + 1);
        cell.value = c.header;
        cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: PALETTE.white } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.navyHeader } };
        cell.alignment = { vertical: 'middle', horizontal: idx >= 11 && idx <= 16 ? 'right' : 'center', wrapText: true };
        cell.border = {
            top: { style: 'thin', color: { argb: PALETTE.navyDark } },
            bottom: { style: 'medium', color: { argb: PALETTE.tealBrand } },
            left: { style: 'thin', color: { argb: PALETTE.borderDark } },
            right: { style: 'thin', color: { argb: PALETTE.borderDark } },
        };
    });

    ws.autoFilter = {
        from: { row: 6, column: 1 },
        to: { row: 6, column: cols.length },
    };

    const moneyCols = new Set([12, 13, 14, 15, 16]);
    const centerCols = new Set([1, 3, 4, 5, 8, 17, 18, 19]);

    let sumDeudaSalus = 0;
    let sumCobradoVirtual = 0;
    let sumSaldoPendiente = 0;
    let sumCobrosCaja = 0;
    let sumNotasCredito = 0;
    let sumFacturas = 0;
    let countErrorRecepcion = 0;

    deudores.forEach((d, idx) => {
        const cat = categoriasMap[d.categoria] || { label: d.categoria || 'Sin gestionar' };
        const deudaSalus = Number(d.deuda_salus ?? d.deuda_total) || 0;
        const cobradoVirtual = Number(d.cobrado_virtual || 0);
        const isCanc = d.categoria === 'deuda_cancelada' || d.categoria === 'descuento_liquidacion';
        const saldoPendiente = isCanc ? 0 : (Number(d.saldo_pendiente ?? d.deuda_total) || 0);
        const totalCobros = Number(d.total_cobros) || 0;
        const notasCredito = Number(d.total_notas_credito) || 0;
        const cantFacturas = Number(d.cantidad_facturas) || 0;
        const isErrRec = Boolean(d.error_recepcion);
        const rInfo = responsablesMap?.[d.nombre];
        const responsableTxt = rInfo
            ? (typeof rInfo === 'string' ? rInfo : (rInfo.responsable || rInfo.nombre || rInfo.usuario || ''))
            : '';

        sumDeudaSalus += deudaSalus;
        sumCobradoVirtual += cobradoVirtual;
        sumSaldoPendiente += saldoPendiente;
        sumCobrosCaja += totalCobros;
        sumNotasCredito += notasCredito;
        sumFacturas += cantFacturas;
        if (isErrRec) countErrorRecepcion++;

        const row = ws.addRow({
            idx: idx + 1,
            paciente: d.nombre || '',
            nhc: d.nhc || d.dni || '',
            telefono: d.telefono || '',
            error_recepcion: isErrRec ? 'SÍ' : 'No',
            error_detalle: d.error_recepcion_detalle || '',
            error_por: d.error_recepcion_por || '',
            error_fecha: d.error_recepcion_at ? new Date(d.error_recepcion_at).toLocaleDateString('es-AR') : '',
            responsable: responsableTxt || '—',
            categoria: cat.label || d.categoria || '',
            cobertura: d.obra_social || 'Sin datos',
            deuda_salus: deudaSalus,
            cobrado_virtual: cobradoVirtual,
            saldo_pendiente: saldoPendiente,
            total_cobros: totalCobros,
            notas_credito: notasCredito,
            facturas: cantFacturas,
            ultima_factura: d.fecha_ultima_factura ? new Date(d.fecha_ultima_factura).toLocaleDateString('es-AR') : '',
            ultimo_contacto: d.ultimo_contacto_at ? new Date(d.ultimo_contacto_at).toLocaleDateString('es-AR') : '',
        });

        row.height = 21;
        const isZebra = idx % 2 === 1;
        row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
            cell.font = { name: 'Segoe UI', size: 9, color: { argb: PALETTE.textDark } };
            cell.fill = {
                type: 'pattern',
                pattern: 'solid',
                fgColor: { argb: isZebra ? PALETTE.zebraBg : PALETTE.white },
            };
            cell.border = {
                top: { style: 'thin', color: { argb: PALETTE.borderLight } },
                bottom: { style: 'thin', color: { argb: PALETTE.borderLight } },
                left: { style: 'thin', color: { argb: PALETTE.borderLight } },
                right: { style: 'thin', color: { argb: PALETTE.borderLight } },
            };
            if (moneyCols.has(colNumber)) {
                cell.numFmt = '$ #,##0.00;($ #,##0.00);"-"';
                cell.alignment = { vertical: 'middle', horizontal: 'right' };
            } else if (centerCols.has(colNumber)) {
                cell.alignment = { vertical: 'middle', horizontal: 'center' };
            } else {
                cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: colNumber === 6 };
            }

            // Resaltar visualmente la etiqueta Error de Recepción = SÍ
            if (colNumber === 5 && isErrRec) {
                cell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: 'FFBE123C' } };
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFE4E6' } };
            }
            if (colNumber === 14 && saldoPendiente > 0) {
                cell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: 'FFB45309' } };
            }
        });
    });

    // Fila de Totales
    const totalRow = ws.addRow({
        idx: '',
        paciente: `TOTALES (${deudores.length} registros · ${countErrorRecepcion} Error de Recepción)`,
        nhc: '',
        telefono: '',
        error_recepcion: `${countErrorRecepcion} SÍ`,
        error_detalle: '',
        error_por: '',
        error_fecha: '',
        responsable: '',
        categoria: '',
        cobertura: '',
        deuda_salus: sumDeudaSalus,
        cobrado_virtual: sumCobradoVirtual,
        saldo_pendiente: sumSaldoPendiente,
        total_cobros: sumCobrosCaja,
        notas_credito: sumNotasCredito,
        facturas: sumFacturas,
        ultima_factura: '',
        ultimo_contacto: '',
    });
    totalRow.height = 25;
    totalRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: PALETTE.white } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.navyDark } };
        cell.border = {
            top: { style: 'medium', color: { argb: PALETTE.tealBrand } },
            bottom: { style: 'double', color: { argb: PALETTE.navyDark } },
        };
        if (moneyCols.has(colNumber)) {
            cell.numFmt = '$ #,##0.00;($ #,##0.00);"-"';
            cell.alignment = { vertical: 'middle', horizontal: 'right' };
        } else if (colNumber === 2) {
            cell.alignment = { vertical: 'middle', horizontal: 'left' };
        } else {
            cell.alignment = { vertical: 'middle', horizontal: 'center' };
        }
    });

    // Pie Institucional Oficial: Innovación y Transformación Digital
    const sigRow = ws.rowCount + 2;
    ws.mergeCells(sigRow, 1, sigRow + 2, cols.length);
    const sigCell = ws.getCell(sigRow, 1);
    sigCell.value =
        'SANATORIO ARGENTINO  •  INNOVACIÓN Y TRANSFORMACIÓN DIGITAL\n' +
        'Documento emitido y auditado automáticamente desde el Sistema de Gestión de Deudas.\n' +
        'Gobernanza de Datos Médicos y Financieros — San Juan, Argentina.';
    sigCell.font = { name: 'Segoe UI', size: 8.5, italic: true, color: { argb: PALETTE.tealBrand } };
    sigCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.tealLight } };
    sigCell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    for (let r = sigRow; r <= sigRow + 2; r++) {
        ws.getRow(r).height = 17;
        for (let c = 1; c <= cols.length; c++) {
            ws.getCell(r, c).border = {
                top: { style: r === sigRow ? 'thin' : undefined, color: { argb: PALETTE.tealBrand } },
                bottom: { style: r === sigRow + 2 ? 'thin' : undefined, color: { argb: PALETTE.tealBrand } },
                left: { style: c === 1 ? 'thin' : undefined, color: { argb: PALETTE.tealBrand } },
                right: { style: c === cols.length ? 'thin' : undefined, color: { argb: PALETTE.tealBrand } },
            };
        }
    }

    const fechaHoy = new Date().toISOString().split('T')[0];
    const fileName = soloErrorRecepcion
        ? `Deudas_Error_Recepcion_Sanatorio_Argentino_${fechaHoy}.xlsx`
        : `Deudas_Pacientes_Sanatorio_Argentino_${fechaHoy}.xlsx`;

    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = window.URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.URL.revokeObjectURL(url);

    return fileName;
}
