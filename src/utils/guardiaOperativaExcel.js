/**
 * guardiaOperativaExcel.js
 * Exportaciones Excel oficiales (ExcelJS) para Guardia Operativa
 * Estética institucional Sanatorio Argentino · "Innovación y Transformación Digital"
 */
import ExcelJS from 'exceljs';
import { getSanatorioLogoBase64, SANATORIO_LOGO_BASE64 } from './sanatorioLogoBase64';
import { lookupGarantias, getHabitacionCategoria, formatCamaCodigo } from '../services/guardiaOperativaService';

const NAVY_HEX = '003B73';
const NAVY_SOFT = '1E56A0';
const ZEBRA_BG = 'F8FAFC';
const ALERT_BG = 'FEF2F2';
const ALERT_TEXT = '991B1B';
const OK_BG = 'ECFDF5';
const OK_TEXT = '065F46';

async function addInstitutionalHeader(wb, ws, { title, subtitle, colCount }) {
    const lastCol = ws.getColumn(colCount).letter;

    // Fila 1: Banner institucional "Innovación y Transformación Digital"
    ws.mergeCells(`A1:${lastCol}1`);
    const r1 = ws.getCell('A1');
    r1.value = 'INNOVACIÓN Y TRANSFORMACIÓN DIGITAL · SANATORIO ARGENTINO';
    r1.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    r1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${NAVY_HEX}` } };
    r1.alignment = { vertical: 'middle', horizontal: 'center' };
    ws.getRow(1).height = 26;

    // Fila 2: Título del reporte
    ws.mergeCells(`A2:${lastCol}2`);
    const r2 = ws.getCell('A2');
    r2.value = title;
    r2.font = { name: 'Calibri', size: 14, bold: true, color: { argb: `FF${NAVY_HEX}` } };
    r2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF6FF' } };
    r2.alignment = { vertical: 'middle', horizontal: 'center' };
    ws.getRow(2).height = 28;

    // Fila 3: Subtítulo / Fecha de generación
    ws.mergeCells(`A3:${lastCol}3`);
    const r3 = ws.getCell('A3');
    const fechaGen = new Date().toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' });
    r3.value = `${subtitle}  |  Generado: ${fechaGen}`;
    r3.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
    r3.alignment = { vertical: 'middle', horizontal: 'center' };
    ws.getRow(3).height = 20;

    // Fila 4: Separador vacío
    ws.getRow(4).height = 8;

    // Logo institucional embebido arriba a la izquierda
    try {
        const dataUrl = (await getSanatorioLogoBase64()) || SANATORIO_LOGO_BASE64;
        if (dataUrl) {
            const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
            const imageId = wb.addImage({ base64, extension: 'png' });
            ws.addImage(imageId, {
                tl: { col: 0.15, row: 1.08 },
                ext: { width: 105, height: 38 },
            });
        }
    } catch {
        // continuar sin logo si falla
    }
}

function styleTableHeaderRow(row) {
    row.height = 24;
    row.eachCell((cell) => {
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${NAVY_SOFT}` } };
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        cell.border = {
            top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
            bottom: { style: 'medium', color: { argb: `FF${NAVY_HEX}` } },
            left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
            right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        };
    });
}

function downloadWorkbook(wb, fileName) {
    return wb.xlsx.writeBuffer().then((buffer) => {
        const blob = new Blob([buffer], {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.click();
        URL.revokeObjectURL(url);
    });
}

/**
 * 1. Exportar Guardia DxI Sede 2 (TC · RX · ECO)
 */
export async function exportGuardiaDxiExcel({ rows, fechaDesde, fechaHasta, garantiasIndex }) {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Innovación y Transformación Digital · Sanatorio Argentino';
    const ws = wb.addWorksheet('Guardia DxI Sede 2', {
        views: [{ state: 'frozen', ySplit: 5 }],
    });

    const cols = [
        { header: 'Fecha', width: 12 },
        { header: 'Hora', width: 8 },
        { header: 'Modalidad', width: 14 },
        { header: 'Paciente', width: 32 },
        { header: 'DNI', width: 13 },
        { header: 'NHC', width: 12 },
        { header: 'Teléfono 1', width: 20 },
        { header: 'Teléfono 2', width: 20 },
        { header: 'Obra Social', width: 24 },
        { header: 'Coseguro / Mutua', width: 20 },
        { header: 'Alerta Cobro OSP', width: 22 },
        { header: 'Estado Factura SALUS', width: 20 },
        { header: 'Facturas N°', width: 24 },
        { header: 'Cobrado SALUS ($)', width: 16 },
        { header: 'Deuda SALUS ($)', width: 16 },
        { header: 'Garantías', width: 22 },
        { header: 'Código', width: 11 },
        { header: 'Estudio Realizado', width: 34 },
        { header: 'Usuario Creación', width: 28 },
        { header: 'Asistencia', width: 14 },
        { header: 'Estado Cobro', width: 16 },
        { header: 'Nota Gestión', width: 28 },
    ];
    ws.columns = cols.map(c => ({ width: c.width }));

    await addInstitutionalHeader(wb, ws, {
        title: 'GUARDIA DIAGNÓSTICO POR IMÁGENES — SEDE 2 (TC · RX · ECO)',
        subtitle: `Período: ${fechaDesde} al ${fechaHasta} · Registros: ${rows.length}`,
        colCount: cols.length,
    });

    const headerRow = ws.addRow(cols.map(c => c.header));
    styleTableHeaderRow(headerRow);

    rows.forEach((r, idx) => {
        const gList = lookupGarantias(garantiasIndex, { dni: r.dni, paciente: r.paciente });
        const garantiaTxt = gList.length > 0
            ? gList.map(g => `${g.garantia_estado}${g.garantia_ubicacion ? ` (${g.garantia_ubicacion})` : ''}`).join(' | ')
            : 'Sin garantía';

        const facturasNums = Array.isArray(r.facturas_json) && r.facturas_json.length > 0
            ? r.facturas_json.map(f => f.numero_factura || f.id_factura).join(' | ')
            : '—';

        const row = ws.addRow([
            r.fecha || '',
            r.hora || '',
            r.modalidad || '',
            r.paciente || '',
            r.dni || '',
            r.nhc || '',
            r.telefono1 || '',
            r.telefono2 || '',
            r.obra_social || '',
            r.coseguro || '',
            r.es_osp_sin_coseguro ? 'COBRAR · OSP SIN COSEGURO' : 'OK',
            r.estado_factura_salus || 'SIN_FACTURA',
            facturasNums,
            Number(r.total_cobrado || 0),
            Number(r.total_deuda || 0),
            garantiaTxt,
            r.codigo_estudio || '',
            r.estudio || '',
            r.usuario_creacion || '',
            r.asistencia || '',
            r.estado_cobro || '',
            r.nota_gestion || '',
        ]);

        const bg = r.es_osp_sin_coseguro ? ALERT_BG : (idx % 2 === 1 ? ZEBRA_BG : 'FFFFFFFF');
        row.eachCell((cell, colNum) => {
            cell.font = {
                name: 'Calibri',
                size: 10,
                bold: colNum === 11 && r.es_osp_sin_coseguro,
                color: { argb: colNum === 11 && r.es_osp_sin_coseguro ? `FF${ALERT_TEXT}` : 'FF1E293B' },
            };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg.startsWith('FF') ? bg : `FF${bg}` } };
            cell.alignment = { vertical: 'middle', horizontal: [1, 2, 3, 5, 6, 13, 16, 17].includes(colNum) ? 'center' : 'left' };
            cell.border = {
                top: { style: 'hair', color: { argb: 'FFE2E8F0' } },
                bottom: { style: 'hair', color: { argb: 'FFE2E8F0' } },
                left: { style: 'hair', color: { argb: 'FFE2E8F0' } },
                right: { style: 'hair', color: { argb: 'FFE2E8F0' } },
            };
        });
    });

    ws.autoFilter = {
        from: { row: 5, column: 1 },
        to: { row: 5 + rows.length, column: cols.length },
    };

    await downloadWorkbook(wb, `Guardia_DxI_Sede2_${fechaDesde}_al_${fechaHasta}.xlsx`);
}

/**
 * 2. Exportar Internado en Tiempo Real (Censo + Facturas + Cobros + Depósitos + Garantías)
 */
export async function exportInternadoRealTimeExcel({ camas, gestionMap, garantiasIndex, plantaFiltro = 'TODAS' }) {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Innovación y Transformación Digital · Sanatorio Argentino';

    // Hoja 1: Censo y Situación Financiera al Alta
    const ws = wb.addWorksheet('Internado Tiempo Real', {
        views: [{ state: 'frozen', ySplit: 5 }],
    });

    const cols = [
        { header: 'Planta / Sector', width: 24 },
        { header: 'Habitación', width: 13 },
        { header: 'Tipo Hab.', width: 14 },
        { header: 'Cama', width: 8 },
        { header: 'Estado', width: 12 },
        { header: 'N° Admisión', width: 15 },
        { header: 'Paciente', width: 32 },
        { header: 'DNI', width: 13 },
        { header: 'NHC', width: 12 },
        { header: 'Teléfono 1', width: 20 },
        { header: 'Teléfono 2', width: 20 },
        { header: 'Obra Social', width: 24 },
        { header: 'Coseguro', width: 18 },
        { header: 'Garantía', width: 22 },
        { header: 'Servicio', width: 18 },
        { header: 'Médico', width: 24 },
        { header: 'Fecha Ingreso', width: 17 },
        { header: 'Cant. Facturas', width: 13 },
        { header: 'Total Facturado ($)', width: 18 },
        { header: 'Total Cobrado ($)', width: 18 },
        { header: 'Deuda Pendiente ($)', width: 18 },
        { header: 'Depósito Sin Imputar ($)', width: 21 },
        { header: 'Estado Cobro Alta', width: 18 },
        { header: 'Monto Estimado Alta ($)', width: 20 },
        { header: 'Nota Guardia', width: 30 },
    ];
    ws.columns = cols.map(c => ({ width: c.width }));

    const ocupadas = camas.filter(c => c.estado === 'OCUPADA').length;
    await addInstitutionalHeader(wb, ws, {
        title: 'INTERNADO EN TIEMPO REAL — CENSO DE CAMAS, FACTURAS, COBROS Y DEPÓSITOS',
        subtitle: `Sector: ${plantaFiltro} · Camas listadas: ${camas.length} (${ocupadas} ocupadas)`,
        colCount: cols.length,
    });

    const headerRow = ws.addRow(cols.map(c => c.header));
    styleTableHeaderRow(headerRow);

    camas.forEach((c, idx) => {
        const gest = c.numero_admision ? gestionMap?.get(c.numero_admision) : null;
        const gar = c.estado === 'OCUPADA'
            ? (lookupGarantias(garantiasIndex, { numeroAdmision: c.numero_admision, dni: c.dni, paciente: c.paciente })[0] || null)
            : null;
        const garTxt = gar ? `${gar.garantia_estado}${gar.garantia_ubicacion ? ` (${gar.garantia_ubicacion})` : ''}` : (c.estado === 'OCUPADA' ? 'Sin garantía' : '');

        const fIng = c.fecha_ingreso
            ? new Date(c.fecha_ingreso).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
            : '';

        const categoria = getHabitacionCategoria(c.nombre_habitacion, c.nombre_planta);
        const tipoHabLabel = categoria === 'SUITE' ? 'SUITE' : categoria === 'INDIVIDUAL' ? 'INDIVIDUAL' : 'ESTÁNDAR';

        const row = ws.addRow([
            c.nombre_planta || '',
            c.nombre_habitacion || '',
            tipoHabLabel,
            formatCamaCodigo(c.nombre_cama),
            c.estado || '',
            c.numero_admision || '',
            c.paciente || '',
            c.dni || '',
            c.nhc || '',
            c.telefono1 || '',
            c.telefono2 || '',
            c.obra_social || '',
            c.coseguro || '',
            garTxt,
            c.servicio || '',
            c.doctor || '',
            fIng,
            Number(c.cantidad_facturas || 0),
            Number(c.total_facturado || 0),
            Number(c.total_cobrado || 0),
            Number(c.total_deuda || 0),
            Number(c.total_depositos_sin_imputar || 0),
            gest?.estado_cobro_alta || (c.estado === 'OCUPADA' ? 'Pendiente' : ''),
            gest?.monto_estimado_alta != null ? Number(gest.monto_estimado_alta) : '',
            gest?.nota_guardia || '',
        ]);

        const hasDebt = Number(c.total_deuda || 0) > 0;
        const hasDep = Number(c.total_depositos_sin_imputar || 0) > 0;
        const bg = hasDebt ? ALERT_BG : (idx % 2 === 1 ? ZEBRA_BG : 'FFFFFFFF');

        row.eachCell((cell, colNum) => {
            const isMoney = [19, 20, 21, 22, 24].includes(colNum);
            if (isMoney && typeof cell.value === 'number') {
                cell.numFmt = '$#,##0.00';
            }
            let textColor = 'FF1E293B';
            let isBold = false;
            let cellBg = bg.startsWith('FF') ? bg : `FF${bg}`;

            if (colNum === 3 && categoria === 'SUITE') {
                textColor = 'FF78350F';
                cellBg = 'FFFEF3C7';
                isBold = true;
            } else if (colNum === 3 && categoria === 'INDIVIDUAL') {
                textColor = 'FF115E59';
                cellBg = 'FFCCFBF1';
                isBold = true;
            }
            if (colNum === 21 && hasDebt) { textColor = `FF${ALERT_TEXT}`; isBold = true; }
            if (colNum === 22 && hasDep) { textColor = `FF${OK_TEXT}`; cellBg = `FF${OK_BG}`; isBold = true; }

            cell.font = { name: 'Calibri', size: 10, bold: isBold, color: { argb: textColor } };
            cell.fill = {
                type: 'pattern',
                pattern: 'solid',
                fgColor: { argb: cellBg },
            };
            cell.alignment = {
                vertical: 'middle',
                horizontal: isMoney ? 'right' : ([2, 3, 4, 5, 6, 8, 9, 17, 18, 23].includes(colNum) ? 'center' : 'left'),
            };
            cell.border = {
                top: { style: 'hair', color: { argb: 'FFE2E8F0' } },
                bottom: { style: 'hair', color: { argb: 'FFE2E8F0' } },
                left: { style: 'hair', color: { argb: 'FFE2E8F0' } },
                right: { style: 'hair', color: { argb: 'FFE2E8F0' } },
            };
        });
    });

    ws.autoFilter = {
        from: { row: 5, column: 1 },
        to: { row: 5 + camas.length, column: cols.length },
    };

    // Hoja 2: Detalle de Facturas y Depósitos de Pacientes Internados
    const ws2 = wb.addWorksheet('Detalle Facturas y Cobros', {
        views: [{ state: 'frozen', ySplit: 5 }],
    });
    const cols2 = [
        { header: 'Hab / Cama', width: 14 },
        { header: 'Paciente', width: 30 },
        { header: 'DNI', width: 13 },
        { header: 'Tipo Registro', width: 22 },
        { header: 'Fecha', width: 13 },
        { header: 'Comprobante / ID', width: 20 },
        { header: 'Forma Pago / Caja', width: 24 },
        { header: 'Importe ($)', width: 16 },
        { header: 'Saldo / Deuda ($)', width: 16 },
        { header: 'Usuario / Comentario', width: 32 },
    ];
    ws2.columns = cols2.map(c => ({ width: c.width }));
    await addInstitutionalHeader(wb, ws2, {
        title: 'DETALLE DE FACTURAS, COBROS Y DEPÓSITOS — PACIENTES INTERNADOS',
        subtitle: `Generado en tiempo real desde SALUS`,
        colCount: cols2.length,
    });
    styleTableHeaderRow(ws2.addRow(cols2.map(c => c.header)));

    for (const c of camas.filter(x => x.estado === 'OCUPADA')) {
        const hab = `${c.nombre_habitacion} · ${c.nombre_cama}`;
        for (const f of (c.facturas_json || [])) {
            const r = ws2.addRow([hab, c.paciente, c.dni, 'FACTURA', f.fecha, f.numero_factura, f.forma_pago || f.tipo_cliente || '', Number(f.total || 0), Number(f.deuda || 0), f.usuario || '']);
            r.getCell(8).numFmt = '$#,##0.00';
            r.getCell(9).numFmt = '$#,##0.00';
        }
        for (const cb of (c.cobros_json || [])) {
            const tipo = cb.es_deposito_sin_imputar ? 'DEPÓSITO SIN IMPUTAR' : cb.es_deposito ? 'DEPÓSITO IMPUTADO' : 'COBRO';
            const r = ws2.addRow([hab, c.paciente, c.dni, tipo, cb.fecha, cb.id_cobro, `${cb.forma_pago || ''} · ${cb.caja || ''}`, Number(cb.importe || 0), Number(cb.saldo_disponible || 0), cb.comentario || cb.usuario || '']);
            r.getCell(8).numFmt = '$#,##0.00';
            r.getCell(9).numFmt = '$#,##0.00';
        }
    }

    const today = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
    await downloadWorkbook(wb, `Internado_TiempoReal_${today}.xlsx`);
}
