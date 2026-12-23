/**
 * altasService.js — Servicio para Altas Administrativas
 * CRUD + estadísticas para el control de altas desde SALUS
 */

import { supabase } from '../lib/supabase';

/**
 * Estados posibles del control de altas administrativas
 */
export const ALTA_ESTADOS = {
    'Procesada':        { label: 'Procesada',        color: '#8B5CF6', bg: '#F5F3FF', icon: '📄' },
    'En auditoria':     { label: 'En auditoría',     color: '#F59E0B', bg: '#FFFBEB', icon: '🔍' },
    'Prórroga':         { label: 'Prórroga',         color: '#F97316', bg: '#FFF7ED', icon: '⏳' },
    'Con presupuesto':  { label: 'Con presupuesto',  color: '#EC4899', bg: '#FDF2F8', icon: '💰' },
    'Alta Adm':         { label: 'Alta Adm',         color: '#10B981', bg: '#ECFDF5', icon: '✅' },
    'Alta Adm. Parcial':{ label: 'Alta Adm. Parcial',color: '#0D9488', bg: '#CCFBF1', icon: '✂️' },
    'Suspendida':       { label: 'Suspendida',       color: '#EF4444', bg: '#FEF2F2', icon: '⛔' },
    'Particular':       { label: 'Particular',       color: '#6B7280', bg: '#F3F4F6', icon: '👤' },
    'Interconsulta':    { label: 'Interconsulta',    color: '#3B82F6', bg: '#EFF6FF', icon: '🔄' },
    'Vacío':            { label: 'Vacío',            color: '#94A3B8', bg: '#F8FAFC', icon: '◽' },
    'Pasa al mes que viene': { label: 'Pasa al mes que viene', color: '#6366F1', bg: '#E0E7FF', icon: '⏭️' },

};

/**
 * Calcula el estado efectivo de una ficha de alta administrativa (idéntica regla a AltasPanel).
 * Devuelve el nombre del estado (ej. 'Alta Adm', 'Particular', 'Vacío', etc.).
 */
export function resolveEffectiveAltaEstado(alta, siblingEntries = null) {
    if (!alta) return 'Vacío';
    if (alta._effectiveEstado) return alta._effectiveEstado;

    let cliente = alta.cliente;
    let control_adm_finalizado = alta.control_adm_finalizado;
    let observaciones = alta.observaciones;
    let estado = alta.estado;

    if (Array.isArray(siblingEntries) && siblingEntries.length > 0) {
        for (const e of siblingEntries) {
            if (!cliente && e.cliente) cliente = e.cliente;
            if (!control_adm_finalizado && e.control_adm_finalizado) control_adm_finalizado = e.control_adm_finalizado;
            if (!observaciones && e.observaciones) observaciones = e.observaciones;
            if (!estado && e.estado && e.estado !== 'Vacío') estado = e.estado;
        }
    }

    const rawCliente = (cliente || '').trim();
    const isParticular = !rawCliente || !/^\d{2,3}/.test(rawCliente) || rawCliente.includes('042') || rawCliente.toUpperCase().includes('PARTICULAR');
    const finalCtrlAdm = (control_adm_finalizado || '').trim().toLowerCase();
    const isCtrlAdmSi = finalCtrlAdm === 'sí' || finalCtrlAdm === 'si' || finalCtrlAdm === 's'
        || finalCtrlAdm === 'true' || finalCtrlAdm === '1' || finalCtrlAdm === 'yes';
    const isCtrlAdmNo = finalCtrlAdm === 'no' || finalCtrlAdm === 'n' || finalCtrlAdm === 'false' || finalCtrlAdm === '0';
    const obsHasAltaAdm = (observaciones || '').toLowerCase().includes('alta adm');

    let effectiveEstado = estado;
    if (effectiveEstado === 'Alta Adm' && isCtrlAdmNo) {
        effectiveEstado = isParticular ? 'Particular' : 'Vacío';
    } else if (!effectiveEstado) {
        if (isCtrlAdmSi || (!isCtrlAdmNo && obsHasAltaAdm)) {
            effectiveEstado = 'Alta Adm';
        } else if (isParticular) {
            effectiveEstado = 'Particular';
        } else {
            effectiveEstado = 'Vacío';
        }
    }
    return effectiveEstado || 'Vacío';
}

/**
 * Indica si una ficha tiene estado efectivo "Vacío" (o sin estado asignado).
 */
export function isAltaRowEstadoVacio(alta, siblingEntries = null) {
    const eff = resolveEffectiveAltaEstado(alta, siblingEntries);
    return !eff || eff === 'Vacío';
}

// IDs de duplicados accidentales generados por el desfase de zona horaria para CARRIZO DIAZ, MAXIMO
export const STUCK_DUPLICATES_TO_PURGE = [
    'e1865294-b900-429b-82c3-6399315ce858', // P2
    '498ad3f5-9861-4be2-aa33-8f60b1a15439', // P3
    'e8fe4295-f0ed-4398-aadd-460dedc1b74b'  // P4
];
let purgedDuplicatesOnce = false;

/**
 * Obtiene altas administrativas con filtros
 * Paginación automática para superar el límite de 1000 filas de Supabase
 */
export async function fetchAltas({ fromDate, toDate, search } = {}) {
    const PAGE_SIZE = 1000;
    let allData = [];
    let from = 0;
    let hasMore = true;

    while (hasMore) {
        let query = supabase
            .from('altas_administrativas')
            .select('*')
            .order('fecha_ingreso', { ascending: false })
            .range(from, from + PAGE_SIZE - 1);

        const hasGlobalSearch = search && search.trim().length >= 2;

        if (!hasGlobalSearch) {
            if (fromDate && toDate) {
                // Mostrar únicamente admisiones que ingresaron en el mes seleccionado
                // O que tuvieron alta dentro del mes seleccionado.
                // Los pacientes sin fecha_alta (internados o altas sin cerrar) aparecen SOLO en su mes de ingreso
                // y no se arrastran a todos los meses posteriores.
                query = query.or(
                    `and(fecha_ingreso.gte.${fromDate},fecha_ingreso.lte.${toDate}),and(fecha_alta.gte.${fromDate},fecha_alta.lte.${toDate})`
                );
            } else if (fromDate) {
                query = query.or(`fecha_ingreso.gte.${fromDate},fecha_alta.gte.${fromDate}`);
            } else if (toDate) {
                query = query.lte('fecha_ingreso', toDate);
            }
        }
        if (search) {
            // Sanitizar: escapar caracteres especiales de PostgREST para que la búsqueda
            // no se rompa con comas, paréntesis, puntos, etc.
            const sanitized = search
                .replace(/\\/g, '\\\\')
                .replace(/\(/g, '\\(')
                .replace(/\)/g, '\\)')
                .replace(/%/g, '\\%')
                .trim()
                .replace(/[\s,]+/g, '%');
            query = query.or(`paciente.ilike.%${sanitized}%,doctor.ilike.%${sanitized}%,cliente.ilike.%${sanitized}%,numero_admision.ilike.%${sanitized}%`);
        }

        const { data, error } = await query;
        if (error) throw error;

        // Purga automática en segundo plano de los IDs duplicados en la base de datos
        if (!purgedDuplicatesOnce) {
            purgedDuplicatesOnce = true;
            supabase
                .from('altas_administrativas')
                .delete()
                .in('id', STUCK_DUPLICATES_TO_PURGE)
                .then(() => {})
                .catch(() => {});
        }

        const rows = data || [];
        // Filtro por frontend: No mostrar admisiones con especialidad CHEQUEO que empiecen con A
        // REGLA NUEVO CIRCUITO FICHAS FÍSICAS (01/10/2026 en adelante):
        // Toda admisión con fecha_ingreso >= 01/10/2026 solo ingresa a Control de Altas si ya fue entregada formalmente por Recepción (7:00 hs)
        const filteredRows = rows.filter(row => {
            if (row.id && STUCK_DUPLICATES_TO_PURGE.includes(row.id)) {
                return false;
            }
            if (row.numero_admision?.toUpperCase().startsWith('A') && row.especialidad?.toUpperCase() === 'CHEQUEO') {
                return false;
            }
            if (row.fecha_ingreso && row.fecha_ingreso >= '2026-10-01') {
                const ctrlSi = ['si', 'sí', 's', '1', 'true'].includes((row.control_adm_finalizado || '').trim().toLowerCase());
                // Si ya fue entregada por Recepción O ya tiene Control Adm finalizado ('Si') en SALUS, mostrarla siempre
                return row.ficha_estado === 'entregada' || ctrlSi;
            }
            return true;
        });
        allData = allData.concat(filteredRows);
        hasMore = rows.length === PAGE_SIZE;
        from += PAGE_SIZE;
    }

    return allData;
}

/**
 * Obtener historial de internaciones de un paciente por DNI
 */
export async function fetchHistorialInternaciones(numeroDocumento) {
    if (!numeroDocumento) return [];
    try {
        const { data, error } = await supabase
            .from('altas_administrativas')
            .select('*')
            .eq('numero_documento', numeroDocumento)
            .order('fecha_ingreso', { ascending: false });
        if (error) throw error;
        return data || [];
    } catch (err) {
        console.error('fetchHistorialInternaciones error:', err);
        return [];
    }
}

/**
 * Genera un número de admisión único con sufijo -P1, -P2, etc. para la continuación/prórroga de una admisión
 */
export async function generateNextNumeroAdmision(baseNum) {
    if (!baseNum) return null;
    const cleanBase = baseNum.replace(/-P\d*$/i, '');

    const { data: existing } = await supabase
        .from('altas_administrativas')
        .select('numero_admision')
        .ilike('numero_admision', `${cleanBase}%`);

    let maxP = 0;
    if (existing && existing.length > 0) {
        existing.forEach(row => {
            const numStr = row.numero_admision || '';
            const match = numStr.match(/-P(\d+)$/i);
            if (match) {
                const val = parseInt(match[1], 10);
                if (val > maxP) maxP = val;
            } else if (numStr.toLowerCase().endsWith('-p')) {
                if (maxP < 1) maxP = 1;
            }
        });
    }
    return `${cleanBase}-P${maxP + 1}`;
}

/**
 * Actualiza el estado de un alta
 */
export async function updateAltaEstado(id, estado, operador = 'operador', selectedMonth = null) {
    // Si el registro tiene devolución activa, limpiar los campos de devolución
    const { data: current } = await supabase
        .from('altas_administrativas')
        .select('*')
        .eq('id', id)
        .single();

    let updatePayload = { estado, operador };
    if (estado === 'Alta Adm') {
        updatePayload.fecha_alta_adm = new Date().toISOString().split('T')[0];
    } else if (!estado || estado === 'Vacío') {
        updatePayload.fecha_alta_adm = null;
    }
    if (!estado || estado === 'Vacío') {
        const isAlreadyTransferred = !!(current?.traspaso_id || current?.facturada || current?.estado_fac === 'Facturada');
        const isDevueltaFac = !!((current?.devolucion_id || current?.devuelta_at) && (current?.estado_fac === 'Devuelta' || (!current?.traspasada_at || (current?.devuelta_at && current?.devuelta_at > current?.traspasada_at))));
        if (isAlreadyTransferred && !isDevueltaFac) {
            throw new Error('No se puede colocar en estado "Vacío" una ficha que ya fue enviada/traspasada a Facturación.');
        }
        // Si estaba en el carrito de traspaso, quitarla automáticamente porque nada con estado "Vacío" puede enviarse
        if (current?.en_carrito_traspaso) {
            updatePayload.en_carrito_traspaso = false;
            updatePayload.carrito_traspaso_por = null;
            updatePayload.carrito_traspaso_at = null;
        }
    }
    // Nota: NO limpiar devolucion_id ni estado_fac='Devuelta' al editar el estado en Administración;
    // la ficha debe permanecer habilitada para reenvío a Facturación hasta que se genere un nuevo Traspaso.

    // Lógica de "Prórroga" y "Alta Adm. Parcial" para crear continuación el mes que viene
    let duplicateRecord = null;
    if (estado === 'Prórroga' || estado === 'Alta Adm. Parcial') {
        // La ficha original siempre queda como "Alta Adm. Parcial"
        updatePayload.estado = 'Alta Adm. Parcial';

        // Extraer año y mes directamente evitando desfases por huso horario UTC
        let y, m;
        if (typeof current.fecha_ingreso === 'string' && current.fecha_ingreso.includes('-')) {
            const parts = current.fecha_ingreso.split('T')[0].split('-');
            y = parseInt(parts[0], 10);
            m = parseInt(parts[1], 10); // 1-12
        } else {
            const d = new Date(current.fecha_ingreso || Date.now());
            y = d.getFullYear();
            m = d.getMonth() + 1;
        }
        const nextY = m === 12 ? y + 1 : y;
        const nextM = m === 12 ? 1 : m + 1;
        const nextMonthDateOnly = `${nextY}-${String(nextM).padStart(2, '0')}-01`;
        const nextMonthStart = `${nextMonthDateOnly}T00:00:00.000Z`;
        const altaDateOnly = typeof current.fecha_alta === 'string' ? current.fecha_alta.split('T')[0] : null;

        // Crear prórroga si aún no tiene fecha de alta médica O si el alta médica ocurrió en el mes siguiente (cruza mes)
        if (!altaDateOnly || altaDateOnly >= nextMonthDateOnly) {
            const cleanBase = (current.numero_admision || '').replace(/-P\d*$/i, '');
            const { data: existingNextMonth } = await supabase
                .from('altas_administrativas')
                .select('id')
                .ilike('numero_admision', `${cleanBase}-P%`)
                .gte('fecha_ingreso', nextMonthDateOnly)
                .limit(1);

            if (!existingNextMonth || existingNextMonth.length === 0) {
                const newNumeroAdmision = await generateNextNumeroAdmision(current.numero_admision);

                const { id: oldId, created_at, updated_at, ...rest } = current;
                duplicateRecord = {
                    ...rest,
                    numero_admision: newNumeroAdmision,
                    fecha_ingreso: nextMonthStart,
                    fecha_alta: altaDateOnly && altaDateOnly >= nextMonthDateOnly ? current.fecha_alta : null,
                    estado: estado === 'Prórroga' ? 'Prórroga' : null,
                    estado_fac: 'Pendiente',
                    notas_internas: (current.notas_internas ? current.notas_internas + '\n\n' : '') + `[Corte Manual] ${estado} arrastrada desde ${new Date(current.fecha_ingreso).toLocaleDateString('es-AR')}`,
                    en_carrito_traspaso: false,
                    carrito_traspaso_por: null,
                    carrito_traspaso_at: null,
                    traspaso_id: null,
                    traspasada_at: null,
                    traspasada_por: null,
                    facturada: false,
                    facturada_at: null,
                    usuario_facturo: null,
                    cantidad_facturas: 0,
                    responsable_fac: null,
                    facturacion_cerrada_hasta: null,
                    devolucion_id: null,
                    devuelta_at: null,
                    devuelta_por: null,
                    en_carrito_devolucion: false,
                    carrito_devolucion_por: null,
                    carrito_devolucion_at: null,
                    en_carrito_rendicion: false,
                    carrito_rendicion_por: null,
                    carrito_rendicion_at: null,
                    rendicion_garantia_id: null
                };
            }
        }
    }

    const { data, error } = await supabase
        .from('altas_administrativas')
        .update(updatePayload)
        .eq('id', id)
        .select()
        .single();
    if (error) throw error;

    if (duplicateRecord) {
        const { error: insertErr } = await supabase
            .from('altas_administrativas')
            .insert(duplicateRecord);
        if (insertErr) throw insertErr;
    }

    return data;
}

/**
 * Actualiza notas internas de un alta
 */
export async function updateAltaNotas(id, notas_internas) {
    const { data, error } = await supabase
        .from('altas_administrativas')
        .update({ notas_internas })
        .eq('id', id)
        .select()
        .single();
    if (error) throw error;
    return data;
}

/**
 * Actualiza el responsable manual de un alta (override sobre auto-match)
 */
export async function updateAltaResponsable(id, responsable_override) {
    const { data, error } = await supabase
        .from('altas_administrativas')
        .update({ responsable_override: responsable_override || null })
        .eq('id', id)
        .select()
        .single();
    if (error) throw error;
    return data;
}

/**
 * Obtiene estadísticas de altas por estado (paginado)
 */
export async function getAltasStats(fromDate, toDate) {
    const PAGE_SIZE = 1000;
    let allData = [];
    let from = 0;
    let hasMore = true;

    while (hasMore) {
        let query = supabase
            .from('altas_administrativas')
            .select('estado')
            .range(from, from + PAGE_SIZE - 1);

        if (toDate) query = query.lte('fecha_ingreso', toDate);
        if (fromDate) {
            if (toDate) {
                query = query.or(`fecha_ingreso.gte.${fromDate},fecha_alta.gte.${fromDate},and(fecha_alta.is.null,fecha_ingreso.lte.${toDate})`);
            } else {
                query = query.or(`fecha_ingreso.gte.${fromDate},fecha_alta.gte.${fromDate},fecha_alta.is.null`);
            }
        }

        const { data, error } = await query;
        if (error) throw error;

        const rows = data || [];
        allData = allData.concat(rows);
        hasMore = rows.length === PAGE_SIZE;
        from += PAGE_SIZE;
    }

    const stats = {};
    for (const key of Object.keys(ALTA_ESTADOS)) {
        stats[key] = 0;
    }
    allData.forEach(row => {
        if (stats[row.estado] !== undefined) stats[row.estado]++;
        else stats[row.estado] = 1;
    });
    stats._total = allData.length;
    return stats;
}

// ─── Estados de Facturación ───
export const FACTURACION_ESTADOS = {
    'Pendiente':    { label: 'Pendiente de repartir', color: '#94A3B8', bg: '#F8FAFC', icon: '⏳' },
    'PENDIENTE':    { label: 'PENDIENTE',             color: '#64748B', bg: '#F1F5F9', icon: '📝' },
    'En proceso':   { label: 'En proceso',   color: '#F59E0B', bg: '#FFFBEB', icon: '🔄' },
    'Falta biopsia':{ label: 'Falta biopsia',color: '#D946EF', bg: '#FDF4FF', icon: '🔬' },
    'Alta prox. mes':{label: 'Alta prox. mes',color:'#6366F1', bg: '#EEF2FF', icon: '⏭️' },
    'Hc incompleta':{ label: 'Hc incompleta',color: '#F97316', bg: '#FFF7ED', icon: '📄' },
    'Sin alta adm': { label: 'Sin alta adm', color: '#8B5CF6', bg: '#F5F3FF', icon: '⛔' },
    'Parcial':      { label: 'Parcial',      color: '#0EA5E9', bg: '#F0F9FF', icon: '✂️' },
    'Facturada':    { label: 'Facturada',    color: '#10B981', bg: '#ECFDF5', icon: '✅' },
    'Devuelta':     { label: 'Devuelta',     color: '#EF4444', bg: '#FEF2F2', icon: '⚠️' },
    'Suspendida':   { label: 'Suspendida',   color: '#EF4444', bg: '#FEF2F2', icon: '⛔' },
};

// ─── Facturación Internada ───

/**
 * Obtiene las líneas de concepto facturadas para una admisión
 */
export async function fetchFacturacionDetalle(numeroAdmision) {
    const { data, error } = await supabase
        .from('facturacion_internada')
        .select('*')
        .eq('numero_admision', numeroAdmision)
        .order('fecha_factura', { ascending: true });

    if (error) throw error;
    return data || [];
}

/**
 * Obtiene altas con datos de facturación:
 *   - Traspasadas (tienen traspaso_id)
 *   - Suspendidas (estado = 'Suspendida') → viajan directo sin traspaso físico
 */
export async function fetchAltasFacturacion({ fromDate, toDate, search } = {}) {
    const PAGE_SIZE = 1000;
    let allData = [];
    let from = 0;
    let hasMore = true;

    while (hasMore) {
        let query = supabase
            .from('altas_administrativas')
            .select('*')
            .or('traspaso_id.not.is.null,estado.eq.Suspendida,facturada.eq.true,estado_fac.eq.Facturada')
            .order('fecha_ingreso', { ascending: false })
            .range(from, from + PAGE_SIZE - 1);

        if (toDate) query = query.lte('fecha_ingreso', toDate);
        if (fromDate) {
            query = query.or(`fecha_ingreso.gte.${fromDate},fecha_alta.gte.${fromDate}`);
        }
        if (search) {
            const sanitized = search
                .replace(/\\/g, '\\\\')
                .replace(/\(/g, '\\(')
                .replace(/\)/g, '\\)')
                .replace(/%/g, '\\%')
                .trim()
                .replace(/[\s,]+/g, '%');
            query = query.or(`paciente.ilike.%${sanitized}%,doctor.ilike.%${sanitized}%,cliente.ilike.%${sanitized}%,numero_admision.ilike.%${sanitized}%`);
        }

        const { data, error } = await query;
        if (error) throw error;

        const rows = data || [];
        // Filtro por frontend: No mostrar admisiones con especialidad CHEQUEO que empiecen con A
        const filteredRows = rows.filter(row => 
            !(row.numero_admision?.toUpperCase().startsWith('A') && row.especialidad?.toUpperCase() === 'CHEQUEO')
        );
        allData = allData.concat(filteredRows);
        hasMore = rows.length === PAGE_SIZE;
        from += PAGE_SIZE;
    }

    // Si se especificó una búsqueda por texto (ej: "1655" o apellido del paciente),
    // traer también las admisiones hermanas/gemelas de esos pacientes (ej: T008847 con PED00001655)
    // para que el frontend pueda unificarlas y reconocer si ya fueron facturadas.
    if (search && allData.length > 0) {
        const patients = [...new Set(allData.map(r => r.paciente).filter(Boolean))];
        if (patients.length > 0 && patients.length <= 50) {
            const { data: siblings } = await supabase
                .from('altas_administrativas')
                .select('*')
                .in('paciente', patients)
                .or('traspaso_id.not.is.null,estado.eq.Suspendida,facturada.eq.true,estado_fac.eq.Facturada');

            if (siblings && siblings.length > 0) {
                const existingIds = new Set(allData.map(r => r.id));
                for (const sib of siblings) {
                    if (!existingIds.has(sib.id)) {
                        allData.push(sib);
                    }
                }
            }
        }
    }

    // Deduplicación estricta por numero_admision para evitar filas duplicadas o pisadas (autosalud)
    // Facturación recibe únicamente los registros traspasados/despachados en el carrito o suspendidos
    const mapByAdmision = new Map();
    for (const row of allData) {
        const key = (row.numero_admision || row.id).trim().toUpperCase();
        if (!mapByAdmision.has(key)) {
            mapByAdmision.set(key, row);
        } else {
            const existing = mapByAdmision.get(key);
            // Dar prioridad al registro que posee traspaso_id activo o estado_fac procesado/facturado
            const existingScore = (existing.traspaso_id ? 10 : 0) + (existing.estado_fac === 'Facturada' ? 5 : 0);
            const newScore = (row.traspaso_id ? 10 : 0) + (row.estado_fac === 'Facturada' ? 5 : 0);
            if (newScore > existingScore) {
                mapByAdmision.set(key, row);
            } else if (newScore === existingScore) {
                const existingDate = new Date(existing.created_at || existing.fecha_ingreso || 0);
                const newDate = new Date(row.created_at || row.fecha_ingreso || 0);
                if (newDate > existingDate) {
                    mapByAdmision.set(key, row);
                }
            }
        }
    }
    allData = Array.from(mapByAdmision.values());

    // Deduplicación preventiva de prórrogas/cortes de mes (-P1, -P2):
    // Si la admisión base ya está presente y facturada (o tiene facturas), descartar el registro duplicado -P no facturado
    const baseFacturadas = new Set(
        allData
            .filter(r => r.facturada || (r.cantidad_facturas && r.cantidad_facturas > 0))
            .map(r => (r.numero_admision || '').trim().toUpperCase())
    );

    allData = allData.filter(row => {
        const num = (row.numero_admision || '').trim().toUpperCase();
        const pMatch = num.match(/^(.+)-P\d+$/i);
        if (pMatch) {
            const baseNum = pMatch[1];
            // Si la base ya existe y está facturada, y este -P no está facturado, se descarta para evitar duplicidad
            if (baseFacturadas.has(baseNum) && !row.facturada) {
                return false;
            }
        }
        return true;
    });

    if (search) {
        const s = search.toLowerCase().trim();
        // Guardar pacientes que coincidieron directamente con la búsqueda
        const matchedPatients = new Set(
            allData
                .filter(a =>
                    (a.paciente || '').toLowerCase().includes(s) ||
                    (a.doctor || '').toLowerCase().includes(s) ||
                    (a.cliente || '').toLowerCase().includes(s) ||
                    (a.numero_admision || '').toLowerCase().includes(s)
                )
                .map(a => (a.paciente || '').trim().toUpperCase())
                .filter(Boolean)
        );

        // Conservar tanto las admisiones que coinciden directamente como sus hermanas de mismo paciente
        allData = allData.filter(a => {
            const pac = (a.paciente || '').trim().toUpperCase();
            return matchedPatients.has(pac) ||
                (a.paciente || '').toLowerCase().includes(s) ||
                (a.doctor || '').toLowerCase().includes(s) ||
                (a.cliente || '').toLowerCase().includes(s) ||
                (a.numero_admision || '').toLowerCase().includes(s);
        });
    }

    return allData;
}

/**
 * Actualiza el estado de facturación
 */
export async function updateEstadoFac(id, estado_fac, operador = 'operador') {
    const { data, error } = await supabase
        .from('altas_administrativas')
        .update({ estado_fac, operador })
        .eq('id', id)
        .select()
        .single();
    if (error) throw error;

    // Sincronizar también admisiones hermanas/gemelas del mismo paciente y fecha de ingreso
    if (data?.paciente && data?.fecha_ingreso) {
        await supabase
            .from('altas_administrativas')
            .update({ estado_fac, operador })
            .eq('paciente', data.paciente)
            .eq('fecha_ingreso', data.fecha_ingreso)
            .neq('id', id);
    }

    return data;
}

/**
 * Actualiza el responsable de facturación
 */
export async function updateResponsableFac(id, responsable_fac) {
    const { data: current } = await supabase
        .from('altas_administrativas')
        .select('estado_fac')
        .eq('id', id)
        .single();

    let updatePayload = { responsable_fac };
    if (responsable_fac && (!current?.estado_fac || current.estado_fac === 'Pendiente')) {
        updatePayload.estado_fac = 'En proceso';
    }

    const { data, error } = await supabase
        .from('altas_administrativas')
        .update(updatePayload)
        .eq('id', id)
        .select()
        .single();
    if (error) throw error;
    return data;
}

// ─── Carrito de Traspaso ───

/**
 * Marcar altas para traspaso (en_carrito_traspaso flag)
 * Regla estricta: Ninguna ficha con estado efectivo "Vacío" puede enviarse al carrito de traspaso.
 */
export async function marcarParaTraspaso(ids, usuario = 'sistema') {
    if (!ids || ids.length === 0) return [];

    // 1. Verificar estado de las fichas a enviar
    const { data: targetRows, error: fetchErr } = await supabase
        .from('altas_administrativas')
        .select('*')
        .in('id', ids);
    if (fetchErr) throw fetchErr;

    const rows = targetRows || [];
    // Buscar admisiones hermanas (mismo paciente y fecha_ingreso) por si una fusión absorbió el Control ADM
    const patients = [...new Set(rows.map(r => r.paciente).filter(Boolean))];
    let siblingsByPatientDate = new Map();
    if (patients.length > 0 && patients.length <= 100) {
        const { data: allPatientRows } = await supabase
            .from('altas_administrativas')
            .select('*')
            .in('paciente', patients);
        for (const r of (allPatientRows || [])) {
            const key = `${(r.paciente || '').trim().toUpperCase()}||${r.fecha_ingreso || 'sin-fecha'}`;
            if (!siblingsByPatientDate.has(key)) siblingsByPatientDate.set(key, []);
            siblingsByPatientDate.get(key).push(r);
        }
    }

    const vacias = [];
    const autoStateToPersist = new Map(); // estado -> [id, ...]

    for (const row of rows) {
        const key = `${(row.paciente || '').trim().toUpperCase()}||${row.fecha_ingreso || 'sin-fecha'}`;
        const siblings = siblingsByPatientDate.get(key) || null;
        const effectiveEstado = resolveEffectiveAltaEstado(row, siblings);
        if (!effectiveEstado || effectiveEstado === 'Vacío') {
            vacias.push(row.numero_admision || row.paciente || row.id);
        } else if (!row.estado && effectiveEstado !== 'Vacío') {
            if (!autoStateToPersist.has(effectiveEstado)) autoStateToPersist.set(effectiveEstado, []);
            autoStateToPersist.get(effectiveEstado).push(row.id);
        }
    }

    if (vacias.length > 0) {
        throw new Error(`No se puede enviar al Carrito de Traspaso ninguna ficha con estado "Vacío" (${vacias.slice(0, 5).join(', ')}${vacias.length > 5 ? '...' : ''}). Asignales un estado primero.`);
    }

    const ahora = new Date().toISOString();

    // Persistir el estado autodetectado (ej. 'Alta Adm' o 'Particular') si en DB figuraba null
    for (const [est, groupIds] of autoStateToPersist.entries()) {
        await supabase
            .from('altas_administrativas')
            .update({ estado: est })
            .in('id', groupIds);
    }

    const { data, error } = await supabase
        .from('altas_administrativas')
        .update({ 
            en_carrito_traspaso: true,
            carrito_traspaso_por: usuario,
            carrito_traspaso_at: ahora
        })
        .in('id', ids)
        .select();

    if (error) throw error;
    return data;
}

/**
 * Quitar un alta del carrito de traspaso
 */
export async function quitarDeCarritoTraspaso(id) {
    const { data, error } = await supabase
        .from('altas_administrativas')
        .update({ 
            en_carrito_traspaso: false,
            carrito_traspaso_por: null,
            carrito_traspaso_at: null
        })
        .eq('id', id)
        .select()
        .single();

    if (error) throw error;
    return data;
}

/**
 * Obtiene fichas en el carrito de traspaso
 */
export async function fetchCarritoTraspaso() {
    const { data, error } = await supabase
        .from('altas_administrativas')
        .select('*')
        .eq('en_carrito_traspaso', true)
        .order('fecha_ingreso', { ascending: false });

    if (error) throw error;
    return data || [];
}

/**
 * Genera un traspaso (constancia/remito)
 */
export async function generarTraspaso({ responsableEntrega, responsableRecibe, notas, selectedIds = null }) {
    // Get all cart items
    let cartItems = await fetchCarritoTraspaso();
    if (selectedIds && selectedIds.length > 0) {
        cartItems = cartItems.filter(item => selectedIds.includes(item.id));
    }
    
    if (cartItems.length === 0) throw new Error('No hay fichas seleccionadas en el carrito de traspaso');

    // Regla estricta: Ninguna ficha con estado "Vacío" puede ser traspasada a Facturación
    const patients = [...new Set(cartItems.map(r => r.paciente).filter(Boolean))];
    let siblingsByPatientDate = new Map();
    if (patients.length > 0 && patients.length <= 100) {
        const { data: allPatientRows } = await supabase
            .from('altas_administrativas')
            .select('*')
            .in('paciente', patients);
        for (const r of (allPatientRows || [])) {
            const key = `${(r.paciente || '').trim().toUpperCase()}||${r.fecha_ingreso || 'sin-fecha'}`;
            if (!siblingsByPatientDate.has(key)) siblingsByPatientDate.set(key, []);
            siblingsByPatientDate.get(key).push(r);
        }
    }

    const vacias = [];
    for (const item of cartItems) {
        const key = `${(item.paciente || '').trim().toUpperCase()}||${item.fecha_ingreso || 'sin-fecha'}`;
        const siblings = siblingsByPatientDate.get(key) || null;
        const effectiveEstado = resolveEffectiveAltaEstado(item, siblings);
        if (!effectiveEstado || effectiveEstado === 'Vacío') {
            vacias.push(item.numero_admision || item.paciente || item.id);
        }
    }

    if (vacias.length > 0) {
        throw new Error(`No se puede generar el traspaso a Facturación porque hay ${vacias.length} ficha(s) con estado "Vacío" (${vacias.slice(0, 5).join(', ')}${vacias.length > 5 ? '...' : ''}). Asignales un estado válido o quitalas del carrito.`);
    }

    // Get next code
    const year = new Date().getFullYear();
    const prefix = `TRSP-${year}-`;

    const { data: lastCode } = await supabase
        .from('altas_traspasos')
        .select('codigo')
        .like('codigo', `${prefix}%`)
        .order('codigo', { ascending: false })
        .limit(1);

    let nextNum = 1;
    if (lastCode && lastCode.length > 0) {
        const num = parseInt(lastCode[0].codigo.replace(prefix, ''), 10);
        if (!isNaN(num)) nextNum = num + 1;
    }
    const codigo = `${prefix}${String(nextNum).padStart(4, '0')}`;

    const ahora = new Date().toISOString();

    // Create traspaso record
    const { data: traspaso, error: createErr } = await supabase
        .from('altas_traspasos')
        .insert({
            codigo,
            fecha_traspaso: ahora,
            responsable_entrega: responsableEntrega,
            responsable_recibe: responsableRecibe || null,
            cantidad_fichas: cartItems.length,
            notas: notas || null,
        })
        .select()
        .single();

    if (createErr) throw createErr;

    // Link all items to the traspaso
    const particulares = cartItems.filter(i => i.cliente === '042 - PARTICULARES');
    const normales = cartItems.filter(i => i.cliente !== '042 - PARTICULARES');

    if (normales.length > 0) {
        const { error: updateErr1 } = await supabase
            .from('altas_administrativas')
            .update({
                traspaso_id: traspaso.id,
                traspasada_at: ahora,
                traspasada_por: responsableEntrega,
                en_carrito_traspaso: false,
                estado_fac: 'Pendiente',
                devolucion_id: null,
            })
            .in('id', normales.map(i => i.id));
        if (updateErr1) throw updateErr1;
    }

    if (particulares.length > 0) {
        const { error: updateErr2 } = await supabase
            .from('altas_administrativas')
            .update({
                traspaso_id: traspaso.id,
                traspasada_at: ahora,
                traspasada_por: responsableEntrega,
                en_carrito_traspaso: false,
                estado_fac: 'Pendiente',
                devolucion_id: null,
                responsable_fac: 'PARTICULAR',
            })
            .in('id', particulares.map(i => i.id));
        if (updateErr2) throw updateErr2;
    }

    return traspaso;
}

/**
 * Historial de traspasos
 */
export async function fetchTraspasos({ search, limit = 100 } = {}) {
    let query = supabase
        .from('altas_traspasos')
        .select('*')
        .order('fecha_traspaso', { ascending: false });

    if (search) {
        const safeSearch = search.trim().replace(/[\s,]+/g, '%');
        const { data: matchedDetalle } = await supabase
            .from('altas_administrativas')
            .select('traspaso_id')
            .not('traspaso_id', 'is', null)
            .or(`paciente.ilike.%${safeSearch}%,doctor.ilike.%${safeSearch}%`);
        
        const matchedIds = [...new Set((matchedDetalle || []).map(a => a.traspaso_id))];
        if (matchedIds.length > 0) {
            query = query.in('id', matchedIds);
        } else {
            return [];
        }
    } else {
        query = query.limit(limit);
    }

    const { data, error } = await query;
    if (error) throw error;
    return data || [];
}

/**
 * Detalle de un traspaso (fichas incluidas)
 */
export async function fetchTraspasoDetalle(traspasoId) {
    const { data, error } = await supabase
        .from('altas_administrativas')
        .select('*')
        .eq('traspaso_id', traspasoId)
        .order('fecha_ingreso', { ascending: false });

    if (error) throw error;
    return data || [];
}

// ─── Firmas Digitales (Traspasos) ───

/**
 * Guardar firma en un traspaso existente
 */
export async function firmarTraspaso(traspasoId, { firmaEntrega, firmaRecibe }) {
    const update = {};
    if (firmaEntrega !== undefined) update.firma_entrega = firmaEntrega;
    if (firmaRecibe !== undefined) update.firma_recibe = firmaRecibe;
    if (firmaEntrega || firmaRecibe) update.firmado_sistema = true;

    const { data, error } = await supabase
        .from('altas_traspasos')
        .update(update)
        .eq('id', traspasoId)
        .select()
        .single();

    if (error) throw error;
    return data;
}

// ─── Carrito de Devolución (Facturación → Control de Altas) ───

/**
 * Marcar altas para devolución (en_carrito_devolucion flag)
 */
export async function marcarParaDevolucion(ids, usuario = 'sistema') {
    const { data, error } = await supabase
        .from('altas_administrativas')
        .update({ 
            en_carrito_devolucion: true,
            carrito_devolucion_por: usuario,
            carrito_devolucion_at: new Date().toISOString()
        })
        .in('id', ids)
        .not('traspaso_id', 'is', null)
        .is('devolucion_id', null)
        .select();

    if (error) throw error;
    return data;
}

/**
 * Quitar un alta del carrito de devolución
 */
export async function quitarDeCarritoDevolucion(id) {
    const { data, error } = await supabase
        .from('altas_administrativas')
        .update({ 
            en_carrito_devolucion: false,
            carrito_devolucion_por: null,
            carrito_devolucion_at: null
        })
        .eq('id', id)
        .is('devolucion_id', null)
        .select()
        .single();

    if (error) throw error;
    return data;
}

/**
 * Obtiene fichas en el carrito de devolución
 */
export async function fetchCarritoDevolucion() {
    const { data, error } = await supabase
        .from('altas_administrativas')
        .select('*')
        .eq('en_carrito_devolucion', true)
        .is('devolucion_id', null)
        .order('fecha_ingreso', { ascending: false });

    if (error) throw error;
    return data || [];
}

/**
 * Genera una devolución (constancia/remito de devolución)
 */
export async function generarDevolucion({ responsableDevuelve, responsableRecibe, motivo, firmaDevuelve, firmaRecibe }) {
    // Generar código
    const year = new Date().getFullYear();
    const prefix = `DEV-${year}-`;

    const { data: lastCode } = await supabase
        .from('facturacion_devoluciones')
        .select('codigo')
        .like('codigo', `${prefix}%`)
        .order('codigo', { ascending: false })
        .limit(1);

    let nextNum = 1;
    if (lastCode && lastCode.length > 0) {
        const num = parseInt(lastCode[0].codigo.replace(prefix, ''), 10);
        if (!isNaN(num)) nextNum = num + 1;
    }
    const codigo = `${prefix}${String(nextNum).padStart(4, '0')}`;

    // Get all cart items
    const cartItems = await fetchCarritoDevolucion();
    if (cartItems.length === 0) throw new Error('No hay fichas en el carrito de devolución');

    const ahora = new Date().toISOString();

    // Crear registro de devolución
    const { data: devolucion, error: createErr } = await supabase
        .from('facturacion_devoluciones')
        .insert({
            codigo,
            fecha_devolucion: ahora,
            responsable_devuelve: responsableDevuelve,
            responsable_recibe: responsableRecibe || null,
            motivo: motivo || null,
            cantidad_fichas: cartItems.length,
            firma_devuelve: firmaDevuelve || null,
            firma_recibe: firmaRecibe || null,
            firmado_sistema: !!(firmaDevuelve || firmaRecibe),
        })
        .select()
        .single();

    if (createErr) throw createErr;

    // Actualizar las altas: vincular a devolución + cambiar estado
    const ids = cartItems.map(i => i.id);
    const { error: updateErr } = await supabase
        .from('altas_administrativas')
        .update({
            devolucion_id: devolucion.id,
            devuelta_at: ahora,
            devuelta_por: responsableDevuelve,
            en_carrito_devolucion: false,
            estado_fac: 'Devuelta',
        })
        .in('id', ids);

    if (updateErr) throw updateErr;

    return devolucion;
}

/**
 * Salda una devolución desde Facturación marcándola como "Entregada a mano"
 * sin necesidad de volver a rendirla en el Carrito de Traspaso.
 */
export async function marcarEntregadaAManoFac(id, { operador = 'Control de Altas', nota = '' } = {}) {
    if (!id) throw new Error('ID de alta requerido');

    const { data: current, error: fetchErr } = await supabase
        .from('altas_administrativas')
        .select('id, paciente, fecha_ingreso, notas_internas')
        .eq('id', id)
        .single();
    if (fetchErr) throw fetchErr;

    const ahora = new Date().toISOString();
    const fechaTxt = new Date().toLocaleString('es-AR', {
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit',
    });
    const cleanNota = String(nota || '').trim();
    const logLine = `[${fechaTxt}] 🤝 Entregada a mano a Facturación por ${operador}${cleanNota ? ` — ${cleanNota}` : ''}`;
    const nextNotas = current?.notas_internas
        ? `${current.notas_internas.trim()}\n${logLine}`
        : logLine;

    const updatePayload = {
        estado_fac: 'Pendiente',
        devolucion_id: null,
        traspasada_at: ahora,
        traspasada_por: `${operador} (Entrega a mano)`,
        en_carrito_traspaso: false,
        notas_internas: nextNotas,
    };

    const { data, error } = await supabase
        .from('altas_administrativas')
        .update(updatePayload)
        .eq('id', id)
        .select()
        .single();
    if (error) throw error;

    // Si hubiera admisiones hermanas/gemelas del mismo paciente y fecha también en Devuelta, limpiarlas juntas
    if (current?.paciente && current?.fecha_ingreso) {
        await supabase
            .from('altas_administrativas')
            .update({
                estado_fac: 'Pendiente',
                devolucion_id: null,
                traspasada_at: ahora,
                traspasada_por: `${operador} (Entrega a mano)`,
                en_carrito_traspaso: false,
            })
            .eq('paciente', current.paciente)
            .eq('fecha_ingreso', current.fecha_ingreso)
            .eq('estado_fac', 'Devuelta')
            .neq('id', id);
    }

    return data;
}

/**
 * Historial de devoluciones
 */
export async function fetchDevoluciones({ search, limit = 100 } = {}) {
    let query = supabase
        .from('facturacion_devoluciones')
        .select('*')
        .order('fecha_devolucion', { ascending: false });

    if (search) {
        const safeSearch = search.trim().replace(/[\s,]+/g, '%');
        const { data: matchedDetalle } = await supabase
            .from('altas_administrativas')
            .select('devolucion_id')
            .not('devolucion_id', 'is', null)
            .or(`nombre_paciente.ilike.%${safeSearch}%,dni.ilike.%${safeSearch}%,cirujano.ilike.%${safeSearch}%`);
        
        const matchedIds = [...new Set((matchedDetalle || []).map(a => a.devolucion_id))];
        if (matchedIds.length > 0) {
            query = query.in('id', matchedIds);
        } else {
            return [];
        }
    } else {
        query = query.limit(limit);
    }

    const { data, error } = await query;
    if (error) throw error;
    return data || [];
}

/**
 * Detalle de una devolución (fichas incluidas)
 */
export async function fetchDevolucionDetalle(devolucionId) {
    const { data, error } = await supabase
        .from('altas_administrativas')
        .select('*')
        .eq('devolucion_id', devolucionId)
        .order('fecha_ingreso', { ascending: false });

    if (error) throw error;
    return data || [];
}

/**
 * Guardar firma en una devolución existente (acuse de recibo diferido)
 */
export async function firmarDevolucion(devolucionId, { firmaDevuelve, firmaRecibe }) {
    const update = {};
    if (firmaDevuelve !== undefined) update.firma_devuelve = firmaDevuelve;
    if (firmaRecibe !== undefined) update.firma_recibe = firmaRecibe;
    if (firmaDevuelve || firmaRecibe) update.firmado_sistema = true;

    const { data, error } = await supabase
        .from('facturacion_devoluciones')
        .update(update)
        .eq('id', devolucionId)
        .select()
        .single();

    if (error) throw error;
    return data;
}

// ─── Corte Mensual de Facturación ───

/**
 * Cerrar período de facturación hasta una fecha determinada.
 * Se usa cuando una internación trasciende el mes y se necesita
 * facturar hasta el último día del mes y cerrar ese período.
 */
export async function cerrarPeriodoFacturacion(id, fechaCierre) {
    const { data, error } = await supabase
        .from('altas_administrativas')
        .update({ facturacion_cerrada_hasta: fechaCierre })
        .eq('id', id)
        .select()
        .single();
    if (error) throw error;
    return data;
}

/**
 * Reabrir el período de facturación (limpiar la marca de cierre)
 */
export async function reabrirPeriodoFacturacion(id) {
    const { data, error } = await supabase
        .from('altas_administrativas')
        .update({ facturacion_cerrada_hasta: null })
        .eq('id', id)
        .select()
        .single();
    if (error) throw error;
    return data;
}

/**
 * Ejecuta el corte de mes para internaciones prolongadas
 * Busca pacientes sin alta en el rango dado (mes), los pasa a "Alta Adm. Parcial",
 * y crea una prórroga para el día 1 del mes siguiente.
 */
export async function ejecutarCorteDeMesProlongadas(fromDate, toDate) {
    if (!fromDate || !toDate) throw new Error('Se requiere rango de fechas (mes)');

    // 1. Buscar las fichas del mes que no tienen fecha de alta
    const { data: prolongadas, error: fetchErr } = await supabase
        .from('altas_administrativas')
        .select('*')
        .gte('fecha_ingreso', fromDate)
        .lte('fecha_ingreso', toDate)
        .is('fecha_alta', null)
        .not('estado', 'eq', 'Suspendida')
        .not('estado', 'eq', 'Alta Adm. Parcial');

    if (fetchErr) throw fetchErr;
    if (!prolongadas || prolongadas.length === 0) {
        return { count: 0, message: 'No hay internaciones prolongadas sin alta en este mes.' };
    }

    // Calcular el día 1 del mes siguiente
    const [y, m] = fromDate.split('-').map(Number);
    const nextY = m === 12 ? y + 1 : y;
    const nextM = m === 12 ? 1 : m + 1;
    const nextMonthDateOnly = `${nextY}-${String(nextM).padStart(2, '0')}-01`;
    const nextMonthStart = `${nextMonthDateOnly}T00:00:00.000Z`;

    // Consultar admisiones base y posibles prórrogas ya existentes en el mes siguiente para evitar duplicados
    const baseSet = Array.from(new Set(
        prolongadas.map(p => String(p.numero_admision || '').replace(/-P\d*$/i, '').trim()).filter(Boolean)
    ));

    const [{ data: existingNextMonthRows }, { data: baseParentRows }] = await Promise.all([
        supabase
            .from('altas_administrativas')
            .select('numero_admision, fecha_ingreso')
            .gte('fecha_ingreso', nextMonthDateOnly),
        baseSet.length > 0
            ? supabase
                .from('altas_administrativas')
                .select('numero_admision, fecha_alta, motivo_alta, control_adm_finalizado')
                .in('numero_admision', baseSet)
            : Promise.resolve({ data: [] }),
    ]);

    const basesAlreadySplitNextMonth = new Set();
    for (const r of (existingNextMonthRows || [])) {
        if (/-P\d+$/i.test(r.numero_admision || '')) {
            basesAlreadySplitNextMonth.add(r.numero_admision.replace(/-P\d*$/i, '').trim());
        }
    }
    const parentMap = new Map((baseParentRows || []).map(r => [r.numero_admision, r]));

    // Preparar nuevos registros para el mes siguiente (solo si aún no tienen corte creado en ese mes)
    const nuevosRegistros = [];
    const prolongadasAProcesar = [];
    for (const p of prolongadas) {
        const cleanBase = String(p.numero_admision || '').replace(/-P\d*$/i, '').trim();
        if (!cleanBase || basesAlreadySplitNextMonth.has(cleanBase)) continue;
        basesAlreadySplitNextMonth.add(cleanBase);

        const parentRow = parentMap.get(cleanBase);
        const parentAltaStr = parentRow?.fecha_alta ? String(parentRow.fecha_alta).split('T')[0] : null;
        const inheritedFechaAlta = parentAltaStr && parentAltaStr >= nextMonthDateOnly ? parentRow.fecha_alta : null;
        const inheritedMotivoAlta = inheritedFechaAlta ? (parentRow?.motivo_alta || p.motivo_alta || null) : null;

        const newNumeroAdmision = await generateNextNumeroAdmision(p.numero_admision);
        const { id, created_at, updated_at, ...rest } = p;
        prolongadasAProcesar.push(p);
        nuevosRegistros.push({
            ...rest,
            numero_admision: newNumeroAdmision,
            fecha_ingreso: nextMonthStart,
            fecha_alta: inheritedFechaAlta,
            motivo_alta: inheritedMotivoAlta,
            control_adm_finalizado: parentRow?.control_adm_finalizado || p.control_adm_finalizado || null,
            estado: 'Prórroga',
            estado_fac: 'Pendiente',
            notas_internas: (p.notas_internas ? p.notas_internas + '\n\n' : '') + `[Corte Automático] Prórroga arrastrada desde ${new Date(p.fecha_ingreso).toLocaleDateString('es-AR')}`,
            en_carrito_traspaso: false,
            carrito_traspaso_por: null,
            carrito_traspaso_at: null,
            traspaso_id: null,
            traspasada_at: null,
            traspasada_por: null,
            facturada: false,
            facturada_at: null,
            usuario_facturo: null,
            cantidad_facturas: 0,
            facturacion_cerrada_hasta: null,
            devolucion_id: null,
            devuelta_at: null,
            devuelta_por: null,
            en_carrito_devolucion: false,
            carrito_devolucion_por: null,
            carrito_devolucion_at: null,
            en_carrito_rendicion: false,
            carrito_rendicion_por: null,
            carrito_rendicion_at: null,
            rendicion_garantia_id: null
        });
    }

    if (prolongadasAProcesar.length === 0) {
        return { count: 0, message: 'Todas las internaciones prolongadas de este mes ya tenían su prórroga creada.' };
    }

    // Ejecutar transacciones
    // a. Actualizar viejos a "Alta Adm. Parcial" (y si el viejo ya era un -P*, cerrar su fecha_alta al fin de mes)
    const idsBaseOld = prolongadasAProcesar.filter(p => !/-P\d+$/i.test(p.numero_admision || '')).map(p => p.id);
    const idsProrrogaOld = prolongadasAProcesar.filter(p => /-P\d+$/i.test(p.numero_admision || '')).map(p => p.id);

    if (idsBaseOld.length > 0) {
        const { error: updErr1 } = await supabase
            .from('altas_administrativas')
            .update({ estado: 'Alta Adm. Parcial' })
            .in('id', idsBaseOld);
        if (updErr1) throw updErr1;
    }

    if (idsProrrogaOld.length > 0) {
        const { error: updErr2 } = await supabase
            .from('altas_administrativas')
            .update({ estado: 'Alta Adm. Parcial', fecha_alta: toDate, motivo_alta: 'Corte de mes' })
            .in('id', idsProrrogaOld);
        if (updErr2) throw updErr2;
    }

    // b. Insertar nuevos
    const { error: insErr } = await supabase
        .from('altas_administrativas')
        .insert(nuevosRegistros);

    if (insErr) throw insErr;

    // c. Sincronizar cualquier alta de padre pendiente en hijos -P*
    await supabase.rpc('propagar_altas_a_cortes_mes', { p_base_admision: null }).catch(() => {});

    return { count: prolongadasAProcesar.length, message: `Se procesaron ${prolongadasAProcesar.length} internaciones prolongadas.` };
}

// ─── Reingreso Real ───
export async function setReingresoReal(id, isReingresoReal) {
    const { data, error } = await supabase
        .from('altas_administrativas')
        .update({ is_reingreso_real: isReingresoReal })
        .eq('id', id)
        .select();
    if (error) throw error;
    return data;
}
