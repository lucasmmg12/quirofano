/**
 * surgicalMetricsExports.js
 * Exportadores institucionales (Excel .xlsx con ExcelJS + PDF con jsPDF/autoTable)
 * para el Panel de Métricas Quirúrgicas (ADM-QUI) — Sanatorio Argentino.
 *
 * Estética unificada Calidad-QOAG:
 * - Paleta institucional: Navy #0D3B66, Celeste #0284C7, Slate #0F172A/#64748B
 * - Logo oficial del Sanatorio Argentino embebido en Excel y PDF
 * - Leyenda institucional: "Sanatorio Argentino · Innovación y Transformación Digital"
 */

import { getSanatorioLogoBase64, SANATORIO_LOGO_BASE64 } from './sanatorioLogoBase64';

const PDF_THEME = {
    navy: [13, 59, 102],        // #0D3B66
    navySoft: [21, 94, 149],    // #155E95
    accent: [2, 132, 199],      // #0284C7
    darkText: [15, 23, 42],     // #0F172A
    bodyText: [51, 65, 85],     // #334155
    mutedText: [100, 116, 139], // #64748B
    cardBg: [248, 250, 252],    // #F8FAFC
    border: [226, 232, 240],    // #E2E8F0
    success: [5, 150, 105],     // #059669
    warning: [217, 119, 6],     // #D97706
    danger: [220, 38, 38],      // #DC2626
    white: [255, 255, 255]
};

function cleanPdfText(text) {
    if (text === null || text === undefined) return '';
    return String(text)
        .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{1F900}-\u{1F9FF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}]/gu, '')
        .replace(/≥/g, '>=')
        .replace(/≤/g, '<=')
        .replace(/—/g, '-')
        .replace(/…/g, '...')
        .replace(/×/g, 'x')
        .replace(/[^\x20-\x7E\xA0-\xFF\u00C0-\u017F]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

async function loadLogoDataUrl() {
    try {
        return await getSanatorioLogoBase64();
    } catch {
        return SANATORIO_LOGO_BASE64 || null;
    }
}

function stripDataUrlPrefix(dataUrl) {
    if (!dataUrl) return null;
    const idx = dataUrl.indexOf(',');
    return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
}

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * 1. EXPORTACIÓN EXCEL (.xlsx) CON ESTÉTICA INSTITUCIONAL Y LOGO EMBEBIDO
 * ═══════════════════════════════════════════════════════════════════════════
 */
export async function exportSurgicalMetricsExcel(payload) {
    const {
        periodLabel,
        prevPeriodLabel,
        preSurgeryContactMetrics,
        confirmacionRate,
        prevConfRate,
        confDelta,
        totalMessages,
        prevTotalMsg,
        msgDelta,
        uniquePhones,
        prevUniquePhones,
        phonesDelta,
        chatsInitiated,
        prevChatsInitiated,
        initDelta,
        responseRate,
        realizadas,
        prevRealizadas,
        suspendidas,
        prevSuspendidas,
        dailyMessagesData,
        topMedicos,
        topOS,
        topModulos,
        moduloCompletionRate,
        monthlyVolume
    } = payload;

    const ExcelJSModule = await import('exceljs');
    const ExcelJS = ExcelJSModule.default || ExcelJSModule;
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Sanatorio Argentino — Innovación y Transformación Digital';
    wb.created = new Date();

    const logoDataUrl = await loadLogoDataUrl();
    const logoBase64Raw = stripDataUrlPrefix(logoDataUrl);
    let logoImageId = null;
    if (logoBase64Raw) {
        try {
            logoImageId = wb.addImage({ base64: logoBase64Raw, extension: 'png' });
        } catch {
            logoImageId = null;
        }
    }

    const generatedStr = new Date().toLocaleString('es-AR', {
        day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });

    const addInstitutionalSheet = (sheetName, sheetTitle, headers, rows, options = {}) => {
        const safeName = sheetName.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);
        const ws = wb.addWorksheet(safeName, {
            views: [{ state: 'frozen', ySplit: 6, showGridLines: true }]
        });

        const colCount = Math.max(headers.length, 4);
        const lastColLetter = ws.getColumn(colCount).letter;

        // Filas 1-3: Banner Navy Institucional
        ws.getRow(1).height = 24;
        ws.getRow(2).height = 19;
        ws.getRow(3).height = 18;
        ws.getRow(4).height = 5; // Franja de acento celeste
        ws.getRow(5).height = 8; // Separador blanco

        for (let r = 1; r <= 3; r++) {
            for (let c = 1; c <= colCount; c++) {
                ws.getCell(r, c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0D3B66' } };
            }
        }
        for (let c = 1; c <= colCount; c++) {
            ws.getCell(4, c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0284C7' } };
        }

        // Logo institucional a la izquierda (Col A)
        if (logoImageId !== null) {
            ws.addImage(logoImageId, {
                tl: { col: 0.15, row: 0.18 },
                ext: { width: 52, height: 52 }
            });
        }

        // Título y subtítulos (desde Col B hasta última columna)
        const titleStartCol = colCount > 1 ? 'B' : 'A';
        ws.mergeCells(`${titleStartCol}1:${lastColLetter}1`);
        const cTitle = ws.getCell(`${titleStartCol}1`);
        cTitle.value = `PANEL DE MÉTRICAS QUIRÚRGICAS — ${sheetTitle.toUpperCase()}`;
        cTitle.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
        cTitle.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

        ws.mergeCells(`${titleStartCol}2:${lastColLetter}2`);
        const cSub = ws.getCell(`${titleStartCol}2`);
        cSub.value = 'Sanatorio Argentino · Innovación y Transformación Digital · Sistema ADM-QUI';
        cSub.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFBAE6FD' } };
        cSub.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

        ws.mergeCells(`${titleStartCol}3:${lastColLetter}3`);
        const cMeta = ws.getCell(`${titleStartCol}3`);
        cMeta.value = `Período: ${periodLabel} (Comparativo: ${prevPeriodLabel}) · Excluye Hemodinamia y Fertilidad · Emitido: ${generatedStr} hs`;
        cMeta.font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FFE2E8F0' } };
        cMeta.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

        // Fila 6: Encabezados de tabla
        const headerRow = ws.getRow(6);
        headerRow.height = 24;
        headers.forEach((h, i) => {
            const cell = headerRow.getCell(i + 1);
            cell.value = h;
            cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF155E95' } };
            cell.alignment = { vertical: 'middle', horizontal: options.centerCols?.includes(i) ? 'center' : 'left', wrapText: true };
            cell.border = {
                top: { style: 'thin', color: { argb: 'FF0D3B66' } },
                bottom: { style: 'medium', color: { argb: 'FF0284C7' } },
                left: { style: 'thin', color: { argb: 'FF1E4E79' } },
                right: { style: 'thin', color: { argb: 'FF1E4E79' } }
            };
        });

        // Filas de datos
        rows.forEach((rowData, rIdx) => {
            const row = ws.getRow(7 + rIdx);
            row.height = 20;
            const isZebra = rIdx % 2 === 1;

            rowData.forEach((val, cIdx) => {
                const cell = row.getCell(cIdx + 1);
                cell.value = val;
                cell.font = {
                    name: 'Calibri',
                    size: 9.5,
                    bold: options.boldCols?.includes(cIdx) || false,
                    color: { argb: 'FF0F172A' }
                };
                cell.fill = {
                    type: 'pattern',
                    pattern: 'solid',
                    fgColor: { argb: isZebra ? 'FFF8FAFC' : 'FFFFFFFF' }
                };
                cell.alignment = {
                    vertical: 'middle',
                    horizontal: options.centerCols?.includes(cIdx)
                        ? 'center'
                        : (typeof val === 'number' ? 'right' : 'left')
                };
                cell.border = {
                    top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
                    bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
                    left: { style: 'thin', color: { argb: 'FFF1F5F9' } },
                    right: { style: 'thin', color: { argb: 'FFF1F5F9' } }
                };

                // Semáforo visual SLA si corresponde
                if (options.slaColIdx === cIdx) {
                    const str = String(val || '').toUpperCase();
                    if (str.includes('CUMPLI')) {
                        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } };
                        cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF047857' } };
                        cell.alignment = { vertical: 'middle', horizontal: 'center' };
                    } else if (str.includes('TARD')) {
                        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFBEB' } };
                        cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FFB45309' } };
                        cell.alignment = { vertical: 'middle', horizontal: 'center' };
                    } else if (str.includes('SIN CONTACTO')) {
                        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF2F2' } };
                        cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FFB91C1C' } };
                        cell.alignment = { vertical: 'middle', horizontal: 'center' };
                    }
                }
            });
        });

        // Pie institucional
        const footerRowIdx = 7 + rows.length + 1;
        ws.mergeCells(`A${footerRowIdx}:${lastColLetter}${footerRowIdx}`);
        const fCell = ws.getCell(`A${footerRowIdx}`);
        fCell.value = `Sanatorio Argentino · Innovación y Transformación Digital · Documento generado automáticamente el ${generatedStr} hs`;
        fCell.font = { name: 'Calibri', size: 8.5, italic: true, color: { argb: 'FF64748B' } };
        fCell.alignment = { vertical: 'middle', horizontal: 'left' };

        // Autofiltro en encabezados
        if (rows.length > 0) {
            ws.autoFilter = {
                from: { row: 6, column: 1 },
                to: { row: 6 + rows.length, column: headers.length }
            };
        }

        // Autoajuste de anchos de columna
        headers.forEach((h, colIdx) => {
            let maxLen = String(h).length;
            rows.forEach(r => {
                const v = r[colIdx] != null ? String(r[colIdx]) : '';
                if (v.length > maxLen) maxLen = v.length;
            });
            const minW = colIdx === 0 ? 14 : 12;
            ws.getColumn(colIdx + 1).width = Math.min(Math.max(maxLen + 4, minW), 46);
        });
    };

    // 1. Resumen KPIs
    addInstitutionalSheet(
        'Resumen KPIs',
        'Resumen Ejecutivo de KPIs',
        ['Indicador (Excluye Hemodinamia y Fertilidad)', 'Valor Actual', 'Período Anterior', 'Variación / Detalle'],
        [
            ['Contacto Pre-Quirúrgico (Ventana ≥ 24hs Previas)', `${preSurgeryContactMetrics.onTimeRate}%`, `${preSurgeryContactMetrics.prevOnTimeRate}%`, `${preSurgeryContactMetrics.deltaOnTime}%`],
            ['Cirugías Auditadas (Programadas ≥ 24hs antes)', preSurgeryContactMetrics.total, '—', 'Base controlable por Admisión'],
            ['Cirugías Contactadas en Tiempo (≥ 24hs)', preSurgeryContactMetrics.onTimeCount, '—', `${preSurgeryContactMetrics.onTimeRate}% del total controlable`],
            ['Cirugías con Contacto Tardío (< 24hs)', preSurgeryContactMetrics.lateCount, '—', 'Contactadas fuera de ventana'],
            ['Cirugías Sin Contacto Registrado', preSurgeryContactMetrics.noContactCount, '—', 'Programadas ≥ 24hs sin registro de mensaje'],
            ['Turnos Agregados < 24hs antes (Excluidos SLA)', preSurgeryContactMetrics.excludedLastMinuteCount, '—', 'Sin margen administrativo previo'],
            ['Anticipación Promedio de Contacto', `${preSurgeryContactMetrics.avgLeadHours} hs`, '—', 'Promedio desde 1er contacto a cirugía'],
            ['Tasa de Confirmación de Cirugías', `${confirmacionRate}%`, `${prevConfRate.toFixed(1)}%`, `${confDelta}%`],
            ['Total Mensajes WhatsApp', totalMessages, prevTotalMsg, `${msgDelta}%`],
            ['Pacientes Contactados (Únicos)', uniquePhones, prevUniquePhones, `${phonesDelta}%`],
            ['Chats Iniciados por Admisión', chatsInitiated, prevChatsInitiated, `${initDelta}%`],
            ['Tasa de Respuesta de Pacientes', `${responseRate}%`, '—', 'Sobre pacientes contactados'],
            ['Cirugías Realizadas', realizadas, prevRealizadas, '—'],
            ['Cirugías Suspendidas', suspendidas, prevSuspendidas, '—']
        ],
        { boldCols: [0, 1], centerCols: [1, 2] }
    );

    // 2. Auditoría Contacto 24hs
    addInstitutionalSheet(
        'Auditoria Contacto 24hs',
        'Auditoría Nominal SLA ≥ 24hs',
        ['Fecha Cirugía', 'Fecha Alta Turno', 'Anticipación Carga (hs)', 'Paciente', 'DNI', 'Teléfono', 'Médico', 'Obra Social', 'Módulo / Cirugía', 'Estado Cirugía', 'Cumplimiento ≥ 24hs', 'Fecha/Hora 1er Contacto', 'Anticipación Contacto (hs)', 'Fuente Evidencia'],
        preSurgeryContactMetrics.rows.map(r => [
            r.fechaCirugia,
            r.createdAt ? new Date(r.createdAt).toLocaleString('es-AR') : '—',
            r.createdLeadHours != null ? `${r.createdLeadHours} hs` : '—',
            r.nombre,
            r.dni,
            r.telefono,
            r.medico,
            r.obraSocial,
            r.modulo,
            r.status,
            r.slaStatus === 'on_time' ? 'CUMPLIÓ (≥ 24hs)' : r.slaStatus === 'late' ? 'TARDÍO (< 24hs)' : 'SIN CONTACTO',
            r.firstContactTs ? new Date(r.firstContactTs).toLocaleString('es-AR') : '—',
            r.hoursBefore !== null ? `${r.hoursBefore} hs` : '—',
            r.firstContactSource
        ]),
        { boldCols: [3], centerCols: [0, 2, 9, 10, 12], slaColIdx: 10 }
    );

    // 3. Turnos Agregados <24hs
    addInstitutionalSheet(
        'Turnos Agregados <24hs',
        'Turnos Agregados con < 24hs de Anticipación',
        ['Fecha Cirugía', 'Fecha/Hora Alta del Turno', 'Anticipación de Carga (hs)', 'Paciente', 'DNI', 'Teléfono', 'Médico', 'Obra Social', 'Módulo / Cirugía', 'Estado', 'Motivo Exclusión SLA'],
        (preSurgeryContactMetrics.excludedLastMinuteRows || []).map(r => [
            r.fechaCirugia,
            r.createdAt ? new Date(r.createdAt).toLocaleString('es-AR') : '—',
            `${r.createdLeadHours} hs`,
            r.nombre,
            r.dni,
            r.telefono,
            r.medico,
            r.obraSocial,
            r.modulo,
            r.status,
            'Turno agregado con < 24hs de anticipación (sin margen administrativo)'
        ]),
        { boldCols: [3], centerCols: [0, 2, 9] }
    );

    // 4. Mensajes Diarios
    addInstitutionalSheet(
        'Mensajes Diarios',
        'Evolución Diaria de Mensajería',
        ['Día', 'Enviados', 'Recibidos', 'Total Mensajes', 'Chats Iniciados'],
        dailyMessagesData.map(d => [d.day, d.outgoing, d.incoming, d.outgoing + d.incoming, d.initiated]),
        { boldCols: [0, 3], centerCols: [0] }
    );

    // 5. Top Médicos
    addInstitutionalSheet(
        'Top Medicos',
        'Ranking de Médicos por Cirugías',
        ['#', 'Médico', 'Cirugías'],
        topMedicos.map((m, idx) => [idx + 1, m.fullName || m.name, m.count]),
        { boldCols: [1, 2], centerCols: [0] }
    );

    // 6. Top Obras Sociales
    addInstitutionalSheet(
        'Top Obras Sociales',
        'Ranking de Obras Sociales',
        ['#', 'Obra Social', 'Cirugías'],
        topOS.map((o, idx) => [idx + 1, o.name, o.count]),
        { boldCols: [1, 2], centerCols: [0] }
    );

    // 7. Top Módulos
    addInstitutionalSheet(
        'Top Modulos',
        'Ranking de Módulos y Tasa de Realización',
        ['#', 'Módulo / Tipo de Cirugía', 'Cantidad', 'Realizadas', 'Suspendidas', 'Tasa Realización'],
        topModulos.map((m, idx) => {
            const comp = moduloCompletionRate.find(c => c.fullName === m.fullName);
            return [idx + 1, m.fullName, m.count, comp?.realizadas || 0, comp?.suspendidas || 0, `${comp?.rate || 0}%`];
        }),
        { boldCols: [1, 5], centerCols: [0, 5] }
    );

    // 8. Volumen Mensual
    addInstitutionalSheet(
        'Volumen Mensual',
        'Volumen Mensual de Cirugías',
        ['Mes', 'Total Cargadas', 'Realizadas', 'Suspendidas', '% Realización'],
        monthlyVolume.map(v => [
            v.month,
            v.total,
            v.realizadas,
            v.suspendidas,
            v.total > 0 ? `${((v.realizadas / v.total) * 100).toFixed(1)}%` : '0%'
        ]),
        { boldCols: [0, 4], centerCols: [0, 4] }
    );

    // Descargar archivo .xlsx
    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Metricas_Quirurgicas_Sanatorio_Argentino_${new Date().toISOString().split('T')[0]}.xlsx`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * 2. EXPORTACIÓN PDF INSTITUCIONAL CON ESTÉTICA CALIDAD-QOAG Y LOGO
 * ═══════════════════════════════════════════════════════════════════════════
 */
export async function exportSurgicalMetricsPdf(payload) {
    const {
        periodLabel,
        prevPeriodLabel,
        preSurgeryContactMetrics,
        confirmacionRate,
        prevConfRate,
        confDelta,
        totalMessages,
        prevTotalMsg,
        msgDelta,
        uniquePhones,
        prevUniquePhones,
        phonesDelta,
        chatsInitiated,
        prevChatsInitiated,
        initDelta,
        responseRate,
        realizadas,
        prevRealizadas,
        suspendidas,
        prevSuspendidas,
        totalSurgeries,
        eventsCount,
        dailyMessagesData,
        pipelineData,
        messagesByLine,
        topTransitions,
        topMedicos,
        topOS,
        topModulos,
        moduloCompletionRate,
        medicoModuloCross,
        monthlyVolume
    } = payload;

    const { default: jsPDF } = await import('jspdf');
    const { default: autoTable } = await import('jspdf-autotable');

    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 14;
    const colW = pageW - margin * 2;
    const generatedStr = new Date().toLocaleString('es-AR', {
        day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });

    const logoDataUrl = await loadLogoDataUrl();

    // ─── ENCABEZADO INSTITUCIONAL (PÁGINA 1) ───
    doc.setFillColor(...PDF_THEME.navy);
    doc.rect(0, 0, pageW, 30, 'F');
    doc.setFillColor(...PDF_THEME.accent);
    doc.rect(0, 30, pageW, 2, 'F');

    if (logoDataUrl) {
        try {
            doc.addImage(logoDataUrl, 'PNG', margin, 5, 20, 20);
        } catch {
            // Continuar sin bloquear si falla imagen
        }
    }

    const titleX = logoDataUrl ? margin + 24 : margin;
    doc.setTextColor(...PDF_THEME.white);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text('PANEL DE MÉTRICAS QUIRÚRGICAS · ADM-QUI', titleX, 12.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(186, 230, 253);
    doc.text('Sanatorio Argentino · Innovación y Transformación Digital', titleX, 18.8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(226, 232, 240);
    doc.text(cleanPdfText(`Período: ${periodLabel} · Comparativo: ${prevPeriodLabel} · Emitido: ${generatedStr} hs`), titleX, 24.5);

    let y = 37;

    // ─── 4 TARJETAS KPI HERO ───
    const heroCards = [
        {
            label: 'CONTACTO >= 24HS',
            value: `${preSurgeryContactMetrics.onTimeRate}%`,
            sub: `${preSurgeryContactMetrics.onTimeCount}/${preSurgeryContactMetrics.total} a tiempo · ${preSurgeryContactMetrics.noContactCount} sin cont.`,
            accent: PDF_THEME.success
        },
        {
            label: 'TASA CONFIRMACIÓN',
            value: `${confirmacionRate}%`,
            sub: `${realizadas} realizadas · ${suspendidas} suspendidas`,
            accent: PDF_THEME.accent
        },
        {
            label: 'MENSAJES WHATSAPP',
            value: Number(totalMessages || 0).toLocaleString('es-AR'),
            sub: `${Number(uniquePhones || 0).toLocaleString('es-AR')} pacientes · Resp: ${responseRate}%`,
            accent: PDF_THEME.navySoft
        },
        {
            label: 'TOTAL CIRUGÍAS',
            value: Number(totalSurgeries || 0).toLocaleString('es-AR'),
            sub: `Anticip. prom.: ${preSurgeryContactMetrics.avgLeadHours} hs`,
            accent: PDF_THEME.navy
        }
    ];

    const gap = 3.5;
    const cardW = (colW - gap * 3) / 4;
    const cardH = 22;

    heroCards.forEach((card, idx) => {
        const x = margin + idx * (cardW + gap);
        doc.setFillColor(...PDF_THEME.cardBg);
        doc.setDrawColor(...PDF_THEME.border);
        doc.setLineWidth(0.3);
        doc.roundedRect(x, y, cardW, cardH, 2.5, 2.5, 'FD');

        doc.setFillColor(...card.accent);
        doc.rect(x, y, cardW, 1.6, 'F');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.5);
        doc.setTextColor(...PDF_THEME.mutedText);
        doc.text(card.label, x + 3, y + 6);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(13);
        doc.setTextColor(...PDF_THEME.darkText);
        doc.text(cleanPdfText(card.value), x + 3, y + 13.5);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.4);
        doc.setTextColor(...PDF_THEME.bodyText);
        doc.text(cleanPdfText(card.sub), x + 3, y + 18.8, { maxWidth: cardW - 6 });
    });

    y += cardH + 6;

    // Helper título de sección institucional
    const sectionTitle = (title, accentColor = PDF_THEME.navy) => {
        if (y > pageH - 42) {
            doc.addPage();
            y = 18;
        }
        y += 3;
        doc.setFillColor(...accentColor);
        doc.roundedRect(margin, y, colW, 7, 1.5, 1.5, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.8);
        doc.setTextColor(...PDF_THEME.white);
        doc.text(cleanPdfText(title), margin + 3.5, y + 4.8);
        doc.setTextColor(...PDF_THEME.darkText);
        y += 10;
    };

    const baseTableOpts = {
        margin: { left: margin, right: margin },
        theme: 'grid',
        headStyles: { fillColor: PDF_THEME.navy, textColor: PDF_THEME.white, fontSize: 7.8, fontStyle: 'bold' },
        bodyStyles: { fontSize: 7.6, textColor: PDF_THEME.darkText, cellPadding: 2.3 },
        alternateRowStyles: { fillColor: PDF_THEME.cardBg }
    };

    // ── 1. KPIs Principales ──
    sectionTitle('1. INDICADORES CLAVE DE RENDIMIENTO (EXCLUYE HEMODINAMIA Y FERTILIDAD)', PDF_THEME.navy);
    autoTable(doc, {
        ...baseTableOpts,
        startY: y,
        head: [['Indicador', 'Valor Actual', 'Período Anterior', 'Variación']],
        body: [
            ['Contacto Pre-Quirúrgico (>= 24hs antes)', `${preSurgeryContactMetrics.onTimeRate}%`, `${preSurgeryContactMetrics.prevOnTimeRate}%`, `${preSurgeryContactMetrics.deltaOnTime}%`],
            ['Cirugías Contactadas en Tiempo (>= 24hs)', `${preSurgeryContactMetrics.onTimeCount} de ${preSurgeryContactMetrics.total}`, '-', '-'],
            ['Cirugías con Contacto Tardío (< 24hs)', String(preSurgeryContactMetrics.lateCount), '-', '-'],
            ['Cirugías Sin Contacto Registrado', String(preSurgeryContactMetrics.noContactCount), '-', '-'],
            ['Turnos Agregados < 24hs (Excluidos SLA)', String(preSurgeryContactMetrics.excludedLastMinuteCount), '-', '-'],
            ['Anticipación Promedio de Contacto', `${preSurgeryContactMetrics.avgLeadHours} hs`, '-', '-'],
            ['Tasa de Confirmación de Cirugías', `${confirmacionRate}%`, `${prevConfRate.toFixed(1)}%`, `${confDelta}%`],
            ['Total Mensajes WhatsApp', String(totalMessages), String(prevTotalMsg), `${msgDelta}%`],
            ['Pacientes Contactados (Únicos)', String(uniquePhones), String(prevUniquePhones), `${phonesDelta}%`],
            ['Chats Iniciados por Admisión', String(chatsInitiated), String(prevChatsInitiated), `${initDelta}%`],
            ['Tasa de Respuesta de Pacientes', `${responseRate}%`, '-', '-'],
            ['Cirugías Realizadas', String(realizadas), String(prevRealizadas), '-'],
            ['Cirugías Suspendidas', String(suspendidas), String(prevSuspendidas), '-'],
            ['Total Cirugías Controlables en Sistema', String(totalSurgeries), '-', '-'],
            ['Eventos Auditados del Pipeline', String(eventsCount), '-', '-']
        ],
        columnStyles: {
            0: { fontStyle: 'bold', cellWidth: 78 },
            1: { halign: 'right', fontStyle: 'bold' },
            2: { halign: 'right' },
            3: { halign: 'right', fontStyle: 'bold' }
        }
    });
    y = doc.lastAutoTable.finalY + 5;

    // ── 2. Mensajes Diarios ──
    if (dailyMessagesData.length > 0) {
        sectionTitle('2. EVOLUCIÓN DIARIA DE MENSAJERÍA WHATSAPP', PDF_THEME.accent);
        autoTable(doc, {
            ...baseTableOpts,
            startY: y,
            headStyles: { ...baseTableOpts.headStyles, fillColor: PDF_THEME.accent },
            head: [['Día', 'Enviados', 'Recibidos', 'Total Mensajes', 'Chats Iniciados']],
            body: dailyMessagesData.map(d => [d.day, String(d.outgoing), String(d.incoming), String(d.outgoing + d.incoming), String(d.initiated)]),
            columnStyles: {
                0: { fontStyle: 'bold' },
                1: { halign: 'right' },
                2: { halign: 'right' },
                3: { halign: 'right', fontStyle: 'bold' },
                4: { halign: 'right' }
            }
        });
        y = doc.lastAutoTable.finalY + 5;
    }

    // ── 3. Pipeline de Cirugías ──
    if (pipelineData.length > 0) {
        sectionTitle('3. PIPELINE DE CIRUGÍAS (DISTRIBUCIÓN POR ESTADO)', PDF_THEME.navySoft);
        autoTable(doc, {
            ...baseTableOpts,
            startY: y,
            head: [['Estado', 'Cantidad', '% del Total']],
            body: pipelineData.map(p => [
                cleanPdfText(p.name),
                String(p.value),
                totalSurgeries > 0 ? `${((p.value / totalSurgeries) * 100).toFixed(1)}%` : '0%'
            ]),
            columnStyles: { 0: { fontStyle: 'bold' }, 1: { halign: 'right', fontStyle: 'bold' }, 2: { halign: 'right' } }
        });
        y = doc.lastAutoTable.finalY + 5;
    }

    // ── 4. Mensajes por Línea WhatsApp ──
    if (messagesByLine.length > 0) {
        sectionTitle('4. DISTRIBUCIÓN DE MENSAJES POR LÍNEA WHATSAPP', PDF_THEME.accent);
        autoTable(doc, {
            ...baseTableOpts,
            startY: y,
            headStyles: { ...baseTableOpts.headStyles, fillColor: PDF_THEME.accent },
            head: [['Línea WhatsApp', 'Enviados', 'Recibidos', 'Total']],
            body: messagesByLine.map(l => [cleanPdfText(l.name), String(l.outgoing), String(l.incoming), String(l.outgoing + l.incoming)]),
            columnStyles: { 0: { fontStyle: 'bold' }, 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right', fontStyle: 'bold' } }
        });
        y = doc.lastAutoTable.finalY + 5;
    }

    // ── 5. Top Transiciones ──
    if (topTransitions.length > 0) {
        sectionTitle('5. TRANSICIONES MÁS FRECUENTES DEL PIPELINE', PDF_THEME.navy);
        autoTable(doc, {
            ...baseTableOpts,
            startY: y,
            head: [['Transición', 'Cantidad']],
            body: topTransitions.map(t => [cleanPdfText(t.name), String(t.count)]),
            columnStyles: { 0: { fontStyle: 'bold' }, 1: { halign: 'right', fontStyle: 'bold', cellWidth: 28 } }
        });
        y = doc.lastAutoTable.finalY + 5;
    }

    // ── 6. Top Médicos ──
    if (topMedicos.length > 0) {
        sectionTitle('6. TOP MÉDICOS POR CANTIDAD DE CIRUGÍAS', PDF_THEME.navySoft);
        autoTable(doc, {
            ...baseTableOpts,
            startY: y,
            head: [['#', 'Médico', 'Cirugías']],
            body: topMedicos.map((m, i) => [String(i + 1), cleanPdfText(m.fullName || m.name), String(m.count)]),
            columnStyles: { 0: { cellWidth: 12, halign: 'center' }, 1: { fontStyle: 'bold' }, 2: { cellWidth: 24, halign: 'right', fontStyle: 'bold' } }
        });
        y = doc.lastAutoTable.finalY + 5;
    }

    // ── 7. Top Obras Sociales ──
    if (topOS.length > 0) {
        sectionTitle('7. TOP OBRAS SOCIALES', PDF_THEME.accent);
        autoTable(doc, {
            ...baseTableOpts,
            startY: y,
            headStyles: { ...baseTableOpts.headStyles, fillColor: PDF_THEME.accent },
            head: [['#', 'Obra Social', 'Cirugías']],
            body: topOS.map((o, i) => [String(i + 1), cleanPdfText(o.name), String(o.count)]),
            columnStyles: { 0: { cellWidth: 12, halign: 'center' }, 1: { fontStyle: 'bold' }, 2: { cellWidth: 24, halign: 'right', fontStyle: 'bold' } }
        });
        y = doc.lastAutoTable.finalY + 5;
    }

    // ── 8. Top Módulos ──
    if (topModulos.length > 0) {
        sectionTitle('8. TOP MÓDULOS / TIPOS DE CIRUGÍA Y REALIZACIÓN', PDF_THEME.navy);
        autoTable(doc, {
            ...baseTableOpts,
            startY: y,
            head: [['#', 'Módulo', 'Total', 'Realizadas', 'Suspendidas', 'Pend.', 'Tasa Realiz.']],
            body: topModulos.map((m, i) => {
                const comp = moduloCompletionRate.find(c => c.fullName === m.fullName);
                return [
                    String(i + 1),
                    cleanPdfText(m.fullName),
                    String(m.count),
                    String(comp?.realizadas ?? '-'),
                    String(comp?.suspendidas ?? '-'),
                    String(comp?.pendientes ?? '-'),
                    comp?.rate !== undefined ? `${comp.rate}%` : '-'
                ];
            }),
            columnStyles: {
                0: { cellWidth: 9, halign: 'center' },
                1: { fontStyle: 'bold' },
                2: { halign: 'right', fontStyle: 'bold' },
                3: { halign: 'right' },
                4: { halign: 'right' },
                5: { halign: 'right' },
                6: { halign: 'right', fontStyle: 'bold' }
            }
        });
        y = doc.lastAutoTable.finalY + 5;
    }

    // ── 9. Cruce Médico × Módulo ──
    if (medicoModuloCross?.matrix?.length > 0) {
        sectionTitle('9. CRUCE MÉDICO x TIPO DE CIRUGÍA', PDF_THEME.navySoft);
        const crossHead = ['Médico', ...medicoModuloCross.modulos.map(m => cleanPdfText(m.length > 14 ? m.slice(0, 14) + '...' : m))];
        const crossBody = medicoModuloCross.matrix.map(row => [
            cleanPdfText(row.medico),
            ...medicoModuloCross.modulos.map(mod => (row[mod] > 0 ? String(row[mod]) : '-'))
        ]);
        autoTable(doc, {
            ...baseTableOpts,
            startY: y,
            head: [crossHead],
            body: crossBody,
            headStyles: { fillColor: PDF_THEME.navySoft, textColor: PDF_THEME.white, fontSize: 6.5, fontStyle: 'bold' },
            bodyStyles: { fontSize: 6.8, halign: 'center', cellPadding: 2 },
            columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 40 } }
        });
        y = doc.lastAutoTable.finalY + 5;
    }

    // ── 10. Volumen Mensual ──
    if (monthlyVolume.length > 0) {
        sectionTitle('10. VOLUMEN MENSUAL DE CIRUGÍAS (ÚLTIMOS 12 MESES)', PDF_THEME.navy);
        autoTable(doc, {
            ...baseTableOpts,
            startY: y,
            head: [['Mes', 'Total Cargadas', 'Realizadas', 'Suspendidas', '% Realización']],
            body: monthlyVolume.map(m => [
                cleanPdfText(m.month),
                String(m.total),
                String(m.realizadas),
                String(m.suspendidas),
                m.total > 0 ? `${((m.realizadas / m.total) * 100).toFixed(1)}%` : '-'
            ]),
            columnStyles: {
                0: { fontStyle: 'bold' },
                1: { halign: 'right', fontStyle: 'bold' },
                2: { halign: 'right' },
                3: { halign: 'right' },
                4: { halign: 'right', fontStyle: 'bold' }
            }
        });
        y = doc.lastAutoTable.finalY + 5;
    }

    // ── 11. Auditoría de Contacto Pre-Quirúrgico (>= 24hs) ──
    if (preSurgeryContactMetrics.rows.length > 0) {
        sectionTitle('11. AUDITORÍA DE CONTACTO PRE-QUIRÚRGICO (REGLA >= 24 HS PREVIAS)', PDF_THEME.success);
        autoTable(doc, {
            ...baseTableOpts,
            startY: y,
            headStyles: { fillColor: PDF_THEME.navy, textColor: PDF_THEME.white, fontSize: 6.8, fontStyle: 'bold' },
            bodyStyles: { fontSize: 6.6, cellPadding: 2 },
            head: [['Fecha Cx', 'Paciente', 'Teléfono', 'Médico', 'SLA 24hs', '1er Contacto', 'Anticip.', 'Evidencia']],
            body: preSurgeryContactMetrics.rows.slice(0, 150).map(r => [
                r.fechaCirugia,
                cleanPdfText(r.nombre.length > 22 ? r.nombre.slice(0, 22) + '...' : r.nombre),
                cleanPdfText(r.telefono),
                cleanPdfText(r.medico.length > 16 ? r.medico.slice(0, 16) + '...' : r.medico),
                r.slaStatus === 'on_time' ? 'CUMPLIÓ (>=24h)' : r.slaStatus === 'late' ? 'TARDÍO (<24h)' : 'SIN CONTACTO',
                r.firstContactTs ? new Date(r.firstContactTs).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '-',
                r.hoursBefore !== null ? `${r.hoursBefore} hs` : '-',
                cleanPdfText(r.firstContactSource)
            ]),
            didParseCell: (data) => {
                if (data.section === 'body' && data.column.index === 4) {
                    const txt = String(data.cell.raw || '');
                    if (txt.includes('CUMPLI')) {
                        data.cell.styles.textColor = PDF_THEME.success;
                        data.cell.styles.fontStyle = 'bold';
                    } else if (txt.includes('TARD')) {
                        data.cell.styles.textColor = PDF_THEME.warning;
                        data.cell.styles.fontStyle = 'bold';
                    } else {
                        data.cell.styles.textColor = PDF_THEME.danger;
                        data.cell.styles.fontStyle = 'bold';
                    }
                }
            }
        });
    }

    // ─── PIE DE PÁGINA INSTITUCIONAL EN TODAS LAS PÁGINAS ───
    const totalPages = doc.internal.getNumberOfPages();
    for (let p = 1; p <= totalPages; p++) {
        doc.setPage(p);
        doc.setDrawColor(...PDF_THEME.border);
        doc.setLineWidth(0.3);
        doc.line(margin, pageH - 12, pageW - margin, pageH - 12);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(...PDF_THEME.mutedText);
        doc.text(
            `Sanatorio Argentino · Innovación y Transformación Digital · Panel de Métricas Quirúrgicas (ADM-QUI)`,
            margin,
            pageH - 7.5
        );
        doc.text(`Página ${p} de ${totalPages}`, pageW - margin, pageH - 7.5, { align: 'right' });
    }

    doc.save(`Reporte_Metricas_Quirurgicas_Sanatorio_Argentino_${new Date().toISOString().split('T')[0]}.pdf`);
}
