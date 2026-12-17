/**
 * Servicio de Gobernanza de Datos para Servicios Clínicos:
 * - TRAUMATOLOGIA (Consultas, Franjas, Cirugías, Conversión Quirúrgica, Derivaciones RX/TAC/Kinesio)
 * - CARDIOLOGIA (Consultas, ECG, ECG Chequeo, Ecodoppler Cardiológico/Vascular, Ergometría, Holter/MAPA, Interconsultas, Hemodinamia/Cardiovascular)
 */
import { supabase } from '../lib/supabase';
import * as XLSX from 'xlsx';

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
            .select('id, nombre, fecha_cirugia, medico, modulo, descripcion, status, ausente, motivo, grupo_agendas')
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

export function isTraumaSurgery(s, knownTraumaProviders = []) {
    if (!s) return false;
    const nom = (s.nombre || '').trim().toUpperCase();
    if (nom.startsWith('BLOQUE')) return false;
    const grp = (s.grupo_agendas || '').toUpperCase();
    if (grp.includes('HEMODINAMIA') || grp.includes('HEMOTERAPIA')) return false;

    const medico = (s.medico || '').trim();
    if (medico && matchProviderName(medico, knownTraumaProviders)) return true;

    const d = `${s.descripcion || ''} ${s.modulo || ''}`
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    if (d.includes('MAMA') || d.includes('HERNIA') || d.includes('UTER') || d.includes('CERVIX')) return false;
    return (
        d.includes('ARTROSCOPIA') || d.includes('ARTRODESIS') || d.includes('FRACTURA') ||
        d.includes('OSTEOTOMIA') || d.includes('HALLUX') || d.includes('RODILLA') ||
        d.includes('HOMBRO') || d.includes('CADERA') || d.includes('COLUMNA') ||
        d.includes('LIGAMENTO') || d.includes('MENISCO') || d.includes('OSTEOSINTESIS') ||
        d.includes('MANGUITO') || d.includes('TUNEL CARPIANO') || d.includes('EXTRACCION DE MATERIAL') ||
        d.includes('CLAVICULA') || d.includes('FEMUR') || d.includes('TOBILLO') || d.includes('CODO') ||
        d.includes('MUNECA') || d.includes('LUXACION') || d.includes('REEMPLAZO TOTAL')
    );
}

export function isCardioOrHemoSurgery(s) {
    if (!s) return false;
    const nom = (s.nombre || '').trim().toUpperCase();
    if (nom.startsWith('BLOQUE')) return false;
    const grp = (s.grupo_agendas || '').toUpperCase();
    if (grp.includes('HEMODINAMIA')) return true;
    const d = `${s.descripcion || ''} ${s.modulo || ''}`
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    return (
        d.includes('BYPASS CORONARIO') || d.includes('CARDIO') || d.includes('MARCAPASO') ||
        d.includes('ANGIOPLASTIA') || d.includes('CORONARIOGRAF') || d.includes('CATETERISMO') ||
        d.includes('VALVULA') || d.includes('STENT') || d.includes('ABLACION')
    );
}

/**
 * Exporta un archivo Excel profesional de 4 hojas (Resumen, Base Prestadores, Indicadores, Metodologia)
 * replicando la estructura institucional de Sanatorio Argentino.
 */
export function exportServicioExcel({ filename, resumenRows, prestadoresRows, indicadoresRows, metodologiaRows }) {
    const wb = XLSX.utils.book_new();

    const ws1 = XLSX.utils.aoa_to_sheet(resumenRows);
    ws1['!cols'] = [{ wch: 40 }, { wch: 18 }, { wch: 38 }];
    XLSX.utils.book_append_sheet(wb, ws1, 'Resumen');

    const ws2 = XLSX.utils.json_to_sheet(prestadoresRows);
    ws2['!cols'] = Object.keys(prestadoresRows[0] || {}).map((k, i) => ({ wch: i === 0 ? 34 : 18 }));
    XLSX.utils.book_append_sheet(wb, ws2, 'Base Prestadores');

    const ws3 = XLSX.utils.json_to_sheet(indicadoresRows);
    ws3['!cols'] = [{ wch: 22 }, { wch: 28 }, { wch: 36 }, { wch: 22 }, { wch: 18 }, { wch: 24 }, { wch: 16 }];
    XLSX.utils.book_append_sheet(wb, ws3, 'Indicadores');

    const ws4 = XLSX.utils.aoa_to_sheet(metodologiaRows);
    ws4['!cols'] = [{ wch: 26 }, { wch: 46 }, { wch: 38 }, { wch: 40 }];
    XLSX.utils.book_append_sheet(wb, ws4, 'Metodologia');

    XLSX.writeFile(wb, filename);
}
