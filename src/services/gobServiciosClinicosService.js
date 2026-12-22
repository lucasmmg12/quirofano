/**
 * Servicio de Gobernanza de Datos para Servicios Clínicos:
 * - TRAUMATOLOGIA (Consultas, Franjas, Cirugías, Conversión Quirúrgica, Derivaciones RX/TAC/Kinesio)
 * - CARDIOLOGIA (Consultas, ECG, ECG Chequeo, Ecodoppler Cardiológico/Vascular, Ergometría, Holter/MAPA, Interconsultas, Hemodinamia/Cardiovascular)
 */
import { supabase } from '../lib/supabase';

const loadExcelJS = async () => {
    const mod = await import('exceljs');
    return mod?.default?.Workbook ? mod.default : (mod?.Workbook ? mod : mod?.default);
};

const EXCEL_PALETTE = {
    headerNavy: 'FF0D3B66',
    headerBlue: 'FF1E40AF',
    periodBannerBg: 'FFFEF3C7',
    periodBannerText: 'FF92400E',
    periodBannerBorder: 'FFF59E0B',
    white: 'FFFFFFFF',
    textMain: 'FF0F172A',
    textMuted: 'FF64748B',
    zebraBg: 'FFF8FAFC',
    borderLight: 'FFE2E8F0',
    borderMedium: 'FFCBD5E1',
    okBg: 'FFECFDF5',
    okText: 'FF065F46',
    warnBg: 'FFFFFBEB',
    warnText: 'FFB45309',
    dangerBg: 'FFFEF2F2',
    dangerText: 'FFB91C1C',
};

export function normalizeProviderKey(name) {
    return String(name || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/\([^)]*\)/g, ' ')
        .replace(/\b(DR|DRA|LIC|PROF|SSL\d+|SEDE\s*\d+|SSLS|SSFS|ECOCARDIO|CARDIOLOGIA|CHEQUEO)\b\.?/g, ' ')
        .replace(/[^A-Z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Empareja un nombre de cirujano (ej. "MUÑOZ CARRATU, MATIAS ALEJANDRO")
 * contra la lista de nombres de agenda de consultorio (ej. "MUÑOZ CARRATU MATIAS").
 */
export function matchProviderName(rawName, candidateNames = []) {
    const norm = normalizeProviderKey(rawName);
    if (!norm) return null;

    const normTokens = norm.split(' ').filter(t => t.length >= 2);
    if (normTokens.length === 0) return null;

    // 1. Exacto normalizado
    for (const c of candidateNames) {
        if (normalizeProviderKey(c) === norm) return c;
    }

    // 2. Primer apellido + al menos 1 token de nombre propio
    const firstSurname = normTokens[0];
    const commaIdx = String(rawName || '').indexOf(',');
    const givenTokens = commaIdx >= 0
        ? normalizeProviderKey(String(rawName).slice(commaIdx + 1)).split(' ').filter(t => t.length >= 2)
        : normTokens.slice(1);

    let best = null;
    let bestScore = 0;

    for (const c of candidateNames) {
        const cNorm = normalizeProviderKey(c);
        const cTokens = cNorm.split(' ').filter(t => t.length >= 2);
        if (cTokens.length === 0) continue;
        if (cTokens[0] !== firstSurname) continue;

        const cSet = new Set(cTokens);
        let givenHits = 0;
        for (const gt of givenTokens) {
            if (cSet.has(gt)) givenHits++;
        }
        if (givenHits === 0 && givenTokens.length > 0) continue;

        let totalHits = 0;
        for (const tk of normTokens) {
            if (cSet.has(tk)) totalHits++;
        }
        const score = givenHits * 10 + totalHits;
        if (score > bestScore) {
            bestScore = score;
            best = c;
        }
    }

    return best;
}

export function getMonthListBetween(desde, hasta) {
    if (!desde || !hasta) return [];
    const [y1, m1] = desde.slice(0, 7).split('-').map(Number);
    const [y2, m2] = hasta.slice(0, 7).split('-').map(Number);
    const out = [];
    let y = y1;
    let m = m1;
    while (y < y2 || (y === y2 && m <= m2)) {
        out.push(`${y}-${String(m).padStart(2, '0')}`);
        if (m === 12) { y++; m = 1; } else { m++; }
    }
    return out;
}

export async function fetchServicioProduccionMensual(servicio, fechaDesde, fechaHasta) {
    const ymDesde = (fechaDesde || '2025-11-01').slice(0, 7);
    const ymHasta = (fechaHasta || new Date().toISOString().slice(0, 10)).slice(0, 7);

    const allRows = [];
    let page = 0;
    const pageSize = 1000;
    let hasMore = true;

    while (hasMore) {
        const { data, error } = await supabase
            .from('gob_servicio_produccion_mensual')
            .select('*')
            .eq('servicio', servicio)
            .gte('anio_mes', ymDesde)
            .lte('anio_mes', ymHasta)
            .range(page * pageSize, (page + 1) * pageSize - 1);

        if (error) throw error;
        if (data && data.length > 0) {
            allRows.push(...data);
            hasMore = data.length === pageSize;
            page++;
        } else {
            hasMore = false;
        }
    }
    return allRows;
}

export async function fetchServicioFranjasConfig(servicio) {
    const { data, error } = await supabase
        .from('gob_servicio_franjas_config')
        .select('*')
        .eq('servicio', servicio)
        .order('prestador', { ascending: true });
    if (error) throw error;
    return data || [];
}

export async function upsertServicioFranjaConfig({ servicio, prestador, franjas_semanales, sede_principal, subespecialidad }) {
    const { data, error } = await supabase
        .from('gob_servicio_franjas_config')
        .upsert({
            servicio,
            prestador: String(prestador || '').trim().toUpperCase(),
            franjas_semanales: Number(franjas_semanales) || 1,
            sede_principal: sede_principal || null,
            subespecialidad: subespecialidad || null,
            updated_at: new Date().toISOString(),
        }, { onConflict: 'servicio,prestador' })
        .select()
        .single();
    if (error) throw error;
    return data;
}

export function isAsistenciaPresenteValida(asistencia) {
    const a = String(asistencia || '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .trim();
    if (!a) return false;
    if (a.includes('AUSEN') || a.includes('CANCEL') || a.includes('ANULAD') || a.includes('REPROGRAM') || a.includes('NO ASIST')) {
        return false;
    }
    return a.includes('PRESENTE') || a.includes('SOBRETURNO') || a.includes('URGENCI') || a.includes('ATENDID') || a.includes('REALIZAD');
}

export async function fetchServicioProcedimientosDetalle(servicio, categoria, fechaDesde, fechaHasta, prestador = null) {
    const allRows = [];
    let page = 0;
    const pageSize = 1000;
    let hasMore = true;

    while (hasMore) {
        let q = supabase
            .from('gob_servicio_procedimientos_detalle')
            .select('*')
            .eq('servicio', servicio)
            .gte('fecha', fechaDesde)
            .lte('fecha', fechaHasta)
            .order('fecha', { ascending: true })
            .range(page * pageSize, (page + 1) * pageSize - 1);
        if (Array.isArray(categoria) && categoria.length > 0) {
            q = q.in('categoria', categoria);
        } else if (typeof categoria === 'string' && categoria) {
            q = q.eq('categoria', categoria);
        }
        if (prestador) {
            q = q.eq('prestador', String(prestador).trim().toUpperCase());
        }

        const { data, error } = await q;
        if (error) {
            console.warn('[fetchServicioProcedimientosDetalle] Error:', error.message);
            break;
        }
        if (data && data.length > 0) {
            allRows.push(...data);
            hasMore = data.length === pageSize && allRows.length < 25000;
            page++;
        } else {
            hasMore = false;
        }
    }
    return allRows;
}

/**
 * Carga cirugías / procedimientos desde `surgeries` para cruzar contra Traumatología o Cardiología (Hemodinamia / Cardiovascular).
 */
export async function fetchServicioSurgeries(fechaDesde, fechaHasta) {
    const allRows = [];
    let page = 0;
    const pageSize = 1000;
    let hasMore = true;

    while (hasMore) {
        const { data, error } = await supabase
            .from('surgeries')
            .select('*')
            .gte('fecha_cirugia', fechaDesde)
            .lte('fecha_cirugia', fechaHasta)
            .range(page * pageSize, (page + 1) * pageSize - 1);

        if (error) throw error;
        if (data && data.length > 0) {
            allRows.push(...data);
            hasMore = data.length === pageSize && allRows.length < 15000;
            page++;
        } else {
            hasMore = false;
        }
    }
    return allRows;
}

export function isSurgerySuspended(s) {
    return s.ausente === '1' || s.status === 'rojo' || Boolean(s.motivo && String(s.motivo).trim());
}

/**
 * Doble condición estricta para Cirugías de Traumatología (+ Neurocirugía de columna):
 * Solo se contabilizan cirugías realizadas por prestadores cuya especialidad declarada en SALUS
 * es Ortopedia/Traumatología o Neurocirugía (excluyendo plásticos/maxilofaciales como Peñate, Herrero Archilla, etc.).
 */
export function isTraumaSurgery(s, knownTraumaProviders = []) {
    if (!s) return false;
    const nom = (s.nombre || '').trim().toUpperCase();
    if (nom.startsWith('BLOQUE')) return false;
    const grp = (s.grupo_agendas || '').toUpperCase();
    if (grp.includes('HEMODINAMIA') || grp.includes('HEMOTERAPIA')) return false;

    const medico = (s.medico || '').trim();
    if (knownTraumaProviders && knownTraumaProviders.length > 0) {
        return Boolean(medico && matchProviderName(medico, knownTraumaProviders));
    }

    // Fallback mínimo solo si no llegó padrón de prestadores
    const d = `${s.descripcion || ''} ${s.modulo || ''}`
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    if (d.includes('MAMA') || d.includes('HERNIA') || d.includes('UTER') || d.includes('CERVIX')) return false;
    return (
        d.includes('ARTROSCOPIA') || d.includes('ARTRODESIS') || d.includes('FRACTURA') ||
        d.includes('OSTEOTOMIA') || d.includes('HALLUX') || d.includes('RODILLA') ||
        d.includes('HOMBRO') || d.includes('CADERA') || d.includes('COLUMNA') ||
        d.includes('LIGAMENTO') || d.includes('MENISCO') || d.includes('OSTEOSINTESIS') ||
        d.includes('MANGUITO') || d.includes('TUNEL CARPIANO') || d.includes('REEMPLAZO TOTAL')
    );
}

/**
 * Cirugía Cardiovascular de Quirófano (EXCLUYE explícitamente Hemodinamia,
 * ya que Hemodinamia se mide por separado desde VLISE_Visitas / Grupo Agenda HEMODINAMIA).
 */
export function isCirugiaCardiovascular(s) {
    if (!s) return false;
    const nom = (s.nombre || '').trim().toUpperCase();
    if (nom.startsWith('BLOQUE')) return false;
    const grp = (s.grupo_agendas || '').toUpperCase();
    if (grp.includes('HEMODINAMIA') || grp.includes('HEMOTERAPIA')) return false;
    const d = `${s.descripcion || ''} ${s.modulo || ''}`
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    if (d.includes('CORONARIOGRAF') || d.includes('CATETERISMO') || d.includes('ANGIOPLASTIA') || d.includes('ESTUDIO ELECTROFISIOL')) {
        return false;
    }
    return (
        d.includes('BYPASS CORONARIO') || d.includes('CIRUGIA CARDIOVASCULAR') ||
        d.includes('MARCAPASO') || d.includes('VALVULA') || d.includes('AORTA') ||
        d.includes('CARDIOVASC') || d.includes('PERICARD') || d.includes('ENDARTERECTOMIA')
    );
}

// Alias de compatibilidad
export const isCardioOrHemoSurgery = isCirugiaCardiovascular;

function applyInstitutionalBanner(ws, { title, subtitle, periodoBanner, numCols }) {
    const safeCols = Math.max(3, numCols);
    const r1 = ws.addRow(['SANATORIO ARGENTINO · DIRECCIÓN MÉDICA & GOBERNANZA DE DATOS']);
    r1.height = 28;
    ws.mergeCells(1, 1, 1, safeCols);
    const c1 = ws.getCell(1, 1);
    c1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_PALETTE.headerNavy } };
    c1.font = { name: 'Calibri', size: 13, bold: true, color: { argb: EXCEL_PALETTE.white } };
    c1.alignment = { vertical: 'middle', horizontal: 'center' };

    const r2 = ws.addRow([`${title.toUpperCase()} — ${subtitle.toUpperCase()}`]);
    r2.height = 22;
    ws.mergeCells(2, 1, 2, safeCols);
    const c2 = ws.getCell(2, 1);
    c2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_PALETTE.headerBlue } };
    c2.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: EXCEL_PALETTE.white } };
    c2.alignment = { vertical: 'middle', horizontal: 'center' };

    const r3 = ws.addRow([periodoBanner]);
    r3.height = 25;
    ws.mergeCells(3, 1, 3, safeCols);
    const c3 = ws.getCell(3, 1);
    c3.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_PALETTE.periodBannerBg } };
    c3.font = { name: 'Calibri', size: 10, bold: true, color: { argb: EXCEL_PALETTE.periodBannerText } };
    c3.alignment = { vertical: 'middle', horizontal: 'center' };
    c3.border = {
        top: { style: 'medium', color: { argb: EXCEL_PALETTE.periodBannerBorder } },
        bottom: { style: 'medium', color: { argb: EXCEL_PALETTE.periodBannerBorder } },
        left: { style: 'thin', color: { argb: EXCEL_PALETTE.periodBannerBorder } },
        right: { style: 'thin', color: { argb: EXCEL_PALETTE.periodBannerBorder } },
    };

    const fechaEmision = new Date().toLocaleString('es-AR');
    const r4 = ws.addRow([`Emitido: ${fechaEmision}  |  Fuente: SALUS (VLISE_Visitas) + Quirófano (Supabase)  |  Sistema ADM-QUI · Calidad-QOAG`]);
    r4.height = 18;
    ws.mergeCells(4, 1, 4, safeCols);
    const c4 = ws.getCell(4, 1);
    c4.font = { name: 'Calibri', size: 9, italic: true, color: { argb: EXCEL_PALETTE.textMuted } };
    c4.alignment = { vertical: 'middle', horizontal: 'center' };

    ws.addRow([]); // fila 5 vacía separadora
}

function styleTableHeader(row) {
    row.height = 24;
    row.eachCell((cell) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_PALETTE.headerNavy } };
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: EXCEL_PALETTE.white } };
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        cell.border = {
            top: { style: 'thin', color: { argb: EXCEL_PALETTE.borderMedium } },
            bottom: { style: 'thin', color: { argb: EXCEL_PALETTE.borderMedium } },
            left: { style: 'thin', color: { argb: EXCEL_PALETTE.borderMedium } },
            right: { style: 'thin', color: { argb: EXCEL_PALETTE.borderMedium } },
        };
    });
}

function styleDataRow(row, rowIndex, { numericCols = new Set(), statusCols = new Set(), boldFirst = false } = {}) {
    row.height = 20;
    const isZebra = rowIndex % 2 === 1;
    row.eachCell({ includeEmpty: true }, (cell, colNum) => {
        cell.font = {
            name: 'Calibri',
            size: 10,
            bold: boldFirst && colNum === 1,
            color: { argb: EXCEL_PALETTE.textMain },
        };
        if (isZebra) {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_PALETTE.zebraBg } };
        }
        cell.border = {
            top: { style: 'thin', color: { argb: EXCEL_PALETTE.borderLight } },
            bottom: { style: 'thin', color: { argb: EXCEL_PALETTE.borderLight } },
            left: { style: 'thin', color: { argb: EXCEL_PALETTE.borderLight } },
            right: { style: 'thin', color: { argb: EXCEL_PALETTE.borderLight } },
        };

        const val = cell.value;
        if (typeof val === 'number' || numericCols.has(colNum)) {
            cell.alignment = { vertical: 'middle', horizontal: 'right' };
            if (typeof val === 'number') {
                cell.numFmt = Number.isInteger(val) ? '#,##0' : '#,##0.0';
            }
        } else {
            cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
        }

        if (statusCols.has(colNum) && typeof val === 'string') {
            const u = val.toUpperCase();
            cell.alignment = { vertical: 'middle', horizontal: 'center' };
            if (u.includes('OK') || u.includes('META')) {
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_PALETTE.okBg } };
                cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: EXCEL_PALETTE.okText } };
            } else if (u.includes('SIN CIRUG') || u.includes('AUSENTISMO')) {
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_PALETTE.dangerBg } };
                cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: EXCEL_PALETTE.dangerText } };
            } else if (u.includes('BAJO') || u.includes('SEGUIMIENTO') || u.includes('MEJORAR')) {
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_PALETTE.warnBg } };
                cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: EXCEL_PALETTE.warnText } };
            }
        }
    });
}

function setColumnWidths(ws, widths = []) {
    widths.forEach((w, idx) => {
        ws.getColumn(idx + 1).width = w;
    });
}

function sanitizeCellValue(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return Number.isFinite(v) ? v : '';
    // Quitar caracteres de control XML inválidos para Excel (.xlsx)
    return String(v).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
}

/**
 * Exporta un archivo Excel institucional con ExcelJS (formato oficial Sanatorio Argentino Calidad-QOAG).
 * Soporta hoja opcional de Evolución Mensual (sincronizada con el gráfico/filtro activo en pantalla).
 */
export async function exportServicioExcel({
    filename,
    tituloServicio = 'Servicio Clínico',
    periodoBanner = '',
    resumenRows = [],
    evolucionRows = [],
    evolucionSubtitle = 'Evolución Mensual (Gráfico)',
    prestadoresRows = [],
    prestadoresSubtitle = 'Base de Prestadores',
    detalleRows = [],
    detalleSheetName = 'Detalle Procedimientos',
    detalleSubtitle = 'Detalle Nominal de Procedimientos, Admisión y Cirugía',
    extraDetalleSheets = [],
    indicadoresRows = [],
    metodologiaRows = [],
}) {
    const ExcelJS = await loadExcelJS();
    if (!ExcelJS || !ExcelJS.Workbook) {
        throw new Error('No se pudo inicializar el motor ExcelJS. Recargá la página (Ctrl+Shift+R) e intentá nuevamente.');
    }
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Sanatorio Argentino · Gobernanza de Datos';
    wb.created = new Date();

    const bannerText = sanitizeCellValue(periodoBanner || `PERÍODO ANALIZADO · ${tituloServicio}`);
    const safeTitle = sanitizeCellValue(tituloServicio);
    let sheetIdx = 1;

    // ─── HOJA 1: RESUMEN EJECUTIVO ───
    const ws1 = wb.addWorksheet(`${sheetIdx++}. Resumen Ejecutivo`, { views: [{ state: 'frozen', ySplit: 6 }] });
    applyInstitutionalBanner(ws1, { title: safeTitle, subtitle: 'Resumen Ejecutivo', periodoBanner: bannerText, numCols: 3 });
    setColumnWidths(ws1, [42, 22, 48]);
    const h1 = ws1.addRow(['Indicador Clave', 'Valor', 'Referencia / Lectura']);
    styleTableHeader(h1);
    const cleanResumen = resumenRows.filter(r => Array.isArray(r) && r.length >= 2 && r[0] !== 'Indicador' && !String(r[0]).startsWith('Servicio de ') && r[0] !== 'Período analizado');
    cleanResumen.forEach((r, idx) => {
        const row = ws1.addRow([sanitizeCellValue(r[0]), sanitizeCellValue(r[1]), sanitizeCellValue(r[2])]);
        styleDataRow(row, idx, { numericCols: new Set([2]), boldFirst: true });
    });

    // ─── HOJA 2 (OPCIONAL): EVOLUCIÓN MENSUAL DEL GRÁFICO ───
    if (Array.isArray(evolucionRows) && evolucionRows.length > 0) {
        const wsEv = wb.addWorksheet(`${sheetIdx++}. Evolución Mensual`, { views: [{ state: 'frozen', ySplit: 6 }] });
        const eHeaders = Object.keys(evolucionRows[0] || { Mes: '' });
        applyInstitutionalBanner(wsEv, { title: safeTitle, subtitle: sanitizeCellValue(evolucionSubtitle), periodoBanner: bannerText, numCols: eHeaders.length });
        setColumnWidths(wsEv, eHeaders.map((h, i) => (i === 0 ? 16 : Math.max(16, Math.min(28, h.length + 4)))));
        const hEv = wsEv.addRow(eHeaders);
        styleTableHeader(hEv);
        const eNumericCols = new Set(eHeaders.map((_, i) => (i > 0 ? i + 1 : -1)).filter(x => x > 0));
        evolucionRows.forEach((obj, idx) => {
            const isTotal = String(obj[eHeaders[0]] || '').toUpperCase() === 'TOTAL';
            const row = wsEv.addRow(eHeaders.map(k => sanitizeCellValue(obj[k])));
            styleDataRow(row, idx, { numericCols: eNumericCols, boldFirst: true });
            if (isTotal) {
                row.eachCell({ includeEmpty: true }, (cell) => {
                    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_PALETTE.periodBannerBg } };
                    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: EXCEL_PALETTE.periodBannerText } };
                });
            }
        });
        wsEv.autoFilter = { from: { row: 6, column: 1 }, to: { row: 6 + evolucionRows.length, column: eHeaders.length } };
    }

    // ─── HOJA: PRESTADORES ───
    const ws2 = wb.addWorksheet(`${sheetIdx++}. Prestadores`, { views: [{ state: 'frozen', ySplit: 6 }] });
    const pHeaders = Object.keys(prestadoresRows[0] || { Prestador: '' });
    applyInstitutionalBanner(ws2, { title: safeTitle, subtitle: sanitizeCellValue(prestadoresSubtitle), periodoBanner: bannerText, numCols: pHeaders.length });
    setColumnWidths(ws2, pHeaders.map((h, i) => (i === 0 ? 34 : (h === 'Sede' || h === 'Alerta' ? 24 : 15))));
    const h2 = ws2.addRow(pHeaders);
    styleTableHeader(h2);
    const pStatusCols = new Set(pHeaders.map((h, i) => (h === 'Alerta' ? i + 1 : -1)).filter(x => x > 0));
    const pNumericCols = new Set(pHeaders.map((h, i) => (i > 1 && h !== 'Alerta' && h !== 'Ámbito' ? i + 1 : -1)).filter(x => x > 0));
    prestadoresRows.forEach((obj, idx) => {
        const row = ws2.addRow(pHeaders.map(k => sanitizeCellValue(obj[k])));
        styleDataRow(row, idx, { numericCols: pNumericCols, statusCols: pStatusCols, boldFirst: true });
    });
    if (prestadoresRows.length > 0 && pHeaders.length > 0) {
        ws2.autoFilter = { from: { row: 6, column: 1 }, to: { row: 6 + prestadoresRows.length, column: pHeaders.length } };
    }

    // ─── HOJA (OPCIONAL): DETALLE NOMINAL DE PROCEDIMIENTOS / ADMISIÓN / CIRUGÍA ───
    const allDetalleSheets = [];
    if (Array.isArray(detalleRows) && detalleRows.length > 0) {
        allDetalleSheets.push({ sheetName: detalleSheetName, subtitle: detalleSubtitle, rows: detalleRows });
    }
    if (Array.isArray(extraDetalleSheets) && extraDetalleSheets.length > 0) {
        extraDetalleSheets.forEach(s => {
            if (s && Array.isArray(s.rows) && s.rows.length > 0) {
                allDetalleSheets.push(s);
            }
        });
    }
    for (const detSheet of allDetalleSheets) {
        const safeDetName = `${sheetIdx++}. ${detSheet.sheetName || 'Detalle'}`.slice(0, 31);
        const wsDet = wb.addWorksheet(safeDetName, { views: [{ state: 'frozen', ySplit: 6 }] });
        const dHeaders = Object.keys(detSheet.rows[0] || { Fecha: '' });
        applyInstitutionalBanner(wsDet, { title: safeTitle, subtitle: sanitizeCellValue(detSheet.subtitle || 'Detalle Nominal'), periodoBanner: bannerText, numCols: dHeaders.length });
        setColumnWidths(wsDet, dHeaders.map((h) => {
            const u = h.toUpperCase();
            if (u.includes('COMENTARIO') || u.includes('PROCEDIMIENTO') || u.includes('PRESTACI') || u.includes('MOTIVO')) return 38;
            if (u.includes('PACIENTE') || u.includes('PRESTADOR') || u.includes('CIRUJANO') || u.includes('OBRA SOCIAL')) return 28;
            if (u.includes('FECHA') || u.includes('ADMISI') || u.includes('SEDE') || u.includes('AGENDA')) return 18;
            return 14;
        }));
        const hDet = wsDet.addRow(dHeaders);
        styleTableHeader(hDet);
        const dStatusCols = new Set(dHeaders.map((h, i) => (h.toUpperCase().includes('ESTADO') || h.toUpperCase().includes('ASISTENCIA') ? i + 1 : -1)).filter(x => x > 0));
        detSheet.rows.forEach((obj, idx) => {
            const row = wsDet.addRow(dHeaders.map(k => sanitizeCellValue(obj[k])));
            styleDataRow(row, idx, { statusCols: dStatusCols, boldFirst: true });
        });
        wsDet.autoFilter = { from: { row: 6, column: 1 }, to: { row: 6 + detSheet.rows.length, column: dHeaders.length } };
    }

    // ─── HOJA: INDICADORES ───
    if (Array.isArray(indicadoresRows) && indicadoresRows.length > 0) {
        const ws3 = wb.addWorksheet(`${sheetIdx++}. Indicadores`, { views: [{ state: 'frozen', ySplit: 6 }] });
        const iHeaders = Object.keys(indicadoresRows[0] || { Categoría: '', Indicador: '' });
        applyInstitutionalBanner(ws3, { title: safeTitle, subtitle: 'Matriz de Indicadores', periodoBanner: bannerText, numCols: iHeaders.length });
        setColumnWidths(ws3, iHeaders.map((h) => (h === 'Fórmula' ? 38 : (h === 'Indicador' ? 32 : (h === 'Objetivo Inicial' ? 26 : 20)))));
        const h3 = ws3.addRow(iHeaders);
        styleTableHeader(h3);
        const iStatusCols = new Set(iHeaders.map((h, i) => (h === 'Estado' ? i + 1 : -1)).filter(x => x > 0));
        indicadoresRows.forEach((obj, idx) => {
            const row = ws3.addRow(iHeaders.map(k => sanitizeCellValue(obj[k])));
            styleDataRow(row, idx, { statusCols: iStatusCols, boldFirst: true });
        });
        ws3.autoFilter = { from: { row: 6, column: 1 }, to: { row: 6 + indicadoresRows.length, column: iHeaders.length } };
    }

    // ─── HOJA: METODOLOGÍA ───
    if (Array.isArray(metodologiaRows) && metodologiaRows.length > 1) {
        const ws4 = wb.addWorksheet(`${sheetIdx++}. Metodología`, { views: [{ state: 'frozen', ySplit: 6 }] });
        const mHeaderRow = metodologiaRows[0] || ['Tema', 'Definición', 'Uso práctico', 'Alerta'];
        applyInstitutionalBanner(ws4, { title: safeTitle, subtitle: 'Metodología y Criterios Clínicos', periodoBanner: bannerText, numCols: mHeaderRow.length });
        setColumnWidths(ws4, [28, 48, 40, 42]);
        const h4 = ws4.addRow(mHeaderRow);
        styleTableHeader(h4);
        metodologiaRows.slice(1).forEach((r, idx) => {
            const row = ws4.addRow(r.map(sanitizeCellValue));
            styleDataRow(row, idx, { boldFirst: true });
        });
    }

    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
