/**
 * hcAuditoriaExcelExporter.js
 * Exportador Excel Profesional (ExcelJS) para Auditoría de Historias Clínicas (SALUS)
 * Estética corporativa Sanatorio Argentino — Innovación y Transformación Digital.
 * 3 hojas:
 *   1. Auditoría HC (listado completo con formato condicional por riesgo)
 *   2. Ranking Médicos (omisiones por profesional para Dirección Médica)
 *   3. Inconsistencias Críticas (solo admisiones con hallazgos accionables para Facturación)
 */

const loadExcelJS = async () => (await import('exceljs')).default;

const PALETTE = {
    navyDark: 'FF0A192F',
    navyHeader: 'FF0F2744',
    blueBrand: 'FF1D4ED8',
    tealBrand: 'FF0D9488',
    redLight: 'FFFEE2E2',
    redText: 'FFB91C1C',
    amberLight: 'FFFEF3C7',
    amberText: 'FF92400E',
    greenLight: 'FFDCFCE7',
    greenText: 'FF166534',
    zebraBg: 'FFF8FAFC',
    white: 'FFFFFFFF',
    borderLight: 'FFE2E8F0',
    textDark: 'FF0F172A',
    textMuted: 'FF475569',
};

function applyBanner(ws, title, subtitle, totalCols) {
    ws.mergeCells(1, 1, 1, totalCols);
    const r1 = ws.getCell(1, 1);
    r1.value = 'SANATORIO ARGENTINO   •   INNOVACIÓN Y TRANSFORMACIÓN DIGITAL';
    r1.font = { name: 'Segoe UI', size: 12, bold: true, color: { argb: PALETTE.white } };
    r1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.navyDark } };
    r1.alignment = { vertical: 'middle', horizontal: 'center' };
    ws.getRow(1).height = 28;

    ws.mergeCells(2, 1, 2, totalCols);
    const r2 = ws.getCell(2, 1);
    r2.value = title.toUpperCase();
    r2.font = { name: 'Segoe UI', size: 11, bold: true, color: { argb: PALETTE.white } };
    r2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.blueBrand } };
    r2.alignment = { vertical: 'middle', horizontal: 'center' };
    ws.getRow(2).height = 24;

    ws.mergeCells(3, 1, 3, totalCols);
    const r3 = ws.getCell(3, 1);
    const hoy = new Date().toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    r3.value = `Emitido: ${hoy}   |   Fuente: SALUS en tiempo real   |   ${subtitle}`;
    r3.font = { name: 'Segoe UI', size: 9, italic: true, color: { argb: PALETTE.textMuted } };
    r3.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    r3.alignment = { vertical: 'middle', horizontal: 'center' };
    ws.getRow(3).height = 20;

    ws.mergeCells(4, 1, 4, totalCols);
    ws.getCell(4, 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.tealBrand } };
    ws.getRow(4).height = 4;
    ws.getRow(5).height = 8;
}

function styleTableHeader(row) {
    row.height = 24;
    row.eachCell((cell) => {
        cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: PALETTE.white } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.navyHeader } };
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        cell.border = {
            top: { style: 'thin', color: { argb: PALETTE.navyDark } },
            bottom: { style: 'medium', color: { argb: PALETTE.tealBrand } },
            left: { style: 'thin', color: { argb: 'FF1E3A5F' } },
            right: { style: 'thin', color: { argb: 'FF1E3A5F' } },
        };
    });
}

function fmtDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso).slice(0, 10);
    return d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export async function generarExcelAuditoriaHC({
    rows = [],
    rankingMedicos = [],
    filtroLabel = 'Auditoría SALUS',
}) {
    const ExcelJS = await loadExcelJS();
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Innovación y Transformación Digital - Sanatorio Argentino';
    wb.created = new Date();

    // ─── HOJA 1: AUDITORÍA HC COMPLETA ───
    const ws1 = wb.addWorksheet('Auditoría HC', { views: [{ state: 'frozen', ySplit: 6 }] });
    const cols1 = [
        { header: 'N° Admisión', width: 14 },
        { header: 'Estado Internación', width: 16 },
        { header: 'Paciente', width: 30 },
        { header: 'DNI', width: 13 },
        { header: 'Obra Social', width: 28 },
        { header: 'Habitación', width: 14 },
        { header: 'Médico Cabecera', width: 26 },
        { header: 'Especialidad', width: 20 },
        { header: 'Ingreso', width: 12 },
        { header: 'Alta', width: 12 },
        { header: 'Estadía (días)', width: 12 },
        { header: 'Gaps', width: 9 },
        { header: 'Copy-Paste', width: 11 },
        { header: 'Foja Quirúrgica', width: 18 },
        { header: 'Alta Médica', width: 14 },
        { header: 'Riesgo', width: 12 },
        { header: 'Inconsistencias Detectadas', width: 42 },
        { header: 'Gestión Auditoría', width: 16 },
        { header: 'Observaciones', width: 32 },
    ];
    cols1.forEach((c, idx) => { ws1.getColumn(idx + 1).width = c.width; });
    applyBanner(ws1, 'Auditoría de Historias Clínicas — SALUS', `Filtro: ${filtroLabel} (${rows.length} admisiones)`, cols1.length);

    const hRow1 = ws1.getRow(6);
    cols1.forEach((c, idx) => { hRow1.getCell(idx + 1).value = c.header; });
    styleTableHeader(hRow1);

    rows.forEach((r, idx) => {
        const fojaLabel = r.es_video_endoscopia
            ? 'Exenta (Endoscopía)'
            : r.foja_faltante
                ? 'FALTANTE'
                : r.foja_incompleta
                    ? 'INCOMPLETA'
                    : r.fojas_count > 0
                        ? `OK (${r.fojas_count})`
                        : 'No aplica';

        const altaLabel = r.es_internado_activo
            ? 'Internado'
            : r.alta_medica_faltante
                ? 'FALTANTE'
                : r.epicrisis_faltante
                    ? 'Sin Epicrisis'
                    : 'OK';

        const row = ws1.addRow([
            r.numero_admision,
            r.es_internado_activo ? 'Internado Activo' : 'Alta',
            r.paciente,
            r.dni || '—',
            r.obra_social || '—',
            r.habitacion || '—',
            r.medico_cabecera || '—',
            r.especialidad || '—',
            fmtDate(r.fecha_ingreso),
            r.fecha_alta ? fmtDate(r.fecha_alta) : 'En curso',
            r.dias_estadia ?? 0,
            r.gaps_count ?? 0,
            r.duplicados_count ?? 0,
            fojaLabel,
            altaLabel,
            r.nivel_riesgo || 'OK',
            (r.inconsistencias_resumen || []).join(' · ') || 'Sin inconsistencias',
            r.estado_gestion || 'En Revisión',
            r.observaciones_auditor || '',
        ]);

        const bg = idx % 2 === 1 ? PALETTE.zebraBg : PALETTE.white;
        row.eachCell((cell, colNumber) => {
            cell.font = { name: 'Segoe UI', size: 9, color: { argb: PALETTE.textDark } };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
            cell.border = {
                bottom: { style: 'thin', color: { argb: PALETTE.borderLight } },
                right: { style: 'thin', color: { argb: PALETTE.borderLight } },
            };
            if ([1, 4, 9, 10, 11, 12, 13, 16, 18].includes(colNumber)) {
                cell.alignment = { vertical: 'middle', horizontal: 'center' };
            } else {
                cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
            }
        });

        // Formato condicional en columna Riesgo (16)
        const riskCell = row.getCell(16);
        if (r.nivel_riesgo === 'CRITICO') {
            riskCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.redLight } };
            riskCell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: PALETTE.redText } };
        } else if (r.nivel_riesgo === 'MEDIO') {
            riskCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.amberLight } };
            riskCell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: PALETTE.amberText } };
        } else {
            riskCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.greenLight } };
            riskCell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: PALETTE.greenText } };
        }
    });

    ws1.autoFilter = { from: { row: 6, column: 1 }, to: { row: 6 + rows.length, column: cols1.length } };

    // ─── HOJA 2: RANKING DE MÉDICOS ───
    const ws2 = wb.addWorksheet('Ranking Médicos', { views: [{ state: 'frozen', ySplit: 6 }] });
    const cols2 = [
        { header: 'Médico / Profesional', width: 32 },
        { header: 'Total Admisiones', width: 16 },
        { header: 'Adm. con Inconsistencias', width: 22 },
        { header: 'Días sin Evolución (Gaps)', width: 22 },
        { header: 'Copy-Paste', width: 14 },
        { header: 'Fojas Faltantes', width: 16 },
        { header: 'Fojas Incompletas', width: 18 },
        { header: 'Altas Médicas Faltantes', width: 22 },
    ];
    cols2.forEach((c, idx) => { ws2.getColumn(idx + 1).width = c.width; });
    applyBanner(ws2, 'Ranking de Inconsistencias por Profesional', 'Para seguimiento de Dirección Médica y Calidad', cols2.length);

    const hRow2 = ws2.getRow(6);
    cols2.forEach((c, idx) => { hRow2.getCell(idx + 1).value = c.header; });
    styleTableHeader(hRow2);

    rankingMedicos.forEach((m, idx) => {
        const row = ws2.addRow([
            m.medico,
            m.admisiones,
            m.conInconsistencias,
            m.gaps,
            m.duplicados,
            m.fojasFaltantes,
            m.fojasIncompletas,
            m.altasFaltantes,
        ]);
        const bg = idx % 2 === 1 ? PALETTE.zebraBg : PALETTE.white;
        row.eachCell((cell, colNumber) => {
            cell.font = { name: 'Segoe UI', size: 9.5, bold: colNumber === 1, color: { argb: PALETTE.textDark } };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
            cell.alignment = { vertical: 'middle', horizontal: colNumber === 1 ? 'left' : 'center' };
            cell.border = { bottom: { style: 'thin', color: { argb: PALETTE.borderLight } } };
        });
    });

    // Descargar archivo
    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const stamp = new Date().toISOString().slice(0, 10);
    a.download = `Auditoria_Historias_Clinicas_SALUS_${stamp}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}
